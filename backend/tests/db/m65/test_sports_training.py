"""M65 training replay."""

import asyncio
import json
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from typing import cast
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from sqlalchemy.exc import DBAPIError, IntegrityError

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.idempotency import RESPONSE_FIELD
from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from nexus.core.vault import key_name
from tests.db.auth_fixtures import sign_in
from tests.db.m52 import key, manager, post
from tests.db.m60 import (
    API,
    GUARDIAN,
    TEACHER,
    TENANT_A,
    TENANT_B,
    grant_role_permission,
    revoke_role_permission,
    tenant_ids,
)
from tests.db.m64 import activities_db as activities_db
from tests.db.m65 import sports_db as sports_db
from tests.db.m65 import team_input
from tests.fake_keycloak import FakeKeycloak


def test_attendance(client: TestClient, kc: FakeKeycloak, sports_db: Engine) -> None:
    manager(client, kc)
    with sports_db.begin() as conn:
        ids = tenant_ids(conn, TENANT_A)
        foreign = tenant_ids(conn, TENANT_B)
    team = post(client, "sport-teams", team_input(ids["staff1"]), 201)
    session = post(
        client,
        "training-sessions",
        {
            "teamId": team["id"],
            "startsAt": "2026-12-20T10:00:00Z",
            "durationMinutes": 60,
            "focus": "Passing",
        },
        201,
    )
    body = {
        "sessionId": session["id"],
        "learnerId": ids["learner"],
        "status": "present",
        "clientId": str(uuid4()),
        "deviceId": "pitch-device",
        "at": datetime.now(UTC).isoformat().replace("+00:00", "Z"),
    }
    assert client.post(API + "training-attendance", json={**body, "learnerId": foreign["learner"]}).status_code == 404
    assert client.post(API + "training-attendance", json=body).status_code == 409
    post(
        client,
        f"sport-teams/{team['id']}/squad",
        {"squad": [{"learnerId": ids["learner"], "position": None, "captain": False}]},
        200,
    )
    response = client.post(API + "training-attendance", json=body)
    assert response.status_code == 201, response.text
    replay = client.post(API + "training-attendance", json=body)
    assert replay.status_code == 200
    assert replay.json() == response.json()
    for sql in (
        "UPDATE training_attendance SET status = 'absent'",
        "DELETE FROM training_attendance",
        "TRUNCATE training_attendance",
    ):
        with pytest.raises(DBAPIError), sports_db.begin() as conn:
            conn.execute(text(sql))
    for change in ("duration_minutes = 14", "duration_minutes = 301", "focus = ' '", "focus = repeat('a', 201)"):
        with pytest.raises(IntegrityError), sports_db.begin() as conn:
            conn.execute(text(f"UPDATE training_sessions SET {change}"))  # noqa: S608
    with pytest.raises(IntegrityError), sports_db.begin() as conn:
        conn.execute(
            text("""
                INSERT INTO training_attendance
                    (id, tenant_id, session_id, learner_id, status, client_id, device_id,
                     recorded_by_staff_profile_id, at)
                SELECT 'invalid-mark', tenant_id, session_id, learner_id, 'unknown', gen_random_uuid(),
                    device_id, recorded_by_staff_profile_id, at FROM training_attendance
            """)
        )
    assert client.post(API + "training-attendance", json={**body, "deviceId": "other-device"}).status_code == 409
    future = (datetime.now(UTC) + timedelta(hours=1)).isoformat().replace("+00:00", "Z")
    assert (
        client.post(API + "training-attendance", json={**body, "clientId": str(uuid4()), "at": future}).status_code
        == 422
    )


def test_fitness(client: TestClient, kc: FakeKeycloak, sports_db: Engine) -> None:
    role = "role-nb-teacher"
    permission = "m65.fitness.record"
    with sports_db.begin() as conn:
        ids = tenant_ids(conn, TENANT_A)
        existing = conn.scalar(
            text(
                "SELECT permission_code FROM role_permissions "
                "WHERE tenant_id = :t AND role_id = :r AND permission_code = :p"
            ),
            {"t": TENANT_A, "r": role, "p": permission},
        )
        revoke_role_permission(conn, TENANT_A, role, permission)
    try:
        sign_in(client, kc, **TEACHER)
        client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
        assert client.get(API + "fitness-records").status_code == 403
        with sports_db.begin() as conn:
            grant_role_permission(conn, TENANT_A, role, permission)
        body = {
            "learnerId": ids["learner"],
            "testName": "Sprint",
            "value": 12.5,
            "unit": "seconds",
            "testedOn": "2020-01-01",
            "notes": "Timed trial",
        }
        post(client, "fitness-records", {**body, "testedOn": "2099-01-01"}, 422)
        with sports_db.begin() as conn:
            before = set(conn.scalars(text("SELECT key FROM idempotency_keys WHERE tenant_id = 'ten-nb'")))
        headers = key()
        response = client.post(API + "fitness-records", json=body, headers=headers)
        assert response.status_code == 201, response.text
        row = response.json()
        assert client.post(API + "fitness-records", json=body, headers=headers).json() == row
        assert client.get(API + "fitness-records").json()["items"] == [row]
        for change in ("test_name = 'plain'", "value = '12.5'", "notes = 'plain'", "unit = 'invalid'"):
            with pytest.raises(IntegrityError), sports_db.begin() as conn:
                conn.execute(text(f"UPDATE fitness_records SET {change}"))  # noqa: S608
        with sports_db.begin() as conn:
            sealed = conn.execute(
                text("SELECT test_name, value, notes FROM fitness_records WHERE id = :id"), {"id": row["id"]}
            ).one()
            assert all(field.startswith("v1:") for field in sealed)
            assert sealed[0] != body["testName"] and sealed[1] != str(body["value"]) and sealed[2] != body["notes"]
            cached = conn.execute(text("SELECT key, response FROM idempotency_keys WHERE tenant_id = 'ten-nb'")).all()
            new = [value for cache_key, value in cached if cache_key not in before]
            assert len(new) == 1 and isinstance(new[0], str) and new[0].startswith("v1:")
            cipher: FieldCipher = cast(FastAPI, client.app).state.field_cipher
            decoded = asyncio.run(cipher.decrypt(key_name(TENANT_A, "field_health"), RESPONSE_FIELD, new[0]))
            assert json.loads(decoded) == row
            assert "Sprint" not in sealed[0] and "Timed trial" not in sealed[2]
            conn.execute(text("UPDATE fitness_records SET value = test_name WHERE id = :id"), {"id": row["id"]})
        unreadable = client.get(API + "fitness-records")
        assert unreadable.status_code == 500
        assert "Sprint" not in unreadable.text and "12.5" not in unreadable.text
    finally:
        with sports_db.begin() as conn:
            revoke_role_permission(conn, TENANT_A, role, permission)
            if existing:
                grant_role_permission(conn, TENANT_A, role, permission)


def test_coach_scope(client: TestClient, kc: FakeKeycloak, sports_db: Engine) -> None:
    manager(client, kc)
    role = "role-nb-teacher"
    with sports_db.begin() as conn:
        ids = tenant_ids(conn, TENANT_A)
        teacher = conn.scalar(
            text("""
                SELECT p.id FROM role_profiles p JOIN users u ON u.person_id = p.person_id
                WHERE u.email = :email AND p.kind = 'staff' AND p.status = 'active'
            """),
            {"email": TEACHER["email"]},
        )
        assert teacher is not None
        original = set(
            conn.scalars(
                text("""
                    DELETE FROM role_permissions WHERE tenant_id = 'ten-nb' AND role_id = 'role-nb-teacher'
                    AND permission_code LIKE 'm65.%' RETURNING permission_code
                """)
            )
        )
    try:
        team = post(client, "sport-teams", team_input(teacher), 201)
        other_staff = next(staff for staff in (ids["staff1"], ids["staff2"]) if staff != teacher)
        other = post(client, "sport-teams", {**team_input(other_staff), "name": "Other team"}, 201)
        post(client, "sport-teams", {**team_input(teacher), "active": False}, 201)
        for row in (team, other):
            post(
                client,
                f"sport-teams/{row['id']}/squad",
                {"squad": [{"learnerId": ids["learner"], "position": None, "captain": True}]},
                200,
            )
        for row in (team, other):
            fixture = post(
                client,
                "sport-fixtures",
                {
                    "teamId": row["id"],
                    "opponentKind": "school",
                    "opponentName": "Opposing school",
                    "houseId": None,
                    "startsAt": "2026-12-20T10:00:00Z",
                    "venue": "Pitch",
                    "homeAway": "home",
                    "eventId": None,
                },
                201,
            )
            post(client, f"sport-fixtures/{fixture['id']}/result", {"ourScore": 1, "theirScore": 0}, 200)
            post(
                client,
                f"sport-fixtures/{fixture['id']}/contributions",
                {"learnerId": ids["learner"], "kind": "goal", "value": 1, "minute": 10},
                201,
            )
        session_input = {
            "teamId": other["id"],
            "startsAt": "2026-12-20T10:00:00Z",
            "durationMinutes": 30,
            "focus": "Practice",
        }
        other_session = post(client, "training-sessions", session_input, 201)
        sign_in(client, kc, **TEACHER)
        client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
        assert client.get(API + "sport-teams").status_code == 403
        with sports_db.begin() as conn:
            grant_role_permission(conn, TENANT_A, role, "m65.sports.read")
        teams = client.get(API + "sport-teams").json()["items"]
        assert len(teams) == 2
        assert next(row for row in teams if row["id"] == team["id"])["squad"]
        assert not next(row for row in teams if row["id"] == other["id"])["squad"]
        assert client.get(API + "sport-fixtures").json()["total"] == 2
        assert client.get(API + "match-contributions").json()["total"] == 1
        assert client.get(API + "training-sessions").json()["total"] == 0
        assert client.get(API + f"training-attendance?sessionId={other_session['id']}").status_code == 404
        post(client, "training-sessions", session_input, 404)
        headers = key()
        body = {**session_input, "teamId": team["id"]}
        response = client.post(API + "training-sessions", json=body, headers=headers)
        assert response.status_code == 201, response.text
        session = response.json()
        mark = {
            "sessionId": session["id"],
            "learnerId": ids["learner"],
            "status": "present",
            "clientId": str(uuid4()),
            "deviceId": "pitch-device",
            "at": datetime.now(UTC).isoformat().replace("+00:00", "Z"),
        }
        with ThreadPoolExecutor(max_workers=2) as executor:
            results = list(executor.map(lambda _: client.post(API + "training-attendance", json=mark), range(2)))
        assert sorted(result.status_code for result in results) == [200, 201]
        assert results[0].json() == results[1].json()
        assert client.get(API + f"training-attendance?sessionId={session['id']}").json()["total"] == 1
        assert client.get(API + "fitness-records").status_code == 403
        with sports_db.begin() as conn:
            conn.execute(
                text("UPDATE sport_team_coaches SET staff_profile_id = :coach WHERE team_id = :team"),
                {"coach": other_staff, "team": team["id"]},
            )
        assert client.post(API + "training-sessions", json=body, headers=headers).status_code == 404
        with sports_db.begin() as conn:
            conn.execute(
                text("""
                    INSERT INTO guardian_relationships
                        (id, tenant_id, guardian_person_id, learner_person_id, kind, parental_responsibility,
                         lives_with_learner, contact_priority, pickup_right, effective_from)
                    SELECT 'm64-test-relationship', l.tenant_id, u.person_id, l.person_id, 'parent', true,
                        true, 1, 'not_allowed', '2000-01-01'
                    FROM learners l JOIN users u ON u.tenant_id = l.tenant_id AND u.email = :email
                    WHERE l.id = :learner
                    ON CONFLICT DO NOTHING
                """),
                {"email": GUARDIAN["email"], "learner": ids["learner"]},
            )
        sign_in(client, kc, **GUARDIAN)
        client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
        guardian_teams = client.get(API + "sport-teams")
        assert guardian_teams.status_code == 200, guardian_teams.text
        assert len(guardian_teams.json()["items"]) == 2
        assert all(row["squad"][0]["learnerId"] == ids["learner"] for row in guardian_teams.json()["items"])
        assert client.get(API + "match-contributions").json()["total"] == 2
        assert client.get(API + "training-sessions").json()["total"] == 2
        assert client.get(API + f"training-attendance?sessionId={session['id']}").json()["total"] == 1
        assert client.post(API + "training-attendance", json=mark).status_code == 403
        post(client, "sport-teams", team_input(teacher), 403)
    finally:
        with sports_db.begin() as conn:
            revoke_role_permission(conn, TENANT_A, role, "m65.sports.read")
            for permission in original:
                grant_role_permission(conn, TENANT_A, role, permission)
