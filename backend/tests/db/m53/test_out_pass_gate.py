"""M53 gate transitions and overdue notifications through tenant-scoped writes."""

import asyncio
from datetime import UTC, datetime, timedelta
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from nexus.core.tenancy import TenantContext, bind_tenant
from nexus.modules.m53.overdue import EVENT, sweep
from tests.db.conftest import DbUrls
from tests.db.m52 import manager, post
from tests.db.m53 import hostel_db as hostel_db
from tests.db.m60 import TENANT_A, tenant_ids
from tests.fake_keycloak import FakeKeycloak


async def run_sweep(test_db: DbUrls, now: datetime) -> int:
    engine = create_async_engine(test_db.app_url)
    try:
        async with async_sessionmaker(engine)() as session, session.begin():
            ctx = TenantContext(TENANT_A)
            await bind_tenant(session, ctx)
            return await sweep(session, ctx, now)
    finally:
        await engine.dispose()


def test_gate_and_overdue(client: TestClient, kc: FakeKeycloak, hostel_db: Engine, test_db: DbUrls) -> None:
    manager(client, kc)
    with hostel_db.begin() as conn:
        ids = tenant_ids(conn, TENANT_A)
        for field in ("status", "left_at", "returned_at", "updated_at"):
            assert conn.scalar(
                text("SELECT has_column_privilege('nexus_app', 'out_passes', :field, 'UPDATE')"),
                {"field": field},
            ), field
    now = datetime.now(UTC).replace(microsecond=0)
    body = {
        "learnerId": ids["learner"],
        "reason": "Family visit",
        "leaveAt": now.isoformat().replace("+00:00", "Z"),
        "returnBy": (now + timedelta(hours=1)).isoformat().replace("+00:00", "Z"),
        "collectorKind": "staff",
        "collectorRefId": None,
    }
    row = post(client, "out-passes", body, 201)
    params = {"id": row["id"]}
    with hostel_db.begin() as conn:
        conn.execute(
            text("UPDATE out_passes SET status='approved', decided_by_staff_profile_id=:staff, decided_at=now() "
                 "WHERE id=:id"),
            {**params, "staff": ids["staff1"]},
        )
    gate = {
        "campusId": ids["campus"],
        "gateId": "north-gate",
        "subjectKind": "learner",
        "subjectRefId": ids["learner_rp"],
        "direction": "out",
        "method": "badge",
        "clientId": str(uuid4()),
        "at": (now - timedelta(hours=3)).isoformat().replace("+00:00", "Z"),
    }
    early = post(client, "gate-log", gate, 201)
    with hostel_db.begin() as conn:
        assert conn.scalar(text("SELECT status FROM out_passes WHERE id=:id"), params) == "approved"
    gate = {**gate, "clientId": str(uuid4()), "at": body["leaveAt"]}
    post(client, "gate-log", {**gate, "correctsEntryId": early["id"]}, 201)
    with hostel_db.begin() as conn:
        assert conn.scalar(text("SELECT status FROM out_passes WHERE id=:id"), params) == "approved"
    gate = {**gate, "clientId": str(uuid4())}
    post(client, "gate-log", gate, 201)
    post(client, "gate-log", gate, 200)
    with hostel_db.begin() as conn:
        assert conn.execute(text("SELECT status, left_at FROM out_passes WHERE id=:id"), params).one() == ("out", now)
    assert asyncio.run(run_sweep(test_db, now)) == 0
    late = now + timedelta(hours=2)
    assert asyncio.run(run_sweep(test_db, late)) == 1
    assert asyncio.run(run_sweep(test_db, late)) == 0
    with hostel_db.begin() as conn:
        assert conn.scalar(text("SELECT status FROM out_passes WHERE id=:id"), params) == "overdue"
        event = conn.execute(
            text("SELECT actor_id, payload FROM domain_events_outbox WHERE correlation_id=:corr AND event_type=:event"),
            {"corr": f"m53-overdue-{row['id']}", "event": EVENT},
        ).one()
        assert event.actor_id is None
        assert event.payload == {
            "recipientPersonIds": event.payload["recipientPersonIds"],
            "values": {},
            "urgent": True,
            "channels": ["push", "email"],
        }
        assert conn.scalar(
            text("SELECT count(*) FROM notification_templates WHERE event_type=:event"), {"event": EVENT}
        ) == 6
    post(client, "gate-log", {**gate, "direction": "in", "clientId": str(uuid4())}, 201)
    with hostel_db.begin() as conn:
        assert conn.execute(text("SELECT status, returned_at FROM out_passes WHERE id=:id"), params).one() == (
            "returned", now,
        )
