"""Emergency read and database checks."""

from collections.abc import Iterator
from typing import Any
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, text
from sqlalchemy.exc import IntegrityError, ProgrammingError

from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.db.m60 import API, MANAGER, TENANT_A, TENANT_B, tenant_ids
from tests.db.m60.test_visitor_writes import _post
from tests.fake_keycloak import FakeKeycloak


@pytest.fixture
def emergency_db(test_db: DbUrls) -> Iterator[dict[str, Any]]:
    engine = create_engine(test_db.owner_url)
    with engine.begin() as conn:
        ids = tenant_ids(conn, TENANT_A)
        conn.execute(text("UPDATE tenants SET region = 'in' WHERE id = 'ten-nb'"))
    try:
        yield {"engine": engine, "ids": ids, "urls": test_db}
    finally:
        with engine.begin() as conn:
            conn.execute(
                text("DELETE FROM notification_deliveries WHERE event_id IN (SELECT id FROM emergency_broadcasts)")
            )
            conn.execute(text("DELETE FROM domain_events_outbox WHERE event_type = 'm85.broadcast.sent'"))
            conn.execute(text("DELETE FROM notification_templates WHERE event_type = 'm85.broadcast.sent'"))
            for table in ("muster_entries", "reunifications", "crisis_log_entries"):
                conn.execute(text(f"ALTER TABLE {table} DISABLE TRIGGER {table}_append_only"))
                conn.execute(text(f"DELETE FROM {table}"))  # noqa: S608
                conn.execute(text(f"ALTER TABLE {table} ENABLE TRIGGER {table}_append_only"))
            for table in ("emergency_broadcasts", "emergency_ai_drafts", "emergency_events"):
                conn.execute(text(f"DELETE FROM {table}"))  # noqa: S608
            conn.execute(text("DELETE FROM learners WHERE id LIKE 'm60-lrn-%'"))
            conn.execute(text("UPDATE tenants SET region = 'us' WHERE id = 'ten-nb'"))
        engine.dispose()


def test_empty_reads_and_filters(client: TestClient, kc: FakeKeycloak, emergency_db: dict[str, Any]) -> None:
    sign_in(client, kc, **MANAGER)
    for path in (
        "emergency-events",
        "emergency-broadcasts",
        "muster-entries",
        "reunifications",
        "crisis-log",
        "emergency-ai-drafts",
    ):
        response = client.get(API + path)
        assert response.status_code == 200, response.text
        assert response.json()["items"] == []
    assert client.get(API + "emergency-events/missing").status_code == 404
    assert client.get(API + "emergency-ai-drafts/missing").status_code == 404
    assert client.get(API + "emergency-events?status=unknown").status_code == 422
    assert client.get(API + "muster-entries?latest=unknown").status_code == 422
    assert client.get(API + "crisis-log?eventId=missing").status_code == 404


def test_tenant_isolation_and_database_permissions(
    client: TestClient, kc: FakeKeycloak, emergency_db: dict[str, Any]
) -> None:
    engine: Engine = emergency_db["engine"]
    with engine.begin() as conn:
        ids_b = tenant_ids(conn, TENANT_B)
        conn.execute(
            text("""
                INSERT INTO emergency_events
                (id, tenant_id, kind, mode, title, status, started_at,
                 started_by_staff_profile_id, created_at, updated_at)
                VALUES ('m85-tenant-b', 'ten-rv', 'fire', 'drill', 'Tenant B', 'active', now(), :staff, now(), now())
            """),
            {"staff": ids_b["staff1"]},
        )
    sign_in(client, kc, **MANAGER)
    assert client.get(API + "emergency-events").json()["total"] == 0
    assert client.get(API + "emergency-events/m85-tenant-b").status_code == 404
    assert client.get(API + "emergency-broadcasts?eventId=m85-tenant-b").status_code == 404
    _post(client, "emergency-events/m85-tenant-b/end", {"clientId": str(uuid4()), "deviceId": None}, 404)
    _post(
        client,
        "emergency-events",
        {
            "campusId": ids_b["campus"],
            "kind": "fire",
            "mode": "drill",
            "title": "Wrong campus",
            "clientId": str(uuid4()),
            "deviceId": None,
        },
        422,
        field="campusId",
    )

    app = create_engine(emergency_db["urls"].app_url)
    try:
        with app.connect() as conn:
            conn.execute(text("SELECT set_config('app.tenant_id', :t, false)"), {"t": TENANT_A})
            conn.commit()
            assert conn.scalar(text("SELECT count(*) FROM emergency_events")) == 0
            conn.rollback()
            for table in (
                "emergency_events",
                "emergency_broadcasts",
                "muster_entries",
                "reunifications",
                "crisis_log_entries",
                "emergency_ai_drafts",
            ):
                with pytest.raises(ProgrammingError), conn.begin():
                    conn.execute(text(f"DELETE FROM {table}"))  # noqa: S608
            for table in ("muster_entries", "reunifications", "crisis_log_entries"):
                with pytest.raises(ProgrammingError), conn.begin():
                    conn.execute(text(f"UPDATE {table} SET id = id"))  # noqa: S608
                with pytest.raises(ProgrammingError), conn.begin():
                    conn.execute(text(f"TRUNCATE {table}"))
            with pytest.raises(ProgrammingError), conn.begin():
                conn.execute(text("INSERT INTO emergency_ai_drafts (id) VALUES ('forbidden')"))
    finally:
        app.dispose()

    with pytest.raises(IntegrityError), engine.begin() as conn:
        conn.execute(text("UPDATE emergency_events SET status = 'cancelled' WHERE id = 'm85-tenant-b'"))
    for table in ("muster_entries", "reunifications", "crisis_log_entries"):
        with pytest.raises(ProgrammingError, match="append-only"), engine.begin() as conn:
            conn.execute(text(f"TRUNCATE {table}"))

    with engine.begin() as conn:
        conn.execute(text("UPDATE entitlements SET enabled = false WHERE tenant_id = 'ten-nb' AND module_id = 'M85'"))
    try:
        sign_in(client, kc, **MANAGER)
        response = client.get(API + "emergency-events")
        assert response.status_code == 403
        assert response.json()["error"]["code"] == "module_disabled"
    finally:
        with engine.begin() as conn:
            conn.execute(
                text("UPDATE entitlements SET enabled = true WHERE tenant_id = 'ten-nb' AND module_id = 'M85'")
            )
