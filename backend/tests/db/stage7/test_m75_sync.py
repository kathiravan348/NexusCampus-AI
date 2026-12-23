"""Connector framework (NEX-692, D292): matched fields only, counts only, stopped with its service."""

import asyncio
from collections.abc import AsyncIterator, Iterator
from datetime import UTC, date, datetime
from typing import Any

import pytest
from sqlalchemy import Engine, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from nexus.core.tenancy import TenantContext
from nexus.modules.m75 import connectors
from nexus.modules.m75.connectors import Outcome, Record, Source, transform
from nexus.settings import Settings
from tests.db.conftest import DbUrls
from tests.db.stage7 import TENANT, insert
from tests.db.stage7 import stage7_db as stage7_db

NOW = datetime(2026, 12, 22, 9, tzinfo=UTC)


class Demo:
    """An outside service with two pages; `during` runs between them."""

    def __init__(self) -> None:
        self.asked: list[Source] = []
        self.during: Any = lambda: None

    async def pages(self, source: Source) -> AsyncIterator[list[Record]]:
        self.asked.append(source)
        yield [{"sourcedId": " A1 ", "mail": "X@Y.EXAMPLE"}, {"sourcedId": "  "}, {"sourcedId": "bad"}]
        self.during()
        yield [{"sourcedId": "A2", "secret": "not matched"}]


@pytest.fixture
def demo(monkeypatch: pytest.MonkeyPatch) -> Iterator[tuple[Demo, list[Record]]]:
    service, got = Demo(), list[Record]()

    async def target(session: AsyncSession, ctx: TenantContext, values: Record) -> Outcome:
        assert ctx.tenant_id == TENANT
        if values["code"] == "bad":
            raise ValueError("does not fit")
        got.append(values)
        return "created"

    monkeypatch.setitem(connectors.CONNECTORS, "demo-sis", service)
    monkeypatch.setitem(connectors.TARGETS, "person", target)
    yield service, got


@pytest.fixture
def queued(stage7_db: Engine) -> Engine:
    with stage7_db.begin() as conn:
        kept: dict[str, object] = {"tenant_id": TENANT, "created_at": NOW}
        insert(
            conn,
            "integration_connections",
            id="con",
            kind="oneroster",
            provider_key="demo-sis",
            name="Demo",
            status="connected",
            connected_at=NOW,
            **kept,
        )
        for position, (theirs, ours, kind, must) in enumerate(
            (("sourcedId", "code", "trim", True), ("mail", "email", "lowercase", False))
        ):
            insert(
                conn,
                "integration_field_mappings",
                id=f"map-{position}",
                tenant_id=TENANT,
                connection_id="con",
                standard="oneroster_1_2",
                entity="person",
                external_field=theirs,
                nexus_field=ours,
                transform=kind,
                required=must,
                position=position,
                updated_at=NOW,
            )
        conn.execute(
            text(
                "INSERT INTO integration_sync_jobs (id, tenant_id, connection_id, direction, entity, status, counts, "
                "created_at) VALUES ('job', :t, 'con', 'import', 'person', 'queued', "
                '\'{"read": 0, "created": 0, "updated": 0, "skipped": 0, "failed": 0}\', :n)'
            ),
            {"t": TENANT, "n": NOW},
        )
    return stage7_db


def work(urls: DbUrls) -> int:
    async def run() -> int:
        engine = create_async_engine(urls.app_url)
        try:
            settings = Settings(environment="test", region="in", database_url=urls.app_url)  # type: ignore[arg-type]
            return await connectors.sync_all(async_sessionmaker(engine, expire_on_commit=False), settings, NOW)
        finally:
            await engine.dispose()

    return asyncio.run(run(), loop_factory=asyncio.SelectorEventLoop)


def job(engine: Engine) -> tuple[str, str | None, dict[str, int]]:
    with engine.connect() as conn:
        row = conn.execute(text("SELECT status, error_code, counts FROM integration_sync_jobs WHERE id = 'job'")).one()
    return row.status, row.error_code, row.counts


def test_records_come_in_with_matched_fields_only(
    queued: Engine, demo: tuple[Demo, list[Record]], test_db: DbUrls
) -> None:
    service, got = demo
    assert work(test_db) == 1 and work(test_db) == 0
    assert service.asked == [Source(TENANT, "con", None, "person")]
    assert got == [{"code": "A1", "email": "x@y.example"}, {"code": "A2", "email": None}]
    assert job(queued) == ("succeeded", None, {"read": 4, "created": 2, "updated": 0, "skipped": 0, "failed": 2})


def test_a_disconnected_service_stops_at_once(queued: Engine, demo: tuple[Demo, list[Record]], test_db: DbUrls) -> None:
    def cancel() -> None:
        with queued.begin() as conn:
            conn.execute(text("UPDATE integration_sync_jobs SET status = 'cancelled', finished_at = now()"))

    demo[0].during = cancel
    work(test_db)
    status, code, counts = job(queued)
    assert (status, code, counts["read"], len(demo[1])) == ("cancelled", None, 3, 1)


@pytest.mark.parametrize(
    ("change", "code"),
    [
        ("DELETE FROM integration_field_mappings", "mapping_invalid"),
        ("UPDATE integration_connections SET provider_key = 'unknown'", "not_supported"),
        ("UPDATE integration_sync_jobs SET direction = 'export'", "not_supported"),
        ("UPDATE integration_connections SET status = 'disconnected', connected_at = NULL", "not_connected"),
    ],
)
def test_why_a_job_cannot_run(
    queued: Engine, demo: tuple[Demo, list[Record]], test_db: DbUrls, change: str, code: str
) -> None:
    with queued.begin() as conn:
        conn.execute(text(change))
    work(test_db)
    assert job(queued)[:2] == ("failed", code) and demo[1] == []


def test_a_broken_source_leaves_only_a_code(
    queued: Engine, demo: tuple[Demo, list[Record]], test_db: DbUrls, caplog: pytest.LogCaptureFixture
) -> None:
    def broken() -> None:
        raise RuntimeError("Asha Rao could not be read")

    demo[0].during = broken
    work(test_db)
    assert job(queued)[:2] == ("failed", "source_failed") and "Asha" not in caplog.text


def test_transforms() -> None:
    assert transform("date", "2026-12-23T00:00:00Z") == date(2026, 12, 23)
    assert transform("split_name", " Asha  Rao ") == {"given": "Asha", "family": "Rao"}
    assert transform("trim", "  ") is None and transform("none", 5) == 5 and transform("lowercase", None) is None
    with pytest.raises(ValueError, match="isoformat"):
        transform("date", "soon")
