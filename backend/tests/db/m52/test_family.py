"""Family message scope, delayed dispatch and replay."""

from datetime import UTC, datetime
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from nexus.modules.m07.channels import LogChannel, dev_channels
from nexus.settings import Settings
from nexus.workers.outbox import notifications, run_once
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.db.m52 import manager, post, tap
from tests.db.m52 import transport_db as transport_db
from tests.db.m60 import API, GUARDIAN, TENANT_A, tenant_ids
from tests.fake_keycloak import FakeKeycloak

TRIP = "transport-trips/trip-ten-nb/status"


@pytest.mark.anyio
async def test_bus_messages(client: TestClient, kc: FakeKeycloak, transport_db: Engine, test_db: DbUrls) -> None:
    manager(client, kc)
    with transport_db.begin() as conn:
        learner = tenant_ids(conn, TENANT_A)["learner"]
        conn.execute(
            text("""
                INSERT INTO guardian_relationships
                    (id, tenant_id, guardian_person_id, learner_person_id, kind, parental_responsibility,
                     lives_with_learner, contact_priority, pickup_right, effective_from)
                SELECT 'm52-trip-relationship', l.tenant_id, u.person_id, l.person_id, 'parent', true,
                    true, 1, 'not_allowed', '2000-01-01'
                FROM learners l JOIN users u ON u.tenant_id = l.tenant_id AND u.email = :email
                WHERE l.id = :learner ON CONFLICT DO NOTHING
            """),
            {"email": GUARDIAN["email"], "learner": learner},
        )
    stop = {"learnerId": learner, "routeId": "route-ten-nb", "stopId": "a", "validFrom": "2000-01-01", "validTo": None}
    post(client, "stop-assignments", stop, 201)
    post(client, TRIP, tap("start"), 200)

    async def dispatch() -> None:
        engine = create_async_engine(test_db.app_url)
        try:
            await run_once(
                async_sessionmaker(engine),
                Settings(environment="test", region="in"),
                notifications(dev_channels(LogChannel())),
            )
        finally:
            await engine.dispose()

    for event in ("boarded", "alighted"):
        body = {
            "tripId": "trip-ten-nb",
            "learnerId": learner,
            "stopId": "a",
            "event": event,
            "method": "manual",
            "at": datetime.now(UTC).isoformat().replace("+00:00", "Z"),
            "clientId": str(uuid4()),
            "deviceId": "bus",
        }
        post(client, "boarding-scans", body, 201)
        post(client, "boarding-scans", body, 200)
        if event == "boarded":
            await dispatch()
            with transport_db.begin() as conn:
                assert (
                    conn.scalar(
                        text("SELECT count(*) FROM notification_deliveries WHERE event_id LIKE 'boarding-scan-%'")
                    )
                    == 1
                )
    post(client, TRIP, tap("end", delayMinutes=None), 200)
    path = API + "bus-messages"
    assert client.get(path).json()["total"] == 0
    sign_in(client, kc, **GUARDIAN)
    rows = client.get(path).json()["items"]
    assert len(rows) == 2 and {row["event"] for row in rows} == {"boarded", "arrived"}
    assert set(rows[0]) == {"name", "at", "event", "id"}
    with transport_db.begin() as conn:
        assert (
            conn.scalar(text("SELECT count(*) FROM domain_events_outbox WHERE event_type='m52.busMessage.sent'")) == 2
        )
        conn.execute(
            text("UPDATE guardian_relationships SET parental_responsibility=false WHERE id='m52-trip-relationship'")
        )
    assert client.get(path).json()["total"] == 0
    with transport_db.begin() as conn:
        conn.execute(
            text(
                "UPDATE guardian_relationships SET parental_responsibility=true,"
                "effective_to='2001-01-01' WHERE id='m52-trip-relationship'"
            )
        )
    assert client.get(path).json()["total"] == 0
    await dispatch()
    with transport_db.begin() as conn:
        assert (
            conn.scalar(text("SELECT count(*) FROM notification_deliveries WHERE event_id LIKE 'boarding-scan-%'")) == 1
        )
