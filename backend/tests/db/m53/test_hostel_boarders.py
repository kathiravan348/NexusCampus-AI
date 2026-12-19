"""Roll-call replay and sealed out-pass transitions."""

from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from sqlalchemy.exc import DBAPIError, IntegrityError

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from tests.db.auth_fixtures import sign_in
from tests.db.m52 import key, manager, post
from tests.db.m53 import hostel_db as hostel_db
from tests.db.m60 import API, GUARDIAN, TEACHER, TENANT_A, grant_role_permission, revoke_role_permission, tenant_ids
from tests.fake_keycloak import FakeKeycloak


def test_roll_calls(client: TestClient, kc: FakeKeycloak, hostel_db: Engine) -> None:
    manager(client, kc)
    with hostel_db.begin() as conn:
        ids = tenant_ids(conn, TENANT_A)
        staff = conn.scalar(
            text("""
            SELECT p.id FROM role_profiles p JOIN users u ON u.person_id = p.person_id
            WHERE u.email = :email AND p.kind = 'staff' AND p.status = 'active'
            ORDER BY p.id LIMIT 1
        """),
            {"email": TEACHER["email"]},
        )
        assert staff
        conn.execute(
            text("""
            UPDATE hostel_block_wardens SET staff_profile_id = :staff WHERE block_id = 'block-ten-nb'
        """),
            {"staff": staff},
        )
        conn.execute(
            text("""
            INSERT INTO hostel_blocks (id, tenant_id, campus_id, name, gender, active)
            SELECT 'block-annex', tenant_id, campus_id, 'Annex', gender, true
            FROM hostel_blocks WHERE id = 'block-ten-nb'
        """)
        )
        held = bool(
            conn.scalar(
                text("""
            SELECT count(*) FROM role_permissions WHERE tenant_id = 'ten-nb'
              AND role_id = 'role-nb-teacher' AND permission_code = 'm53.rollcall.record'
        """)
            )
        )
        read_held = bool(
            conn.scalar(
                text("""
            SELECT count(*) FROM role_permissions WHERE tenant_id = 'ten-nb'
              AND role_id = 'role-nb-teacher' AND permission_code = 'm53.hostel.read'
        """)
            )
        )
        grant_role_permission(conn, TENANT_A, "role-nb-teacher", "m53.rollcall.record")
        grant_role_permission(conn, TENANT_A, "role-nb-teacher", "m53.hostel.read")
    try:
        sign_in(client, kc, **TEACHER)
        client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
        verify_roll_calls(client, kc, hostel_db, ids)
    finally:
        with hostel_db.begin() as conn:
            if not held:
                revoke_role_permission(conn, TENANT_A, "role-nb-teacher", "m53.rollcall.record")
            if not read_held:
                revoke_role_permission(conn, TENANT_A, "role-nb-teacher", "m53.hostel.read")


def verify_roll_calls(client: TestClient, kc: FakeKeycloak, hostel_db: Engine, ids: dict[str, str]) -> None:
    now = datetime.now(UTC).isoformat().replace("+00:00", "Z")
    call = {
        "blockId": "block-ten-nb",
        "kind": "night",
        "takenAt": now,
        "clientId": str(uuid4()),
        "deviceId": "hostel-device",
    }
    response = client.post(API + "roll-calls", json=call)
    assert response.status_code == 201, response.text
    replay = client.post(API + "roll-calls", json=call)
    assert replay.status_code == 200 and replay.json() == response.json()
    assert client.post(API + "roll-calls", json={**call, "deviceId": "other"}).status_code == 409
    assert client.post(API + "roll-calls", json={**call, "blockId": "block-ten-rv"}).status_code == 404
    assert client.post(API + "roll-calls", json={**call, "blockId": "block-annex"}).status_code == 404
    mark = {
        "rollCallId": call["clientId"],
        "learnerId": ids["learner"],
        "status": "present",
        "at": now,
        "clientId": str(uuid4()),
        "deviceId": "hostel-device",
    }
    assert client.post(API + "roll-call-marks", json=mark).status_code == 409
    manager(client, kc)
    other_call = client.post(API + "roll-calls", json={**call, "blockId": "block-annex", "clientId": str(uuid4())})
    assert other_call.status_code == 201, other_call.text
    post(
        client,
        "bed-allocations",
        {
            "roomId": "room-ten-nb",
            "bedNumber": 1,
            "learnerId": ids["learner"],
            "fromDate": "2000-01-01",
            "toDate": None,
        },
        201,
    )
    post(
        client,
        "out-passes",
        {
            "learnerId": ids["learner"],
            "reason": "Family visit",
            "leaveAt": now,
            "returnBy": (datetime.fromisoformat(now) + timedelta(hours=1)).isoformat().replace("+00:00", "Z"),
            "collectorKind": "staff",
            "collectorRefId": None,
        },
        201,
    )
    sign_in(client, kc, **TEACHER)
    client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
    assert client.get(API + "roll-calls").json()["total"] == 1
    assert client.get(API + "bed-allocations").json()["total"] == 1
    assert client.get(API + "out-passes").json()["total"] == 1
    assert client.get(API + f"roll-calls/{other_call.json()['id']}/marks").status_code == 404
    response = client.post(API + "roll-call-marks", json=mark)
    assert response.status_code == 201, response.text
    replay = client.post(API + "roll-call-marks", json=mark)
    assert replay.status_code == 200 and replay.json() == response.json()
    assert client.post(API + "roll-call-marks", json={**mark, "deviceId": "other"}).status_code == 409
    assert client.get(API + f"roll-calls/{call['clientId']}/marks").json()["total"] == 1
    correction = {**mark, "clientId": str(uuid4()), "at": "2000-01-01T00:00:00Z", "status": "absent"}
    response = client.post(API + "roll-call-marks", json=correction)
    assert response.status_code == 201, response.text
    marks = client.get(API + f"roll-calls/{call['clientId']}/marks").json()["items"]
    assert [row["status"] for row in marks] == ["absent", "present"]
    with hostel_db.begin() as conn:
        conn.execute(text("UPDATE hostel_rooms SET block_id = 'block-annex' WHERE id = 'room-ten-nb'"))
    assert client.get(API + "bed-allocations").json()["total"] == 0
    assert client.get(API + "out-passes").json()["total"] == 0
    for sql in (
        "INSERT INTO roll_calls SELECT 'invalid', tenant_id, block_id, kind, taken_at, "
        "taken_by_staff_profile_id, gen_random_uuid(), device_id FROM roll_calls LIMIT 1",
        "INSERT INTO roll_calls SELECT new_id::text, tenant_id, block_id, 'invalid', taken_at, "
        "taken_by_staff_profile_id, new_id, device_id FROM roll_calls "
        "CROSS JOIN (SELECT gen_random_uuid() AS new_id) AS generated LIMIT 1",
        "INSERT INTO roll_call_marks SELECT 'invalid', tenant_id, roll_call_id, learner_id, 'invalid', at, "
        "gen_random_uuid(), device_id FROM roll_call_marks LIMIT 1",
    ):
        with pytest.raises(IntegrityError), hostel_db.begin() as conn:
            conn.execute(text(sql))
    for sql in (
        "UPDATE roll_calls SET kind = 'other'",
        "DELETE FROM roll_calls",
        "TRUNCATE roll_calls, roll_call_marks",
        "UPDATE roll_call_marks SET status = 'absent'",
        "DELETE FROM roll_call_marks",
        "TRUNCATE roll_call_marks",
    ):
        with pytest.raises(DBAPIError, match="append-only"), hostel_db.begin() as conn:
            conn.execute(text(sql))


def test_out_pass(client: TestClient, kc: FakeKeycloak, hostel_db: Engine) -> None:
    manager(client, kc)
    with hostel_db.begin() as conn:
        ids = tenant_ids(conn, TENANT_A)
        other = tenant_ids(conn, "ten-rv")
    now = datetime.now(UTC)
    body = {
        "learnerId": ids["learner"],
        "reason": "Medical appointment",
        "leaveAt": now.isoformat().replace("+00:00", "Z"),
        "returnBy": (now + timedelta(days=1)).isoformat().replace("+00:00", "Z"),
        "collectorKind": "staff",
        "collectorRefId": None,
    }
    headers = key()
    response = client.post(API + "out-passes", json=body, headers=headers)
    assert response.status_code == 201, response.text
    row = response.json()
    replay = client.post(API + "out-passes", json=body, headers=headers)
    assert replay.status_code == 200, replay.text
    assert replay.json() == row
    post(client, "out-passes", {**body, "learnerId": other["learner"]}, 404)
    assert client.get(API + "out-passes").json()["items"][0]["reason"] == body["reason"]
    with hostel_db.begin() as conn:
        sealed = conn.scalar(text("SELECT reason FROM out_passes WHERE id = :id"), {"id": row["id"]})
        assert sealed and sealed != body["reason"]
        assert (
            conn.scalar(
                text("""
            SELECT count(*) FROM audit_events WHERE target_id = :id AND changes::text ILIKE '%reason%'
        """),
                {"id": row["id"]},
            )
            == 0
        )
    for sql in (
        "UPDATE out_passes SET reason = 'plain'",
        "UPDATE out_passes SET return_by = leave_at + interval '31 days'",
        "UPDATE out_passes SET collector_kind = 'invalid'",
        "UPDATE out_passes SET collector_ref_id = 'invalid'",
        "UPDATE out_passes SET status = 'invalid'",
        "UPDATE out_passes SET status = 'approved'",
        "UPDATE out_passes SET decided_at = now()",
        "UPDATE out_passes SET left_at = now()",
        "UPDATE out_passes SET returned_at = now()",
        "UPDATE out_passes SET updated_at = created_at - interval '1 second'",
    ):
        with pytest.raises(IntegrityError), hostel_db.begin() as conn:
            conn.execute(text(sql))
    post(client, f"out-passes/{row['id']}/decide", {"decision": "rejected"}, 200)
    post(client, f"out-passes/{row['id']}/decide", {}, 409)


def test_guardian_approval(client: TestClient, kc: FakeKeycloak, hostel_db: Engine) -> None:
    manager(client, kc)
    with hostel_db.begin() as conn:
        ids = tenant_ids(conn, TENANT_A)
        birth = conn.scalar(
            text("""
            SELECT p.date_of_birth FROM people p JOIN learners l ON l.person_id = p.id
            WHERE l.id = :learner
        """),
            ids,
        )
        conn.execute(
            text("""
            UPDATE people SET date_of_birth = '2016-01-01'
            WHERE id = (SELECT person_id FROM learners WHERE id = :learner)
        """),
            ids,
        )
        conn.execute(
            text("""
            INSERT INTO guardian_relationships
                (id, tenant_id, guardian_person_id, learner_person_id, kind, parental_responsibility,
                 lives_with_learner, contact_priority, pickup_right, effective_from)
            SELECT 'm53-test-link', l.tenant_id, u.person_id, l.person_id, 'parent', true,
                true, 1, 'not_allowed', '2000-01-01'
            FROM learners l JOIN users u ON u.tenant_id = l.tenant_id AND u.email = :email
            WHERE l.id = :learner ON CONFLICT DO NOTHING
        """),
            {**ids, "email": GUARDIAN["email"]},
        )
        conn.execute(
            text("""
            INSERT INTO learners (id, tenant_id, institution_id, person_id, role_profile_id,
                learner_number, admission_date, status, retention_state)
            SELECT 'm53-other-learner', tenant_id, institution_id, person_id, id,
                'm53-other-learner', '2026-01-01', 'enrolled', 'active'
            FROM role_profiles rp WHERE tenant_id = 'ten-nb' AND kind = 'learner'
                AND id <> :learner_rp AND NOT EXISTS (SELECT FROM learners l WHERE l.role_profile_id = rp.id)
                ORDER BY id LIMIT 1
        """),
            ids,
        )
        read_held = bool(
            conn.scalar(
                text("""
            SELECT count(*) FROM role_permissions WHERE tenant_id = 'ten-nb'
                AND role_id = 'role-nb-guardian' AND permission_code = 'm53.hostel.read'
        """)
            )
        )
        grant_role_permission(conn, TENANT_A, "role-nb-guardian", "m53.hostel.read")
    try:
        now = datetime.now(UTC)
        body = {
            "learnerId": ids["learner"],
            "reason": "Family appointment",
            "leaveAt": now.isoformat().replace("+00:00", "Z"),
            "returnBy": (now + timedelta(days=1)).isoformat().replace("+00:00", "Z"),
            "collectorKind": "staff",
            "collectorRefId": None,
        }
        for index, learner_id in enumerate((ids["learner"], "m53-other-learner"), 1):
            post(
                client,
                "bed-allocations",
                {
                    "roomId": "room-ten-nb",
                    "bedNumber": index,
                    "learnerId": learner_id,
                    "fromDate": "2000-01-01",
                    "toDate": None,
                },
                201,
            )
            post(
                client,
                "mess-subscriptions",
                {
                    "blockId": "block-ten-nb",
                    "learnerId": learner_id,
                    "services": ["lunch"],
                    "dietTags": [],
                    "fromDate": "2000-01-01",
                    "toDate": "2099-01-01",
                },
                201,
            )
        post(client, "out-passes", {**body, "learnerId": "m53-other-learner"}, 201)
        sign_in(client, kc, **GUARDIAN)
        client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
        post(client, "out-passes", {**body, "learnerId": "missing"}, 404)
        post(client, "out-passes", {**body, "learnerId": "m53-other-learner"}, 404)
        for endpoint in ("bed-allocations", "mess-subscriptions"):
            response = client.get(API + endpoint)
            assert response.status_code == 200, response.text
            assert [item["learnerId"] for item in response.json()["items"]] == [ids["learner"]]
        headers = key()
        result = client.post(API + "out-passes", json=body, headers=headers)
        assert result.status_code == 201, result.text
        row = result.json()
        path = f"out-passes/{row['id']}"
        manager(client, kc)
        post(client, path + "/decide", {"decision": "approved"}, 409)
        sign_in(client, kc, **GUARDIAN)
        client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
        post(client, path + "/guardian-approve", {}, 200)
        post(client, path + "/guardian-approve", {}, 409)
        assert client.get(API + "out-passes").json()["total"] == 1
        manager(client, kc)
        post(client, path + "/decide", {"decision": "approved"}, 200)
        with hostel_db.begin() as conn:
            conn.execute(text("DELETE FROM guardian_relationships WHERE id = 'm53-test-link'"))
        sign_in(client, kc, **GUARDIAN)
        client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
        assert client.post(API + "out-passes", json=body, headers=headers).status_code == 404
    finally:
        with hostel_db.begin() as conn:
            conn.execute(text("DELETE FROM guardian_relationships WHERE id = 'm53-test-link'"))
            if not read_held:
                revoke_role_permission(conn, TENANT_A, "role-nb-guardian", "m53.hostel.read")
            conn.execute(
                text("""
                UPDATE people SET date_of_birth = :birth
                WHERE id = (SELECT person_id FROM learners WHERE id = :learner)
            """),
                {**ids, "birth": birth},
            )


def test_learner_request(client: TestClient, kc: FakeKeycloak, hostel_db: Engine) -> None:
    with hostel_db.begin() as conn:
        ids = tenant_ids(conn, TENANT_A)
        conn.execute(
            text("""
            INSERT INTO users (id, tenant_id, person_id, email, status, mfa_enabled, passkey_count, sso_only)
            SELECT 'm53-test-learner', tenant_id, person_id, 'm53-learner@example.test', 'active', false, 0, false
            FROM learners WHERE id = :learner
        """),
            ids,
        )
        conn.execute(
            text("""
            INSERT INTO roles (id, tenant_id, name, system, allowed_scope_kinds)
            VALUES ('m53-test-role', 'ten-nb', 'Learner out-pass test', false, ARRAY['own'])
        """)
        )
        grant_role_permission(conn, TENANT_A, "m53-test-role", "m53.outpass.request")
        conn.execute(
            text("""
            INSERT INTO role_assignments (id, tenant_id, user_id, role_id, scope_kind, effective_from, granted_by)
            VALUES ('m53-test-assignment', 'ten-nb', 'm53-test-learner', 'm53-test-role', 'own',
                '2000-01-01', 'test')
        """)
        )
    try:
        sign_in(client, kc, organization=[TENANT_A], email="m53-learner@example.test", sub="kc-m53-learner")
        client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
        now = datetime.now(UTC)
        body = {
            "learnerId": ids["learner"],
            "reason": "Family visit",
            "leaveAt": now.isoformat().replace("+00:00", "Z"),
            "returnBy": (now + timedelta(hours=2)).isoformat().replace("+00:00", "Z"),
            "collectorKind": "staff",
            "collectorRefId": None,
        }
        row = post(client, "out-passes", body, 201)
        post(client, f"out-passes/{row['id']}/guardian-approve", {}, 404)
    finally:
        with hostel_db.begin() as conn:
            conn.execute(text("DELETE FROM sessions WHERE user_id = 'm53-test-learner'"))
            conn.execute(text("DELETE FROM idempotency_keys WHERE user_id = 'm53-test-learner'"))
            conn.execute(text("DELETE FROM role_assignments WHERE id = 'm53-test-assignment'"))
            revoke_role_permission(conn, TENANT_A, "m53-test-role", "m53.outpass.request")
            conn.execute(text("DELETE FROM roles WHERE id = 'm53-test-role'"))
            conn.execute(text("DELETE FROM users WHERE id = 'm53-test-learner'"))
