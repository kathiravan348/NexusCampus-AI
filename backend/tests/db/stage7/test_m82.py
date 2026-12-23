"""Trust centre: public without sign-in or tenant data; the residency report is the own tenant's (D240, D289)."""

import asyncio
import json
from collections.abc import Iterator
from datetime import UTC, datetime
from typing import Any, cast

import httpx2
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from nexus.control.seed import load_fixtures
from nexus.core.public_trust import ResidencyStore
from nexus.core.storage import FakeStore
from nexus.modules.m82 import refresh, router
from nexus.settings import Settings
from tests.db.conftest import DbUrls
from tests.db.stage7 import OTHER, TENANT, owner, read
from tests.db.stage7 import stage7_db as stage7_db
from tests.db.stage7.test_m74 import without
from tests.fake_keycloak import FakeKeycloak

FIX = load_fixtures()
CONTENT: dict[str, Any] = {
    "status": FIX.public_status,
    "incidents": FIX.public_incidents,
    "certifications": FIX.public_certificates,
    "subProcessors": FIX.public_sub_processors,
}
DPDP = next(row for row in FIX.public_certificates if row["reportAccess"] == "public")
NDA = next(row for row in FIX.public_certificates if row["reportAccess"] == "nda")
NOW = datetime(2026, 12, 23, 9, tzinfo=UTC)
PDF = b"%PDF-1.7 demo"
STORES = [
    ResidencyStore(kind="database", region="in", country="IN", encrypted_at_rest=True),
    ResidencyStore(kind="backup", region="eu", country="DE", encrypted_at_rest=True),
]


@pytest.fixture
def store(stage7_db: Engine, monkeypatch: pytest.MonkeyPatch) -> Iterator[FakeStore]:
    fake = FakeStore(Settings())
    monkeypatch.setattr(refresh, "object_store", lambda _: fake)
    monkeypatch.setattr(router, "object_store", lambda _: fake)
    yield fake
    with stage7_db.begin() as conn:
        conn.execute(text("DELETE FROM trust_copy"))
        conn.execute(text("DELETE FROM trust_reports"))


def copy(
    urls: DbUrls, answer: object, *, status: int = 200, seen: list[httpx2.Request] | None = None, **cfg: Any
) -> int:
    def control(request: httpx2.Request) -> httpx2.Response:
        if seen is not None:
            seen.append(request)
        if request.url.path.endswith("/public/trust"):
            return httpx2.Response(status, json=answer)
        return httpx2.Response(200, content=PDF)

    async def run() -> int:
        engine = create_async_engine(urls.app_url)
        try:
            settings = Settings(
                environment="test",
                control_url="https://control.test",
                **{"control_agent_token": "demo-token", "air_gapped": False, **cfg},
            )
            sessions = async_sessionmaker(engine, expire_on_commit=False)
            return await refresh.refresh(sessions, settings, NOW, httpx2.MockTransport(control))
        finally:
            await engine.dispose()

    return asyncio.run(run(), loop_factory=asyncio.SelectorEventLoop)


def test_everyone_reads_the_copy(client: TestClient, store: FakeStore, test_db: DbUrls) -> None:
    assert read(client, "trust/status", 404) == "not_found"
    assert read(client, "trust/incidents") == []

    seen: list[httpx2.Request] = []
    assert copy(test_db, CONTENT, seen=seen) == 1
    assert all("authorization" not in request.headers and not request.url.query for request in seen)

    status = client.get("/api/v1/trust/status")
    assert status.json() == FIX.public_status
    assert "set-cookie" not in status.headers
    assert read(client, "trust/incidents?pageSize=100") == FIX.public_incidents
    assert read(client, "trust/certifications?pageSize=100") == FIX.public_certificates
    assert read(client, "trust/sub-processors?pageSize=100") == FIX.public_sub_processors
    resolved = read(client, "trust/incidents?status=resolved")
    assert resolved and all(row["status"] == "resolved" for row in resolved)
    assert read(client, "trust/incidents?status=gone", 400) == "invalid_request"
    page = client.get("/api/v1/trust/certifications?page=2&pageSize=2").json()
    assert page["items"] == FIX.public_certificates[2:4]
    assert page["total"] == len(FIX.public_certificates)


def test_a_bad_answer_never_replaces_the_copy(client: TestClient, store: FakeStore, test_db: DbUrls) -> None:
    assert copy(test_db, CONTENT, air_gapped=True) == 0
    assert copy(test_db, CONTENT, telemetry_enabled=False) == 0
    assert copy(test_db, CONTENT, control_agent_token="") == 0
    assert read(client, "trust/status", 404) == "not_found"
    assert copy(test_db, CONTENT) == 1
    assert copy(test_db, {"status": "fine"}) == 0
    assert copy(test_db, {**CONTENT, "tenantId": TENANT}) == 0  # unknown keys are refused, not stored
    assert copy(test_db, CONTENT, status=500) == 0
    assert client.get("/api/v1/trust/status").json() == FIX.public_status


def test_only_public_reports_are_copied_and_linked(
    client: TestClient, store: FakeStore, test_db: DbUrls, stage7_db: Engine
) -> None:
    seen: list[httpx2.Request] = []
    copy(test_db, CONTENT, seen=seen)
    asked = [request.url.path.rsplit("/", 1)[1] for request in seen if "/reports/" in request.url.path]
    assert asked == [DPDP["reportFileId"]]

    link = client.get(f"/api/v1/trust/certifications/{DPDP['id']}/report")
    assert link.status_code == 200
    assert set(link.json()) == {"url", "expiresAt"}
    assert link.headers["cache-control"] == "no-store"
    for row_id in (NDA["id"], "none"):
        assert read(client, f"trust/certifications/{row_id}/report", 404) == "not_found"

    # Once it is not public any more, the copied file goes too.
    with stage7_db.connect() as conn:
        key = cast(str, conn.scalar(text("SELECT storage_key FROM trust_reports")))
    closed = [{**row, "reportAccess": "nda"} if row is DPDP else row for row in FIX.public_certificates]
    copy(test_db, {**CONTENT, "certifications": closed})
    assert read(client, f"trust/certifications/{DPDP['id']}/report", 404) == "not_found"
    assert store.stat("platform", key) is None


def test_the_residency_report_is_the_own_tenants(
    client: TestClient, kc: FakeKeycloak, store: FakeStore, test_db: DbUrls, stage7_db: Engine
) -> None:
    path = "trust/residency-report"
    assert read(client, path, 401) == "unauthorized"
    owner(client, kc)
    assert read(client, path, 404) == "not_found"  # the operator has not stated where the stores are
    copy(test_db, CONTENT)
    settings = cast(FastAPI, client.app).state.settings
    cast(FastAPI, client.app).state.settings = settings.model_copy(update={"residency_stores": STORES})
    report = client.get("/api/v1/" + path + f"?tenantId={OTHER}").json()
    assert report["tenantId"] == TENANT
    assert report["homeRegion"] == "in"
    assert report["outsideHomeRegion"] is True
    assert [row["kind"] for row in report["stores"]] == ["database", "backup"]
    active = [row["id"] for row in FIX.public_sub_processors if "in" in row["regions"] and row["until"] is None]
    assert report["subProcessorIds"] == active
    assert OTHER not in json.dumps(report)
    with without(stage7_db, "m82.residency.read"):
        assert read(client, path, 403) == "forbidden"
