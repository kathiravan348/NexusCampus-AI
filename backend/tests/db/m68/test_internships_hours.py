"""Logbook hour totals: sums by status and the scope of an internship."""

from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from tests.db.auth_fixtures import sign_in
from tests.db.m52 import manager, post
from tests.db.m60 import API, GUARDIAN, TEACHER, TENANT_A, TENANT_B, grant_role_permission, tenant_ids
from tests.db.m64 import activities_db as activities_db
from tests.db.m67 import sign_in_learner
from tests.db.m68 import internship_input
from tests.db.m68 import internships_db as internships_db
from tests.fake_keycloak import FakeKeycloak


def test_hours(client: TestClient, kc: FakeKeycloak, internships_db: Engine) -> None:
    learner = sign_in_learner(client, kc, internships_db)
    manager(client, kc)
    with internships_db.begin() as conn:
        mentor = conn.scalar(
            text("""
                SELECT p.id FROM role_profiles p JOIN users u ON u.person_id = p.person_id AND u.tenant_id = p.tenant_id
                WHERE p.tenant_id = 'ten-nb' AND p.kind = 'staff' AND u.email = :email AND p.status = 'active'
            """),
            {"email": TEACHER["email"]},
        )
        other_learner = conn.scalar(
            text("SELECT id FROM learners WHERE tenant_id = 'ten-nb' AND id <> :id ORDER BY id LIMIT 1"),
            {"id": learner},
        )
        other_mentor = conn.scalar(
            text("""
                SELECT id FROM role_profiles WHERE tenant_id = 'ten-nb' AND kind = 'staff' AND status = 'active'
                    AND id <> :id AND effective_from <= current_date
                    AND (effective_to IS NULL OR effective_to >= current_date) ORDER BY id LIMIT 1
            """),
            {"id": mentor},
        )
        others = tenant_ids(conn, TENANT_B)
        assert mentor is not None and other_mentor is not None
    body = internship_input(internships_db)
    mine = post(client, "internships", {**body, "learnerId": learner, "mentorStaffProfileId": mentor}, 201)
    empty = post(client, "internships", {**body, "learnerId": learner, "mentorStaffProfileId": other_mentor}, 201)
    with internships_db.begin() as conn:
        for week, (hours, status) in enumerate(
            ((30.5, "approved"), (8.25, "approved"), (7.5, "submitted"), (40, "draft"), (20, "returned"))
        ):
            conn.execute(
                text("""
                    INSERT INTO logbook_entries (id, tenant_id, internship_id, week_starting, tasks, learning, hours,
                        status, supervisor_comment, approved_at, client_id, created_at, updated_at)
                    VALUES (:id, 'ten-nb', :internship, date '2026-01-05' + 7 * CAST(:week AS integer),
                        'v1:unreadable', 'v1:unreadable', :hours, :status, :comment,
                        CASE WHEN :approved THEN now() END, gen_random_uuid(), now(), now())
                """),
                {
                    "id": f"m68-hours-{week}",
                    "internship": mine["id"],
                    "week": week,
                    "hours": hours,
                    "status": status,
                    "comment": "v1:unreadable" if status == "returned" else None,
                    "approved": status == "approved",
                },
            )
        conn.execute(
            text("""
                INSERT INTO internships (id, tenant_id, learner_id, kind, host_name, role, supervisor_name,
                    supervisor_email, mentor_staff_profile_id, starts_on, ends_on, required_hours, status,
                    created_at, updated_at)
                VALUES ('m68-other', :tenant, :learner, 'internship', 'Example', 'Analyst', 'Example',
                    'other@example.test', :staff1, '2026-01-05', '2026-12-28', 40, 'planned', now(), now())
            """),
            {"tenant": TENANT_B, **others},
        )
        held = conn.execute(
            text("""
                DELETE FROM role_permissions WHERE tenant_id = 'ten-nb' AND permission_code LIKE 'm68.%'
                AND role_id IN ('role-nb-teacher', 'role-nb-guardian') RETURNING role_id, permission_code
            """)
        ).all()
        grant_role_permission(conn, TENANT_A, "role-nb-teacher", "m68.internship.read")
    totals = {"internshipId": mine["id"], "requiredHours": 200, "approvedHours": 38.75, "submittedHours": 7.5}
    path = API + f"internships/{mine['id']}/hours"
    try:
        response = client.get(path)
        assert (response.status_code, response.json()) == (200, totals)
        none = client.get(API + f"internships/{empty['id']}/hours").json()
        assert (none["approvedHours"], none["submittedHours"]) == (0, 0)
        for unknown in ("m68-other", "unknown"):
            assert client.get(API + f"internships/{unknown}/hours").status_code == 404
        sign_in(client, kc, **TEACHER)
        assert client.get(path).json() == totals
        assert client.get(API + f"internships/{empty['id']}/hours").status_code == 404
        sign_in_learner(client, kc, internships_db)
        assert client.get(path).json() == totals
        if other_learner is not None:
            with internships_db.begin() as conn:
                conn.execute(
                    text("UPDATE internships SET learner_id = :learner WHERE id = :id"),
                    {"learner": other_learner, "id": empty["id"]},
                )
            assert client.get(API + f"internships/{empty['id']}/hours").status_code == 404
        sign_in(client, kc, **GUARDIAN)
        assert client.get(path).status_code == 403
    finally:
        with internships_db.begin() as conn:
            conn.execute(
                text("""
                    DELETE FROM role_permissions WHERE tenant_id = 'ten-nb' AND role_id = 'role-nb-teacher'
                    AND permission_code LIKE 'm68.%'
                """)
            )
            for role, permission in held:
                grant_role_permission(conn, TENANT_A, role, permission)
