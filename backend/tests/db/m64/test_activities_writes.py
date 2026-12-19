"""M64 catalogue writes."""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from sqlalchemy.exc import DBAPIError, IntegrityError

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from tests.db.auth_fixtures import sign_in
from tests.db.m52 import key, manager, post
from tests.db.m60 import API, TEACHER, TENANT_A, grant_role_permission, revoke_role_permission, tenant_ids
from tests.db.m64 import activities_db as activities_db
from tests.db.m64 import event_input
from tests.fake_keycloak import FakeKeycloak


def test_writes(client: TestClient, kc: FakeKeycloak, activities_db: Engine) -> None:
    manager(client, kc)
    with activities_db.begin() as conn:
        ids = tenant_ids(conn, TENANT_A)
    body = event_input()
    assert client.post(API + "campus-events", json=body).status_code == 422
    headers = key()
    response = client.post(API + "campus-events", json=body, headers=headers)
    assert response.status_code == 201, response.text
    event = response.json()
    assert client.post(API + "campus-events", json=body, headers=headers).json() == event
    path = API + f"campus-events/{event['id']}"
    assert client.patch(path, json={"status": "completed"}, headers=key()).status_code == 409
    assert client.patch(path, json={"status": "published"}, headers=key()).status_code == 200
    assert client.patch(path, json={"endsAt": body["startsAt"]}, headers=key()).status_code == 422
    for change in (
        "ends_at = starts_at",
        "ticket_price = 100",
        "ticket_price = -1, currency = 'INR'",
        "ticket_price = 1, currency = 'inr'",
        "capacity = 0",
        "capacity = 100001",
        "audiences = ARRAY['staff','staff']",
        "audiences = ARRAY['invalid']",
        "audiences = ARRAY[]::text[]",
        "kind = 'invalid'",
        "title = ' '",
        "venue = repeat('a', 101)",
        "status = 'invalid'",
        "updated_at = created_at - interval '1 day'",
    ):
        with pytest.raises(IntegrityError), activities_db.begin() as conn:
            conn.execute(text(f"UPDATE campus_events SET {change} WHERE id = :id"), {"id": event["id"]})  # noqa: S608
    club = {
        "name": "Music",
        "category": "Arts",
        "leaderStaffProfileIds": [ids["staff1"]],
        "meetingPattern": None,
        "maxMembers": 1,
        "active": True,
    }
    post(client, "clubs", {**club, "leaderStaffProfileIds": [ids["learner_rp"]]}, 409)
    row = post(client, "clubs", club, 201)
    for change in ("name = ' '", "category = repeat('a', 41)", "meeting_pattern = ' '", "max_members = 501"):
        with pytest.raises(IntegrityError), activities_db.begin() as conn:
            conn.execute(text(f"UPDATE clubs SET {change} WHERE id = :id"), {"id": row["id"]})  # noqa: S608
    with pytest.raises(IntegrityError), activities_db.begin() as conn:
        conn.execute(
            text("UPDATE club_leaders SET position = 5 WHERE club_id = :id"),
            {"id": row["id"]},
        )
    member = {"clubId": row["id"], "learnerId": ids["learner"], "role": "member"}
    membership = post(client, "club-memberships", member, 201)
    post(client, "club-memberships", member, 409)
    with pytest.raises(IntegrityError), activities_db.begin() as conn:
        conn.execute(
            text("""
                INSERT INTO club_memberships (id, tenant_id, club_id, learner_id, role, joined_on)
                SELECT 'duplicate', tenant_id, club_id, learner_id, role, joined_on
                FROM club_memberships WHERE id = :id
            """),
            {"id": membership["id"]},
        )
    for change in ("role = 'invalid'", "left_on = joined_on - 1"):
        with pytest.raises(IntegrityError), activities_db.begin() as conn:
            conn.execute(
                text(f"UPDATE club_memberships SET {change} WHERE id = :id"),  # noqa: S608
                {"id": membership["id"]},
            )
    post(client, f"club-memberships/{membership['id']}/leave", {}, 200)
    post(client, f"club-memberships/{membership['id']}/leave", {}, 409)
    assert client.patch(API + f"clubs/{row['id']}", json={"active": False}, headers=key()).status_code == 200
    post(client, "club-memberships", member, 409)
    point = {"houseId": "activity-ten-nb", "points": 7, "reason": "Teamwork", "learnerId": None, "eventId": None}
    post(client, "house-points", {**point, "points": 0}, 422)
    headers = key()
    response = client.post(API + "house-points", json=point, headers=headers)
    assert response.status_code == 201, response.text
    awarded = response.json()
    assert client.post(API + "house-points", json=point, headers=headers).json() == awarded
    assert awarded["reason"] == "Teamwork"
    with activities_db.begin() as conn:
        assert conn.scalar(text("SELECT reason FROM house_points WHERE id = :id"), {"id": awarded["id"]}) != "Teamwork"
    assert client.get(API + "house-points").json()["items"][0]["reason"] == "Teamwork"
    for points, reason in ((0, "sealed"), (501, "sealed"), (5, "plain")):
        with pytest.raises(IntegrityError), activities_db.begin() as conn:
            conn.execute(
                text("""
                    INSERT INTO house_points (id, tenant_id, house_id, points, reason, awarded_by_staff_profile_id, at)
                    SELECT 'bad-point', tenant_id, house_id, :points,
                        CASE WHEN :reason = 'sealed' THEN reason ELSE :reason END, awarded_by_staff_profile_id, at
                    FROM house_points WHERE id = :id
                """),
                {"points": points, "reason": reason, "id": awarded["id"]},
            )
    for statement in ("UPDATE house_points SET points = 0", "DELETE FROM house_points", "TRUNCATE house_points"):
        with pytest.raises(DBAPIError, match="append-only"), activities_db.begin() as conn:
            conn.execute(text(statement))
    post(client, "event-plan-drafts/activity-ten-nb/decide", {"decision": "accepted"}, 200)
    post(client, "event-plan-drafts/activity-ten-nb/decide", {"decision": "accepted"}, 409)
    for change in (
        "sections = '{}'::jsonb",
        "sections = '[]'::jsonb",
        "reasons = ARRAY[' ']",
        "reasons = ARRAY[repeat('a', 301)]",
        "decision = 'invalid'",
        "decision = 'pending'",
        "decided_at = NULL",
        "decided_at = created_at - interval '1 day'",
        "decided_by_staff_profile_id = NULL",
    ):
        with pytest.raises(IntegrityError), activities_db.begin() as conn:
            conn.execute(text(f"UPDATE event_plan_drafts SET {change} WHERE id = 'activity-ten-nb'"))  # noqa: S608


def test_club_leader_and_reader_scope(client: TestClient, kc: FakeKeycloak, activities_db: Engine) -> None:
    manager(client, kc)
    role = "role-nb-teacher"
    with activities_db.begin() as conn:
        ids = tenant_ids(conn, TENANT_A)
        teacher = conn.scalar(
            text("""
                SELECT p.id FROM role_profiles p JOIN users u ON u.person_id = p.person_id
                WHERE u.email = :email AND p.kind = 'staff' AND p.status = 'active'
            """),
            {"email": TEACHER["email"]},
        )
        assert teacher is not None
        existing = set(
            conn.scalars(
                text("""
                    DELETE FROM role_permissions WHERE tenant_id = 'ten-nb' AND role_id = 'role-nb-teacher'
                        AND permission_code LIKE 'm64.%' RETURNING permission_code
                """)
            )
        )
        conn.execute(text("UPDATE houses SET active = false WHERE id = 'activity-ten-nb'"))
    try:
        post(client, "campus-events", event_input(), 201)
        club = {
            "name": "Drama",
            "category": "Arts",
            "leaderStaffProfileIds": [teacher],
            "meetingPattern": None,
            "maxMembers": None,
            "active": True,
        }
        led = post(client, "clubs", club, 201)
        other_leader = next(profile for profile in (ids["staff1"], ids["staff2"]) if profile != teacher)
        other = post(client, "clubs", {**club, "name": "Music", "leaderStaffProfileIds": [other_leader]}, 201)
        member = {"clubId": led["id"], "learnerId": ids["learner"], "role": "member"}
        post(client, "club-memberships", {**member, "clubId": other["id"]}, 201)
        with activities_db.begin() as conn:
            conn.execute(text("UPDATE houses SET active = true WHERE id = 'activity-ten-nb'"))
        point = {
            "houseId": "activity-ten-nb",
            "points": 5,
            "reason": "Participation",
            "learnerId": ids["learner"],
            "eventId": None,
        }
        post(client, "house-points", point, 201)
        with activities_db.begin() as conn:
            conn.execute(text("UPDATE houses SET active = false WHERE id = 'activity-ten-nb'"))
        sign_in(client, kc, **TEACHER)
        client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
        assert client.get(API + "campus-events").status_code == 403
        with activities_db.begin() as conn:
            for permission in ("m64.events.read", "m64.registration.create"):
                grant_role_permission(conn, TENANT_A, role, permission)
        assert client.get(API + "campus-events").json()["total"] == 0
        assert client.get(API + "houses").json()["total"] == 0
        assert client.get(API + "event-plan-drafts").status_code == 403
        assert client.get(API + "club-memberships").json()["total"] == 0
        post(client, "club-memberships", {**member, "clubId": other["id"]}, 404)
        membership = post(client, "club-memberships", member, 201)
        post(client, f"club-memberships/{membership['id']}/leave", {}, 200)
        assert client.get(API + "house-points").json()["items"][0]["learnerId"] is None
        with activities_db.begin() as conn:
            grant_role_permission(conn, TENANT_A, role, "m64.housepoints.award")
        assert client.get(API + "house-points").json()["items"][0]["learnerId"] == ids["learner"]
    finally:
        with activities_db.begin() as conn:
            for permission in ("m64.events.read", "m64.registration.create", "m64.housepoints.award"):
                revoke_role_permission(conn, TENANT_A, role, permission)
            for permission in existing:
                grant_role_permission(conn, TENANT_A, role, permission)
