"""Old visitor passes and their photos are removed (D305), and nothing else is."""

import asyncio
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from sqlalchemy import Connection, Engine, text
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

from nexus.core.errors import ApiError
from nexus.core.storage import FakeStore
from nexus.core.tenancy import TenantContext
from nexus.modules.m60.retention import ACTION, sweep
from nexus.settings import Settings
from tests.db.m60 import TENANT_A, TENANT_B
from tests.db.m60.test_visitors import visitors_db as visitors_db

NOW = datetime.now(UTC)
DAY = timedelta(days=1)
#: `ten-nb` follows `ferpa` (1825 days) and `coppa` (365 days): the shorter time counts.
OLD, YOUNG = NOW - 367 * DAY, NOW - 363 * DAY

PHOTO, NEW_PHOTO = "obj_" + "0" * 26, "obj_" + "1" * 26


class Store(FakeStore):
    broken = False

    def delete(self, tenant_id: str, key: str) -> None:
        if self.broken:
            raise ApiError(503, "internal", "The object store could not complete the request.")
        super().delete(tenant_id, key)


def visit(conn: Connection, db: dict[str, Any], name: str, status: str, end: datetime, tenant: str = TENANT_A) -> None:
    ids = db["ids_a" if tenant == TENANT_A else "ids_b"]
    came = end - DAY if status in ("checked_in", "checked_out") else None
    conn.execute(
        text(
            "INSERT INTO visitor_passes (id, tenant_id, campus_id, visitor_name, kind, purpose, expected_from, "
            "expected_to, status, checked_in_at, checked_out_at, created_by_staff_profile_id, created_at, updated_at) "
            "VALUES (:id, :t, :c, 'Old Guest', 'guest', 'Tour', :f, :e, :s, :came, :gone, :staff, :f, :f)"
        ),
        {"id": name, "t": tenant, "c": ids["campus"], "f": end - DAY, "e": end, "s": status, "came": came,
         "gone": end if status == "checked_out" else None, "staff": ids["staff1"]},
    )  # fmt: skip


def photo(conn: Connection, db: dict[str, Any], store: Store, pass_id: str, name: str, at: datetime) -> list[str]:
    keys = [f"t/{TENANT_A}/m60/{name}", f"t/{TENANT_A}/m60/{name[:-1]}Z"]
    conn.execute(
        text(
            "INSERT INTO visitor_photos (id, tenant_id, pass_id, content_type, size_bytes, sha256, object_key, "
            "uploaded_by_staff_profile_id, created_at) VALUES (:id, :t, :p, 'image/png', 1, :h, :k, :s, :at)"
        ),
        {"id": name, "t": TENANT_A, "p": pass_id, "h": "a" * 64, "k": keys[1], "s": db["ids_a"]["staff1"], "at": at},
    )
    for key in keys:
        FakeStore.put(store, TENANT_A, key, "image/png", b"x")
    return keys


@pytest.fixture
def store(settings: Settings) -> Store:
    return Store(settings)


@pytest.fixture
def clean(visitors_db: dict[str, Any], store: Store) -> Callable[[], int]:
    async def work() -> int:
        engine = create_async_engine(visitors_db["urls"].app_url)
        try:
            async with AsyncSession(engine) as session, session.begin():
                await session.execute(text(f"SELECT set_config('app.tenant_id', '{TENANT_A}', true)"))
                return await sweep(session, TenantContext(TENANT_A), store, NOW)
        finally:
            await engine.dispose()

    return lambda: asyncio.run(work(), loop_factory=asyncio.SelectorEventLoop)


def left(engine: Engine) -> set[str]:
    with engine.connect() as conn:
        return set(conn.scalars(text("SELECT id FROM visitor_passes WHERE visitor_name = 'Old Guest'")))


def test_only_visits_that_ended_long_ago(visitors_db: dict[str, Any], store: Store, clean: Callable[[], int]) -> None:
    engine: Engine = visitors_db["engine"]
    with engine.begin() as conn:
        for status in ("checked_out", "cancelled", "pre_registered", "checked_in"):
            visit(conn, visitors_db, f"old-{status}", status, OLD)
        visit(conn, visitors_db, "young", "checked_out", YOUNG)
        visit(conn, visitors_db, "far", "checked_out", OLD, TENANT_B)
        visit(conn, visitors_db, "old-new-photo", "pre_registered", OLD)
        keys = photo(conn, visitors_db, store, "old-checked_out", PHOTO, OLD)
        kept = photo(conn, visitors_db, store, "old-new-photo", NEW_PHOTO, NOW)
        gate = conn.scalar(text("SELECT count(*) FROM gate_log_entries"))
    assert clean() == 3 and clean() == 0
    assert left(engine) == {"old-checked_in", "young", "far", "old-new-photo"}
    assert all(store.stat(TENANT_A, key) is None for key in keys)
    assert all(store.stat(TENANT_A, key) is not None for key in kept)
    with engine.connect() as conn:
        assert conn.scalar(text("SELECT count(*) FROM gate_log_entries")) == gate
        events = text("SELECT target_id, actor_kind FROM audit_events WHERE action = :a AND target_id LIKE 'old-%'")
        found = {tuple(row) for row in conn.execute(events, {"a": ACTION})}
    assert found >= {(f"old-{status}", "system") for status in ("checked_out", "cancelled", "pre_registered")}


def test_nothing_is_half_deleted(visitors_db: dict[str, Any], store: Store, clean: Callable[[], int]) -> None:
    engine: Engine = visitors_db["engine"]
    with engine.begin() as conn:
        visit(conn, visitors_db, "old", "checked_out", OLD)
        photo(conn, visitors_db, store, "old", PHOTO, OLD)
    store.broken = True
    with pytest.raises(ApiError):
        clean()
    assert left(engine) == {"old"}
    store.broken = False
    assert clean() == 1 and left(engine) == set()


def test_without_a_rule_nothing_goes(visitors_db: dict[str, Any], clean: Callable[[], int]) -> None:
    engine: Engine = visitors_db["engine"]
    taken = text("DELETE FROM tenant_compliance WHERE tenant_id = :t RETURNING pack_code")
    with engine.begin() as conn:
        visit(conn, visitors_db, "old", "checked_out", OLD)
        packs = list(conn.scalars(taken, {"t": TENANT_A}))
    try:
        assert "coppa" in packs and clean() == 0 and left(engine) == {"old"}
    finally:
        with engine.begin() as conn:
            for code in packs:
                conn.execute(text("INSERT INTO tenant_compliance VALUES (:t, :c)"), {"t": TENANT_A, "c": code})


def test_the_database_refuses_young_ones(visitors_db: dict[str, Any]) -> None:
    with visitors_db["engine"].begin() as conn:
        visit(conn, visitors_db, "young", "checked_out", NOW - 300 * DAY)
        visit(conn, visitors_db, "inside", "checked_in", NOW - 900 * DAY)

    async def tamper() -> int:
        engine = create_async_engine(visitors_db["urls"].app_url)
        try:
            async with engine.begin() as conn:
                await conn.execute(text(f"SELECT set_config('app.tenant_id', '{TENANT_A}', true)"))
                return (await conn.execute(text("DELETE FROM visitor_passes"))).rowcount
        finally:
            await engine.dispose()

    assert asyncio.run(tamper(), loop_factory=asyncio.SelectorEventLoop) == 0
