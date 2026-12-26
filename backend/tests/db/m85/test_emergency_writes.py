"""Emergency event, offline capture and guardian pickup checks."""

from typing import Any
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError, ProgrammingError
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from nexus.modules.m07.channels import LogChannel, dev_channels
from nexus.settings import Settings
from nexus.workers.outbox import notifications, run_once
from tests.db.auth_fixtures import sign_in
from tests.db.m60 import (
    GUARDIAN,
    MANAGER,
    OTHER_STAFF,
    TEACHER,
    TENANT_A,
    TENANT_B,
    grant_role_permission,
    revoke_role_permission,
)
from tests.db.m60.test_visitor_writes import _post
from tests.db.m85.test_emergency import emergency_db as emergency_db
from tests.fake_keycloak import FakeKeycloak


@pytest.mark.anyio
async def test_broadcast_worker(client: TestClient, kc: FakeKeycloak, emergency_db: dict[str, Any]) -> None:
    sign_in(client, kc, **MANAGER)
    event = _post(
        client,
        "emergency-events",
        {
            "kind": "fire",
            "mode": "drill",
            "title": "Drill",
            "campusId": None,
            "clientId": str(uuid4()),
            "deviceId": None,
        },
        201,
    ).json()
    body = {
        "eventId": event["id"],
        "channels": ["sms", "push"],
        "audiences": ["staff", "guardians"],
        "message": "Proceed to assembly point",
        "aiDraftId": None,
    }
    sent = _post(client, "emergency-broadcasts", body, 201).json()
    assert sent["delivered"] == sent["failed"] == 0
    _post(client, "emergency-broadcasts", body, 201)
    _post(client, "emergency-broadcasts", {**body, "channels": ["email"]}, 201)
    engine = emergency_db["engine"]
    with engine.begin() as conn:
        people = set(
            conn.scalars(
                text(
                    "SELECT DISTINCT person_id FROM role_profiles "
                    "WHERE tenant_id = :t AND kind IN ('staff', 'guardian')"
                ),
                {"t": TENANT_A},
            )
        )
        outbox = conn.execute(
            text("SELECT correlation_id, payload FROM domain_events_outbox WHERE event_id = :id"), {"id": sent["id"]}
        ).one()
        assert outbox.correlation_id == sent["id"]
        assert set(outbox.payload["recipientPersonIds"]) == people
        assert outbox.payload == {
            "recipientPersonIds": outbox.payload["recipientPersonIds"],
            "urgent": True,
            "channels": body["channels"],
            "values": {"message": body["message"]},
        }
        assert sent["queued"] == len(people)
        assert (
            conn.scalar(text("SELECT count(*) FROM notification_templates WHERE event_type = 'm85.broadcast.sent'"))
            == 9
        )
        users = conn.execute(
            text(
                "SELECT DISTINCT u.id, u.person_id FROM users u JOIN role_profiles r ON r.person_id = u.person_id "
                "WHERE r.tenant_id = :t AND r.kind IN ('staff', 'guardian') ORDER BY u.id LIMIT 2"
            ),
            {"t": TENANT_A},
        ).all()
        assert len(users) == 2
        for index, (user, _) in enumerate(users):
            conn.execute(
                text(
                    "INSERT INTO notification_preferences (id, tenant_id, user_id, channel, event_type, enabled, "
                    "quiet_start, quiet_end, time_zone) VALUES (:id, :t, :u, 'sms', 'm85.broadcast.sent', "
                    ":enabled, '00:00', '23:59', 'UTC')"
                ),
                {"id": f"m85-test-pref-{index}", "t": TENANT_A, "u": user, "enabled": index == 1},
            )
    async_engine = create_async_engine(emergency_db["urls"].app_url)
    sink = LogChannel()
    try:
        assert (
            await run_once(
                async_sessionmaker(async_engine),
                Settings(environment="test", region="in"),
                notifications(dev_channels(sink)),
            )
            >= 3
        )
    finally:
        await async_engine.dispose()
        with engine.begin() as conn:
            conn.execute(text("DELETE FROM notification_preferences WHERE id LIKE 'm85-test-pref-%'"))
    with engine.connect() as conn:
        rows = conn.execute(
            text("SELECT recipient_person_id, channel, status FROM notification_deliveries WHERE event_id = :id"),
            {"id": sent["id"]},
        ).all()
    delivered = {person for person, channel, status in rows if channel == "sms" and status == "sent"}
    assert delivered
    assert users[0].person_id not in delivered
    assert users[1].person_id in delivered
    assert all(status == "failed" for _, channel, status in rows if channel == "push")
    assert all(channel in ("sms", "push") for _, channel, _ in rows)
    assert {m.recipient_person_id for m in sink.sent if m.channel == "sms" and m.body == body["message"]} == delivered
    found = next(row for row in client.get("/api/v1/emergency-broadcasts").json()["items"] if row["id"] == sent["id"])
    assert found["delivered"] == len(delivered)
    assert found["failed"] == len(people - delivered)
    with engine.begin() as conn:
        conn.execute(text("SET LOCAL ROLE nexus_app"))
        conn.execute(text("SELECT set_config('app.tenant_id', :tenant, true)"), {"tenant": TENANT_B})
        assert (
            conn.scalar(text("SELECT count(*) FROM notification_deliveries WHERE event_id = :id"), {"id": sent["id"]})
            == 0
        )


def test_emergency_and_guardian_release(client: TestClient, kc: FakeKeycloak, emergency_db: dict[str, Any]) -> None:
    sign_in(client, kc, **MANAGER)
    ids = emergency_db["ids"]
    engine = emergency_db["engine"]
    event = _post(
        client,
        "emergency-events",
        {
            "campusId": ids["campus"],
            "kind": "fire",
            "mode": "drill",
            "title": "Evacuation drill",
            "clientId": str(uuid4()),
            "deviceId": None,
        },
        201,
    ).json()
    event_id = event["id"]
    with pytest.raises(ProgrammingError, match="permission denied"), engine.begin() as conn:
        conn.execute(text("SET LOCAL ROLE nexus_app"))
        conn.execute(text("SELECT set_config('app.tenant_id', :tenant, true)"), {"tenant": TENANT_A})
        conn.execute(text("UPDATE emergency_events SET client_id = client_id WHERE id = :id"), {"id": event_id})
    body = {
        "eventId": event_id,
        "personKind": "learner",
        "personRefId": ids["learner_rp"],
        "status": "released",
        "assemblyPoint": None,
        "at": event["startedAt"],
        "clientId": str(uuid4()),
        "deviceId": None,
    }
    _post(client, "muster-entries", body, 422, key=None, field="status")
    with engine.begin() as conn:
        guardian_person = conn.scalar(
            text("""
                SELECT person_id FROM role_profiles
                WHERE tenant_id = 'ten-nb' AND kind = 'guardian'
                AND NOT EXISTS (
                    SELECT 1 FROM guardian_relationships g JOIN learners l ON g.learner_person_id = l.person_id
                    WHERE g.tenant_id = 'ten-nb' AND l.id = :learner AND g.guardian_person_id = role_profiles.person_id
                )
                LIMIT 1
            """),
            {"learner": ids["learner"]},
        )
    assert guardian_person
    release = {
        "eventId": event_id,
        "learnerId": ids["learner"],
        "collectorKind": "guardian",
        "collectorRefId": guardian_person,
        "verification": "photo_id",
        "releasedAt": event["startedAt"],
        "clientId": str(uuid4()),
        "deviceId": None,
    }
    _post(client, "reunifications", release, 422, key=None, field="collectorRefId")
    relationship = "m85-test-relationship"
    try:
        with engine.begin() as conn:
            conn.execute(
                text("""
                INSERT INTO guardian_relationships
                (id, tenant_id, guardian_person_id, learner_person_id, kind,
                 parental_responsibility, lives_with_learner, contact_priority, pickup_right, effective_from)
                SELECT :id, tenant_id, :g, person_id, 'parent',
                    true, true, 1, 'not_allowed', '2000-01-01'
                FROM learners WHERE id = :learner
            """),
                {"id": relationship, "g": guardian_person, "learner": ids["learner"]},
            )
        _post(client, "reunifications", release, 422, key=None, field="collectorRefId")
        with engine.begin() as conn:
            conn.execute(
                text(
                    "UPDATE guardian_relationships SET pickup_right = 'court_restricted', "
                    "court_order_note = :note WHERE id = :id"
                ),
                {"id": relationship, "note": "v1:1:YQ==:YQ=="},
            )
        _post(client, "reunifications", release, 422, key=None, field="collectorRefId")
        # Even if a second allowed relationship row exists, an active court restriction refuses release.
        with engine.begin() as conn:
            conn.execute(
                text("""
                INSERT INTO guardian_relationships
                (id, tenant_id, guardian_person_id, learner_person_id, kind,
                 parental_responsibility, lives_with_learner, contact_priority, pickup_right, effective_from)
                SELECT 'm85-test-allowed-dup', tenant_id, :g, person_id, 'other',
                    true, true, 2, 'allowed', '2000-01-01'
                FROM learners WHERE id = :learner
            """),
                {"g": guardian_person, "learner": ids["learner"]},
            )
        try:
            refused = _post(client, "reunifications", release, 422, key=None, field="collectorRefId").json()
            assert "court" not in str(refused).lower()
        finally:
            with engine.begin() as conn:
                conn.execute(text("DELETE FROM guardian_relationships WHERE id = 'm85-test-allowed-dup'"))
        with engine.begin() as conn:
            conn.execute(
                text(
                    "UPDATE guardian_relationships SET pickup_right = 'allowed', court_order_note = NULL, "
                    "effective_to = '2001-01-01' WHERE id = :id"
                ),
                {"id": relationship},
            )
        _post(client, "reunifications", release, 422, key=None, field="collectorRefId")
        with engine.begin() as conn:
            conn.execute(
                text("UPDATE guardian_relationships SET effective_to = NULL WHERE id = :id"), {"id": relationship}
            )
        with engine.begin() as conn:
            conn.execute(
                text("""
                    INSERT INTO authorised_pickups
                    (id, tenant_id, learner_person_id, name, phone, relationship_label, valid_from, valid_to,
                     added_by_person_id)
                    SELECT 'm85-expired-pickup', tenant_id, person_id, 'Test collector', '+12345678901',
                        'Family friend', '2000-01-01', '2001-01-01', :guardian
                    FROM learners WHERE id = :learner
                """),
                {"guardian": guardian_person, "learner": ids["learner"]},
            )
        _post(
            client,
            "reunifications",
            {**release, "collectorKind": "authorised_person", "collectorRefId": "m85-expired-pickup"},
            422,
            key=None,
            field="collectorRefId",
        )
        created = _post(client, "reunifications", release, 201, key=None).json()
        assert _post(client, "reunifications", release, 200, key=None).json() == created
        _post(client, "reunifications", {**release, "deviceId": "tablet-2"}, 409, key=None)
        assert _post(client, "reunifications", release, 200, key=None).json() == created
        body["deviceId"] = "tablet-1"
        mark = _post(client, "muster-entries", body, 201, key=None).json()
        _post(client, "muster-entries", {**body, "deviceId": "tablet-2"}, 409, key=None)
        _post(client, "muster-entries", {**body, "deviceId": None}, 409, key=None)
        assert _post(client, "muster-entries", body, 200, key=None).json() == mark
        _post(client, "reunifications", {**release, "clientId": str(uuid4())}, 409, key=None)
        _post(
            client,
            "emergency-broadcasts",
            {
                "eventId": event_id,
                "channels": ["panel"],
                "audiences": ["staff"],
                "message": "Drill",
                "aiDraftId": None,
            },
            201,
        )
        log = _post(
            client, "crisis-log", {"eventId": event_id, "kind": "action", "text": "Drill completed"}, 201
        ).json()
        with engine.connect() as conn:
            sealed = conn.scalar(text("SELECT text FROM crisis_log_entries WHERE id = :id"), {"id": log["id"]})
            assert sealed.startswith("v1:") and "Drill completed" not in sealed
        assert client.get("/api/v1/crisis-log").json()["items"][0]["text"] == "Drill completed"
        for table in ("muster_entries", "reunifications", "crisis_log_entries"):
            with pytest.raises(ProgrammingError, match="append-only"), engine.begin() as conn:
                conn.execute(text(f"UPDATE {table} SET id = id"))  # noqa: S608
            with pytest.raises(ProgrammingError, match="append-only"), engine.begin() as conn:
                conn.execute(text(f"DELETE FROM {table}"))  # noqa: S608
        with pytest.raises(IntegrityError), engine.begin() as conn:
            conn.execute(
                text("""
                INSERT INTO muster_entries
                (id, tenant_id, event_id, person_kind, person_ref_id, status, assembly_point, at,
                 client_id, device_id, recorded_by_staff_profile_id)
                SELECT 'm85-duplicate', tenant_id, event_id, person_kind, person_ref_id, status, assembly_point, at,
                    client_id, device_id, recorded_by_staff_profile_id
                FROM muster_entries
            """)
            )
        with pytest.raises(IntegrityError), engine.begin() as conn:
            conn.execute(
                text("""
                INSERT INTO reunifications
                (id, tenant_id, event_id, learner_id, collector_kind, collector_ref_id, verification, released_at,
                 client_id, device_id, recorded_by_staff_profile_id)
                SELECT 'm85-duplicate', tenant_id, event_id, learner_id, collector_kind, collector_ref_id, verification,
                    released_at, gen_random_uuid(), device_id, recorded_by_staff_profile_id
                FROM reunifications
            """)
            )
        with pytest.raises(IntegrityError), engine.begin() as conn:
            conn.execute(
                text("""
                INSERT INTO crisis_log_entries (id, tenant_id, event_id, kind, text, at, author_staff_profile_id)
                SELECT 'm85-plaintext', tenant_id, event_id, kind, 'plaintext', at, author_staff_profile_id
                FROM crisis_log_entries
            """)
            )
        assert client.get(f"/api/v1/muster-entries?eventId={event_id}&latest=true").json()["total"] == 1
        assert client.get(f"/api/v1/reunifications?eventId={event_id}&learnerId={ids['learner']}").json()["total"] == 1
        with engine.begin() as conn:
            grant_role_permission(conn, TENANT_A, "role-nb-teacher", "m85.muster.record")
        try:
            sign_in(client, kc, **OTHER_STAFF)
            _post(client, "muster-entries", body, 409, key=None)
            _post(client, "reunifications", release, 409, key=None)
        finally:
            with engine.begin() as conn:
                revoke_role_permission(conn, TENANT_A, "role-nb-teacher", "m85.muster.record")
        sign_in(client, kc, **MANAGER)
        finish = {"clientId": str(uuid4()), "deviceId": "tablet-1"}
        ended = _post(client, f"emergency-events/{event_id}/end", finish, 200).json()
        assert _post(client, f"emergency-events/{event_id}/end", finish, 200).json() == ended
        _post(client, f"emergency-events/{event_id}/end", {**finish, "clientId": str(uuid4())}, 409)
        with engine.begin() as conn:
            grant_role_permission(conn, TENANT_A, "role-nb-teacher", "m85.emergency.manage")
        try:
            sign_in(client, kc, **OTHER_STAFF)
            _post(client, f"emergency-events/{event_id}/end", finish, 409)
        finally:
            with engine.begin() as conn:
                revoke_role_permission(conn, TENANT_A, "role-nb-teacher", "m85.emergency.manage")
        sign_in(client, kc, **MANAGER)
        _post(client, f"emergency-events/{event_id}/cancel", {"clientId": str(uuid4()), "deviceId": None}, 409)
        start = {"campusId": ids["campus"], "kind": "fire", "mode": "drill", "title": "Second drill"}
        other = _post(client, "emergency-events", {**start, "clientId": str(uuid4()), "deviceId": None}, 201).json()
        _post(client, f"emergency-events/{other['id']}/end", finish, 409)
        _post(client, f"emergency-events/{other['id']}/cancel", {"clientId": str(uuid4()), "deviceId": None}, 200)
    finally:
        with engine.begin() as conn:
            conn.execute(text("DELETE FROM guardian_relationships WHERE id = :id"), {"id": relationship})
            conn.execute(text("DELETE FROM authorised_pickups WHERE id = 'm85-expired-pickup'"))


def test_draft_broadcast_and_permission_guards(
    client: TestClient, kc: FakeKeycloak, emergency_db: dict[str, Any]
) -> None:
    engine = emergency_db["engine"]
    sign_in(client, kc, **MANAGER)
    payload = {
        "campusId": None,
        "kind": "fire",
        "mode": "drill",
        "title": "Drill",
        "clientId": str(uuid4()),
        "deviceId": None,
    }
    _post(client, "emergency-events", payload, 400, key=None)
    key = str(uuid4())
    event = _post(client, "emergency-events", payload, 201, key=key).json()
    assert _post(client, "emergency-events", payload, 201, key=key).json() == event
    assert _post(client, "emergency-events", payload, 200).json() == event
    _post(client, "emergency-events", {**payload, "deviceId": "other"}, 409)
    _post(client, "emergency-events", {**payload, "clientId": str(uuid4())}, 409)
    event_id = event["id"]
    with pytest.raises(ProgrammingError, match="permission denied"), engine.begin() as conn:
        conn.execute(text("SET LOCAL ROLE nexus_app"))
        conn.execute(text("SELECT set_config('app.tenant_id', :tenant, true)"), {"tenant": TENANT_A})
        conn.execute(text("UPDATE emergency_events SET client_id = client_id WHERE id = :id"), {"id": event_id})
    with engine.begin() as conn:
        conn.execute(
            text("""
                INSERT INTO emergency_ai_drafts
                (id, tenant_id, event_id, kind, ai_generated, text, reasons, decision, created_at)
                VALUES ('m85-draft', 'ten-nb', :event, 'broadcast_message', true, 'Drill',
                        ARRAY['Safety'], 'pending', now())
            """),
            {"event": event_id},
        )
    broadcast = {
        "eventId": event_id,
        "channels": ["panel"],
        "audiences": ["guardians"],
        "message": "Drill",
        "aiDraftId": "m85-draft",
    }
    _post(client, "emergency-broadcasts", broadcast, 422, field="aiDraftId")
    draft = _post(client, "emergency-ai-drafts/m85-draft/decide", {"decision": "accepted"}, 200).json()
    assert draft["decision"] == "accepted"
    _post(client, "emergency-ai-drafts/m85-draft/decide", {"decision": "rejected"}, 409)
    _post(client, "emergency-broadcasts", {**broadcast, "message": "Different"}, 422, field="aiDraftId")
    sent = _post(client, "emergency-broadcasts", broadcast, 201).json()
    assert sent["delivered"] == sent["failed"] == 0
    _post(client, "emergency-broadcasts", {**broadcast, "audiences": ["staff"]}, 201)
    for statement in (
        "UPDATE emergency_events SET kind = 'unknown'",
        "UPDATE emergency_events SET mode = 'unknown'",
        "UPDATE emergency_events SET title = ''",
        "UPDATE emergency_events SET status = 'unknown'",
        "UPDATE emergency_events SET ended_at = now()",
        "UPDATE emergency_events SET status = 'ended', ended_at = started_at - interval '1 day'",
        "UPDATE emergency_events SET updated_at = created_at - interval '1 day'",
        "UPDATE emergency_broadcasts SET channels = ARRAY[]::text[]",
        "UPDATE emergency_broadcasts SET audiences = ARRAY['unknown']",
        "UPDATE emergency_broadcasts SET message = ''",
        "UPDATE emergency_broadcasts SET queued = -1",
        "UPDATE emergency_ai_drafts SET kind = 'unknown'",
        "UPDATE emergency_ai_drafts SET ai_generated = false",
        "UPDATE emergency_ai_drafts SET text = ''",
        "UPDATE emergency_ai_drafts SET reasons = ARRAY[]::text[]",
        "UPDATE emergency_ai_drafts SET decision = 'unknown'",
        "UPDATE emergency_ai_drafts SET decided_by_staff_profile_id = NULL",
        "UPDATE emergency_ai_drafts SET decided_at = NULL",
        "UPDATE emergency_ai_drafts SET decided_at = created_at - interval '1 day'",
    ):
        with pytest.raises(IntegrityError), engine.begin() as conn:
            conn.execute(text(statement))
    assert client.get("/api/v1/emergency-ai-drafts?decision=accepted").json()["total"] == 1
    assert client.get("/api/v1/emergency-ai-drafts/m85-draft").json() == draft
    assert client.get(f"/api/v1/emergency-events/{event_id}").json() == event
    sign_in(client, kc, **GUARDIAN)
    rows = client.get("/api/v1/emergency-broadcasts").json()["items"]
    assert [row["id"] for row in rows] == [sent["id"]]
    for path in ("muster-entries", "reunifications", "crisis-log", "emergency-ai-drafts"):
        assert client.get("/api/v1/" + path).status_code == 403
    _post(client, "emergency-events", payload, 403)
    sign_in(client, kc, **TEACHER)
    _post(client, "emergency-events", payload, 403)
    sign_in(client, kc, **MANAGER)
    _post(client, f"emergency-events/{event_id}/cancel", {"clientId": str(uuid4()), "deviceId": None}, 200)
    _post(client, "emergency-broadcasts", broadcast, 409)
    _post(client, "crisis-log", {"eventId": event_id, "kind": "action", "text": "Cancelled"}, 409)
