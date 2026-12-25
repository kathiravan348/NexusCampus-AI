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


def test_gate_column_grants(hostel_db: Engine) -> None:
    with hostel_db.begin() as conn:
        for field in ("left_at", "returned_at", "learner_id", "leave_at", "return_by"):
            assert conn.scalar(
                text("SELECT has_column_privilege('nexus_app', 'out_passes', :field, 'UPDATE')"),
                {"field": field},
            ) == (field in ("left_at", "returned_at")), field


def test_gate_and_overdue(client: TestClient, kc: FakeKeycloak, hostel_db: Engine, test_db: DbUrls) -> None:
    manager(client, kc)
    with hostel_db.begin() as conn:
        ids = tenant_ids(conn, TENANT_A)
        seed = {"t": TENANT_A, "campus": ids["campus"], "staff": ids["staff1"], "learner": ids["learner"]}
        conn.execute(
            text(
                "INSERT INTO hostel_blocks (id, tenant_id, campus_id, name, gender, active) "
                "VALUES ('gate-test-block', :t, :campus, 'Gate test', 'mixed', true)"
            ),
            seed,
        )
        conn.execute(
            text(
                "INSERT INTO hostel_block_wardens (tenant_id, block_id, position, staff_profile_id) "
                "VALUES (:t, 'gate-test-block', 0, :staff)"
            ),
            seed,
        )
        conn.execute(
            text(
                "INSERT INTO hostel_rooms (id, tenant_id, block_id, number, floor, beds, accessible, active) "
                "VALUES ('gate-test-room', :t, 'gate-test-block', '1', 0, 1, false, true)"
            ),
            seed,
        )
        conn.execute(
            text(
                "INSERT INTO bed_allocations (id, tenant_id, room_id, bed_number, learner_id, from_date, status, "
                "allocated_by_staff_profile_id, created_at) VALUES ('gate-test-bed', :t, 'gate-test-room', 1, "
                ":learner, current_date, 'active', :staff, now()) ON CONFLICT DO NOTHING"
            ),
            seed,
        )
        conn.execute(
            text(
                "INSERT INTO guardian_relationships (id, tenant_id, guardian_person_id, learner_person_id, kind, "
                "parental_responsibility, lives_with_learner, contact_priority, pickup_right, effective_from, "
                "created_at, updated_at) SELECT 'gate-test-guardian', :t, rp.person_id, l.person_id, 'parent', "
                "true, true, 1, 'allowed', current_date-1, now(), now() FROM role_profiles rp JOIN learners l "
                "ON l.id=:learner WHERE rp.id=:staff"
            ),
            seed,
        )
        conn.execute(
            text(
                "INSERT INTO guardian_relationships (id, tenant_id, guardian_person_id, learner_person_id, kind, "
                "parental_responsibility, lives_with_learner, contact_priority, pickup_right, effective_from, "
                "created_at, updated_at) SELECT 'gate-test-other-guardian', rp.tenant_id, rp.person_id, "
                "l.person_id, 'parent', "
                "true, true, 2, 'allowed', current_date-1, now(), now() FROM role_profiles rp JOIN learners l "
                "ON l.id=:learner WHERE rp.tenant_id=:t AND rp.person_id<>l.person_id "
                "AND rp.person_id<>(SELECT person_id FROM role_profiles WHERE id=:staff) ORDER BY rp.id LIMIT 1"
            ),
            seed,
        )
    now = datetime.now(UTC).replace(microsecond=0)
    body = {
        "learnerId": ids["learner"],
        "reason": "Family visit",
        "leaveAt": now.isoformat().replace("+00:00", "Z"),
        "returnBy": (now + timedelta(hours=1)).isoformat().replace("+00:00", "Z"),
        "collectorKind": "staff",
        "collectorRefId": None,
    }
    gate: dict[str, object] = {
        "campusId": ids["campus"],
        "gateId": "north-gate",
        "subjectKind": "learner",
        "subjectRefId": ids["learner_rp"],
        "direction": "out",
        "method": "badge",
        "clientId": str(uuid4()),
        "at": body["leaveAt"],
    }
    post(client, "gate-log", gate, 201)
    row = post(client, "out-passes", body, 201)
    params = {"id": row["id"]}
    post(client, "gate-log", {**gate, "clientId": str(uuid4())}, 201)
    with hostel_db.begin() as conn:
        assert conn.scalar(text("SELECT status FROM out_passes WHERE id=:id"), params) == "requested"
        conn.execute(
            text(
                "UPDATE out_passes SET status='rejected', decided_by_staff_profile_id=:staff, decided_at=now() "
                "WHERE id=:id"
            ),
            {**params, "staff": ids["staff1"]},
        )
    post(client, "gate-log", {**gate, "clientId": str(uuid4())}, 201)
    with hostel_db.begin() as conn:
        assert conn.scalar(text("SELECT status FROM out_passes WHERE id=:id"), params) == "rejected"
        conn.execute(text("UPDATE out_passes SET status='approved' WHERE id=:id"), params)
    gate = {
        **gate,
        "clientId": str(uuid4()),
        "at": (now - timedelta(hours=3)).isoformat().replace("+00:00", "Z"),
    }
    early = post(client, "gate-log", gate, 201)
    with hostel_db.begin() as conn:
        assert conn.scalar(text("SELECT status FROM out_passes WHERE id=:id"), params) == "approved"
    post(
        client,
        "gate-log",
        {
            **gate,
            "subjectKind": "staff",
            "subjectRefId": ids["staff1"],
            "clientId": str(uuid4()),
            "at": body["leaveAt"],
        },
        201,
    )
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
        conn.execute(text("UPDATE out_passes SET status='approved', left_at=NULL WHERE id=:id"), params)
    post(client, "gate-log", gate, 200)
    with hostel_db.begin() as conn:
        assert conn.scalar(text("SELECT status FROM out_passes WHERE id=:id"), params) == "approved"
    gate = {**gate, "clientId": str(uuid4())}
    post(client, "gate-log", gate, 201)
    post(client, "gate-log", {**gate, "direction": "in", "clientId": str(uuid4())}, 201)
    with hostel_db.begin() as conn:
        assert conn.execute(text("SELECT status, returned_at FROM out_passes WHERE id=:id"), params).one() == (
            "returned",
            now,
        )
        conn.execute(text("UPDATE out_passes SET status='out', returned_at=NULL WHERE id=:id"), params)
    assert asyncio.run(run_sweep(test_db, now), loop_factory=asyncio.SelectorEventLoop) == 0
    late = now + timedelta(hours=2)
    assert asyncio.run(run_sweep(test_db, late), loop_factory=asyncio.SelectorEventLoop) == 1
    assert asyncio.run(run_sweep(test_db, late), loop_factory=asyncio.SelectorEventLoop) == 0
    with hostel_db.begin() as conn:
        assert conn.scalar(text("SELECT status FROM out_passes WHERE id=:id"), params) == "overdue"
        event = conn.execute(
            text("SELECT actor_id, payload FROM domain_events_outbox WHERE correlation_id=:corr AND event_type=:event"),
            {"corr": f"m53-overdue-{row['id']}", "event": EVENT},
        ).one()
        assert event.actor_id is None
        expected_recipients = conn.scalars(
            text(
                "SELECT rp.person_id FROM role_profiles rp JOIN hostel_block_wardens w "
                "ON w.staff_profile_id=rp.id JOIN hostel_rooms r ON r.block_id=w.block_id "
                "JOIN bed_allocations b ON b.room_id=r.id WHERE b.learner_id=:learner AND b.status='active' "
                "UNION SELECT g.guardian_person_id FROM guardian_relationships g JOIN learners l "
                "ON l.person_id=g.learner_person_id JOIN institutions i ON i.id=l.institution_id WHERE l.id=:learner "
                "AND (now() AT TIME ZONE i.time_zone)::date BETWEEN g.effective_from "
                "AND coalesce(g.effective_to,'infinity') "
                "UNION SELECT x.guardian_person_id FROM guardian_links x JOIN learners l "
                "ON l.person_id=x.learner_person_id WHERE l.id=:learner AND NOT EXISTS (SELECT 1 "
                "FROM guardian_relationships r WHERE r.guardian_person_id=x.guardian_person_id "
                "AND r.learner_person_id=x.learner_person_id)"
            ),
            {"learner": ids["learner"]},
        ).all()
        assert len(expected_recipients) >= 2
        assert event.payload == {
            "recipientPersonIds": sorted(expected_recipients),
            "values": {},
            "urgent": True,
            "channels": ["push", "email"],
        }
        assert (
            conn.scalar(text("SELECT count(*) FROM notification_templates WHERE event_type=:event"), {"event": EVENT})
            == 6
        )
        assert conn.execute(
            text("SELECT actor_kind, actor_id FROM audit_events WHERE action=:event AND target_id=:id"),
            {**params, "event": EVENT},
        ).one() == ("system", None)
    post(client, "gate-log", {**gate, "direction": "in", "clientId": str(uuid4())}, 201)
    with hostel_db.begin() as conn:
        assert conn.execute(text("SELECT status, returned_at FROM out_passes WHERE id=:id"), params).one() == (
            "returned",
            now,
        )
        conn.execute(
            text(
                "INSERT INTO out_passes (id, tenant_id, learner_id, reason, leave_at, return_by, collector_kind, "
                "status, decided_by_staff_profile_id, decided_at, left_at, created_at, updated_at) "
                "SELECT 'second-gate-pass', tenant_id, learner_id, reason, leave_at, return_by, collector_kind, "
                "'out', decided_by_staff_profile_id, decided_at, left_at, created_at, updated_at "
                "FROM out_passes WHERE id=:id"
            ),
            params,
        )
        conn.execute(
            text("UPDATE notification_templates SET body='Edited template' WHERE event_type=:event AND locale='en'"),
            {"event": EVENT},
        )
        other_tenant = conn.scalar(text("SELECT tenant_id FROM learners WHERE tenant_id<>:t LIMIT 1"), {"t": TENANT_A})
        assert other_tenant is not None
        other = tenant_ids(conn, other_tenant)
        conn.execute(
            text(
                "INSERT INTO out_passes (id, tenant_id, learner_id, reason, leave_at, return_by, collector_kind, "
                "status, decided_by_staff_profile_id, decided_at, left_at, created_at, updated_at) "
                "SELECT 'other-gate-pass', :t, :learner, reason, leave_at, return_by, collector_kind, 'out', "
                ":staff, decided_at, left_at, created_at, updated_at FROM out_passes WHERE id=:id"
            ),
            {**params, "t": other_tenant, "learner": other["learner"], "staff": other["staff1"]},
        )
    assert asyncio.run(run_sweep(test_db, late), loop_factory=asyncio.SelectorEventLoop) == 1
    with hostel_db.begin() as conn:
        assert conn.scalar(text("SELECT status FROM out_passes WHERE id='other-gate-pass'")) == "out"
        assert (
            conn.scalar(
                text("SELECT count(*) FROM notification_templates WHERE event_type=:event AND body='Edited template'"),
                {"event": EVENT},
            )
            == 2
        )
