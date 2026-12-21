"""M68 read filters, row constraints and privileges."""

from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, inspect, text
from sqlalchemy.exc import DBAPIError, IntegrityError

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls, create_test_database, downgrade, drop_test_database, migrate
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
from tests.db.m67 import sign_in_learner
from tests.db.m68 import internship_input
from tests.db.m68 import internships_db as internships_db
from tests.fake_keycloak import FakeKeycloak


def test_reads(client: TestClient, kc: FakeKeycloak, internships_db: Engine) -> None:
    manager(client, kc)
    row = post(client, "internships", internship_input(internships_db), 201)
    with internships_db.begin() as conn:
        ids = tenant_ids(conn, TENANT_B)
        conn.execute(
            text("""
                INSERT INTO internships (id, tenant_id, learner_id, kind, host_name, role, supervisor_name,
                    supervisor_email, mentor_staff_profile_id, starts_on, ends_on, required_hours, status,
                    created_at, updated_at)
                VALUES ('m68-other', :tenant, :learner, 'internship', 'Example', 'Analyst', 'Example',
                    'other@example.test', :staff1, '2026-01-05', '2026-12-28', 40, 'planned', now(), now())
            """),
            {"tenant": TENANT_B, **ids},
        )
    assert client.get(API + "logbook-entries?internshipId=m68-other").status_code == 404
    for path, total in (
        ("internships?status=planned&kind=internship", 1),
        ("internships?status=active", 0),
        (f"logbook-entries?internshipId={row['id']}", 0),
        (f"employer-reviews?internshipId={row['id']}", 0),
        (f"logbook-summaries?internshipId={row['id']}", 0),
    ):
        response = client.get(API + path)
        assert response.status_code == 200, response.text
        assert response.json()["total"] == total
    for path in ("logbook-entries", "employer-reviews", "logbook-summaries"):
        assert client.get(API + path + "?internshipId=unknown").status_code == 404
    for path in ("internships?status=bad", "logbook-entries?status=bad", "logbook-summaries?decision=bad"):
        assert client.get(API + path).status_code == 400
    for assignment in ("ends_on = starts_on - 1", "currency = NULL", "status = 'terminated'", "credits = 0.3"):
        with pytest.raises(IntegrityError), internships_db.begin() as conn:
            conn.execute(text(f"UPDATE internships SET {assignment} WHERE id = :id"), {"id": row["id"]})  # noqa: S608
    with internships_db.begin() as conn:
        conn.execute(text("UPDATE entitlements SET enabled = false WHERE tenant_id = 'ten-nb' AND module_id = 'M68'"))
    assert client.get(API + "internships").status_code == 403


def test_grants(test_db: DbUrls, internships_db: Engine) -> None:
    engine = create_engine(test_db.app_url)
    try:
        for table in ("internships", "logbook_entries", "employer_reviews", "logbook_summaries"):
            with pytest.raises(DBAPIError), engine.begin() as conn:
                conn.execute(text(f"DELETE FROM {table}"))  # noqa: S608
        for statement in (
            "UPDATE employer_reviews SET stage = stage",
            "TRUNCATE employer_reviews",
            "INSERT INTO logbook_summaries SELECT * FROM logbook_summaries",
        ):
            with pytest.raises(DBAPIError), engine.begin() as conn:
                conn.execute(text(statement))
    finally:
        engine.dispose()


def test_read_scopes(client: TestClient, kc: FakeKeycloak, internships_db: Engine) -> None:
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
        assert mentor is not None
        role_ids = ("role-nb-teacher", "role-nb-guardian")
        held = conn.execute(
            text("""
                DELETE FROM role_permissions WHERE tenant_id = 'ten-nb'
                AND role_id IN ('role-nb-teacher', 'role-nb-guardian') AND permission_code LIKE 'm68.%'
                RETURNING role_id, permission_code
            """)
        ).all()
        for role in role_ids:
            grant_role_permission(conn, TENANT_A, role, "m68.internship.read")
    try:
        body = {**internship_input(internships_db), "learnerId": learner, "mentorStaffProfileId": mentor}
        row = post(client, "internships", body, 201)
        path = API + f"internships/{row['id']}"
        assert client.patch(path, json={"status": "active"}, headers=key()).status_code == 200
        review = {
            "stage": "final",
            "ratings": [{"criterion": "Skills", "score": 4}],
            "comments": None,
            "recommendHire": None,
        }
        final = post(client, f"internships/{row['id']}/employer-reviews", review, 201)
        with internships_db.begin() as conn:
            conn.execute(
                text("""
                    INSERT INTO logbook_entries (id, tenant_id, internship_id, week_starting, tasks, learning,
                        hours, status, client_id, created_at, updated_at)
                    VALUES ('m68-draft', 'ten-nb', :internship, '2026-01-05', 'v1:unreadable', 'v1:unreadable',
                        1, 'draft', gen_random_uuid(), now(), now()),
                        ('m68-submitted', 'ten-nb', :internship, '2026-01-12', 'v1:unreadable', 'v1:unreadable',
                        1, 'submitted', gen_random_uuid(), now(), now())
                """),
                {"internship": row["id"]},
            )
            conn.execute(
                text("""
                    INSERT INTO logbook_summaries (id, tenant_id, internship_id, from_week, to_week,
                        summary, reasons, decision, created_at)
                    VALUES ('m68-summary', 'ten-nb', :internship, '2026-01-05', '2026-01-12',
                        'v1:unreadable', 'v1:unreadable', 'pending', now())
                """),
                {"internship": row["id"]},
            )
        for change in (
            "week_starting = '2026-01-06'",
            "hours = 0.3",
            "status = 'returned'",
            "status = 'approved'",
        ):
            with pytest.raises(IntegrityError), internships_db.begin() as conn:
                conn.execute(text(f"UPDATE logbook_entries SET {change} WHERE id = 'm68-draft'"))  # noqa: S608
        sign_in_learner(client, kc, internships_db)
        assert client.get(API + "internships").json()["total"] == 1
        assert client.get(API + "logbook-entries").json()["total"] == 2
        assert client.get(API + "logbook-summaries").json()["total"] == 0
        assert client.get(API + "employer-reviews").json()["total"] == 1
        post(client, f"internships/{row['id']}/employer-reviews", {**review, "stage": "mid"}, 403)
        sign_in(client, kc, **TEACHER)
        client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
        assert client.get(API + "internships").json()["total"] == 1
        assert client.get(API + "logbook-entries").json()["total"] == 1
        assert client.get(API + "logbook-summaries").json()["total"] == 1
        mid = post(client, f"internships/{row['id']}/employer-reviews", {**review, "stage": "mid"}, 201)
        assert [item["stage"] for item in client.get(API + "employer-reviews").json()["items"]] == ["mid", "final"]
        with internships_db.begin() as conn:
            for item, action in ((final, "m68.internship.manage"), (mid, "m68.internship.read")):
                assert (
                    conn.scalar(
                        text("SELECT count(*) FROM audit_events WHERE target_id = :id AND action = :action"),
                        {"id": item["id"], "action": action},
                    )
                    == 1
                )
        sign_in(client, kc, **GUARDIAN)
        assert client.get(API + "internships").json()["total"] == 0
        assert client.get(API + f"logbook-entries?internshipId={row['id']}").status_code == 404
        with internships_db.begin() as conn:
            revoke_role_permission(conn, TENANT_A, "role-nb-guardian", "m68.internship.read")
        sign_in(client, kc, **GUARDIAN)
        assert client.get(API + "internships").status_code == 403
    finally:
        with internships_db.begin() as conn:
            for role in role_ids:
                revoke_role_permission(conn, TENANT_A, role, "m68.internship.read")
            for role, permission in held:
                grant_role_permission(conn, TENANT_A, role, permission)


def test_migration_round_trip(postgres: None) -> None:
    name = f"nexus_test_{uuid4().hex[:8]}"
    url, password = create_test_database(name)
    tables = {"internships", "logbook_entries", "employer_reviews", "logbook_summaries"}
    try:
        migrate(url, password)
        engine = create_engine(url)
        try:
            assert tables <= set(inspect(engine).get_table_names())
            downgrade(url, password, "0112_placement")
            assert not tables & set(inspect(engine).get_table_names())
            migrate(url, password)
            assert tables <= set(inspect(engine).get_table_names())
        finally:
            engine.dispose()
    finally:
        drop_test_database(name)
