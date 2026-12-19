"""M67 read and database checks."""

from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, inspect, text
from sqlalchemy.exc import DBAPIError, IntegrityError

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls, create_test_database, downgrade, drop_test_database, migrate
from tests.db.m52 import key, manager, post
from tests.db.m60 import API, GUARDIAN, TEACHER, TENANT_A, TENANT_B, grant_role_permission, revoke_role_permission
from tests.db.m64 import activities_db as activities_db
from tests.db.m67 import TABLES, drive_input, recruiter_input, seed_application
from tests.db.m67 import placement_db as placement_db
from tests.fake_keycloak import FakeKeycloak


def test_reads(client: TestClient, kc: FakeKeycloak, placement_db: Engine) -> None:
    manager(client, kc)
    with placement_db.begin() as conn:
        conn.execute(
            text("""
                INSERT INTO recruiters (id, tenant_id, name, sector, contact_name, contact_email, status, created_at)
                VALUES ('m67-other', :tenant, 'Other', 'Technology', 'Example', 'other@example.test', 'active', now())
            """),
            {"tenant": TENANT_B},
        )
    recruiter = post(client, "recruiters", recruiter_input(), 201)
    drive = post(client, "placement-drives", drive_input(recruiter["id"]), 201)
    for path, total in (
        ("recruiters?status=active", 1),
        (f"placement-drives?recruiterId={recruiter['id']}", 1),
        (f"placement-applications?driveId={drive['id']}", 0),
        ("placement-offers", 0),
        ("guidance-sessions", 0),
        ("resume-reviews", 0),
        ("job-matches", 0),
    ):
        response = client.get(API + path)
        assert response.status_code == 200, response.text
        assert response.json()["total"] == total
    for path in (
        "placement-drives?recruiterId=unknown",
        "placement-offers?applicationId=unknown",
        "guidance-sessions?learnerId=unknown",
        "job-matches?driveId=unknown",
    ):
        assert client.get(API + path).status_code == 404
    assert client.get(API + "recruiters?status=bad").status_code == 422
    assert client.get(API + "placement-drives?recruiterId=m67-other").status_code == 404
    post(client, "recruiters", {**recruiter_input(), "name": "alpha"}, 201)
    post(client, "recruiters", {**recruiter_input(), "name": "Beta"}, 201)
    response = client.get(API + "recruiters")
    assert response.status_code == 200, response.text
    assert [row["name"] for row in response.json()["items"]] == ["Acme", "alpha", "Beta"]
    with pytest.raises(IntegrityError), placement_db.begin() as conn:
        conn.execute(text("UPDATE placement_drives SET closes_at = opens_at WHERE id = :id"), {"id": drive["id"]})
    with pytest.raises(IntegrityError), placement_db.begin() as conn:
        conn.execute(text("UPDATE placement_drives SET currency = 'INR' WHERE id = :id"), {"id": drive["id"]})
    with placement_db.begin() as conn:
        conn.execute(text("UPDATE entitlements SET enabled = false WHERE tenant_id = 'ten-nb' AND module_id = 'M67'"))
    response = client.get(API + "recruiters")
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "module_disabled"


def test_guardian_and_counsellor_scope(client: TestClient, kc: FakeKeycloak, placement_db: Engine) -> None:
    manager(client, kc)
    recruiter = post(client, "recruiters", recruiter_input(), 201)
    drive = post(client, "placement-drives", drive_input(recruiter["id"]), 201)
    with placement_db.begin() as conn:
        ids = seed_application(conn, drive["id"], "applied")
        guardian = conn.scalar(text("SELECT person_id FROM users WHERE email = :email"), {"email": GUARDIAN["email"]})
        conn.execute(
            text("""
                INSERT INTO guardian_relationships
                    (id, tenant_id, guardian_person_id, learner_person_id, kind, parental_responsibility,
                     lives_with_learner, contact_priority, pickup_right, effective_from)
                SELECT 'm64-test-relationship', tenant_id, :guardian, person_id, 'parent', true,
                    true, 1, 'not_allowed', '2000-01-01' FROM role_profiles WHERE id = :profile
            """),
            {"guardian": guardian, "profile": ids["learner_rp"]},
        )
        roles = ("role-nb-teacher", "role-nb-guardian")
        held = list(
            conn.execute(
                text("""
                    DELETE FROM role_permissions WHERE tenant_id = 'ten-nb' AND role_id IN
                        ('role-nb-teacher', 'role-nb-guardian') AND permission_code LIKE 'm67.%'
                    RETURNING role_id, permission_code
                """)
            )
        )
    try:
        body = {
            "learnerId": ids["learner"],
            "at": "2026-12-19T00:00:00Z",
            "topic": "Career planning",
            "notes": "Private notes",
            "nextStep": None,
        }
        first = post(client, "guidance-sessions", body, 201)
        sign_in(client, kc, **TEACHER)
        client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
        assert client.get(API + "guidance-sessions").status_code == 403
        with placement_db.begin() as conn:
            grant_role_permission(conn, TENANT_A, "role-nb-teacher", "m67.placement.manage")
            grant_role_permission(conn, TENANT_A, "role-nb-teacher", "m67.placement.read")
            grant_role_permission(conn, TENANT_A, "role-nb-guardian", "m67.placement.read")
        sign_in(client, kc, **TEACHER)
        client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
        second = post(client, "guidance-sessions", body, 201)
        response = client.patch(API + f"guidance-sessions/{first['id']}", json={"notes": None}, headers=key())
        assert response.status_code == 404
        with placement_db.begin() as conn:
            revoke_role_permission(conn, TENANT_A, "role-nb-teacher", "m67.placement.manage")
        sign_in(client, kc, **TEACHER)
        rows = client.get(API + "guidance-sessions").json()["items"]
        assert [row["id"] for row in rows] == [second["id"]]
        assert rows[0]["notes"] == "Private notes"
        sign_in(client, kc, **GUARDIAN)
        assert client.get(API + "placement-applications").json()["total"] == 0
        assert client.get(API + "guidance-sessions").json()["total"] == 0
        assert client.get(API + "placement-drives").json()["total"] == 0
    finally:
        with placement_db.begin() as conn:
            for role in roles:
                for permission in ("m67.placement.manage", "m67.placement.read"):
                    revoke_role_permission(conn, TENANT_A, role, permission)
            for role, permission in held:
                grant_role_permission(conn, TENANT_A, role, permission)


def test_grants(test_db: DbUrls, placement_db: Engine) -> None:
    engine = create_engine(test_db.app_url)
    try:
        for table in TABLES:
            with pytest.raises(DBAPIError), engine.begin() as conn:
                conn.execute(text("SELECT set_config('app.tenant_id', 'ten-nb', true)"))
                conn.execute(text(f"DELETE FROM {table}"))  # noqa: S608
        with pytest.raises(DBAPIError), engine.begin() as conn:
            conn.execute(text("UPDATE resume_reviews SET reasons = reasons"))
        with pytest.raises(DBAPIError), engine.begin() as conn:
            conn.execute(text("INSERT INTO job_matches SELECT * FROM job_matches"))
    finally:
        engine.dispose()


def test_contract_constraints(client: TestClient, kc: FakeKeycloak, placement_db: Engine) -> None:
    manager(client, kc)
    recruiter = post(client, "recruiters", recruiter_input(), 201)
    drive = post(client, "placement-drives", drive_input(recruiter["id"]), 201)
    with placement_db.begin() as conn:
        ids = seed_application(conn, drive["id"], "selected")
        conn.execute(
            text("""
                INSERT INTO resume_reviews (id, tenant_id, learner_id, application_id, suggestions, reasons, created_at)
                VALUES ('m67-review', :tenant, :learner, 'm67-application',
                    '[{"section":"Experience","suggestion":"Describe achievements"}]'::jsonb, ARRAY['Examples'], now())
            """),
            {"tenant": TENANT_A, **ids},
        )
        conn.execute(
            text("""
                INSERT INTO job_matches (id, tenant_id, learner_id, drive_id, band, reasons, decision, created_at)
                VALUES ('m67-match', :tenant, :learner, :drive, 'strong', ARRAY['Skills'], 'pending', now())
            """),
            {"tenant": TENANT_A, "drive": drive["id"], **ids},
        )
    guidance = post(
        client,
        "guidance-sessions",
        {
            "learnerId": ids["learner"],
            "at": "2026-12-19T00:00:00Z",
            "topic": "Planning",
            "notes": None,
            "nextStep": None,
        },
        201,
    )
    offer = post(
        client,
        "placement-offers",
        {
            "applicationId": "m67-application",
            "role": "Analyst",
            "ctcAnnual": 1000,
            "currency": "INR",
            "joiningOn": None,
            "offerLetterFileId": None,
        },
        201,
    )
    cases = (
        (
            "recruiters",
            recruiter["id"],
            (
                "name = ' '",
                "sector = repeat('a',61)",
                "contact_name = ''",
                "contact_email = repeat('a',255) || '@example.test'",
                "contact_email = 'invalid'",
                "website = 'http://example.test'",
                "status = 'unknown'",
            ),
        ),
        (
            "placement_drives",
            drive["id"],
            (
                "title = ' '",
                "roles = ARRAY[]::text[]",
                "roles = ARRAY[repeat('a',81)]",
                "mode = 'unknown'",
                "closes_at = opens_at",
                "eligible_programme_ids = ARRAY['p','p']",
                "eligible_programme_ids = ARRAY[repeat('a',129)]",
                "min_grade_point_bps = 10001",
                "graduation_years = ARRAY[2026,2026]",
                "graduation_years = ARRAY[2101]",
                "max_active_backlogs = 21",
                "rounds = ARRAY[]::text[]",
                "rounds = ARRAY['a','a']",
                "ctc_min = -1, currency = 'INR'",
                "ctc_max = -1, currency = 'INR'",
                "ctc_min = 2, ctc_max = 1, currency = 'INR'",
                "ctc_min = 1",
                "currency = 'INR'",
                "ctc_min = 1, currency = 'inr'",
                "status = 'unknown'",
                "updated_at = created_at - interval '1 day'",
            ),
        ),
        (
            "placement_files",
            "m67-resume",
            (
                "kind = 'unknown'",
                "kind = 'offer_letter'",
                "content_type = 'image/png'",
                "size_bytes = 0",
                "sha256 = 'invalid'",
                "uploaded_by_learner_id = NULL",
                "uploaded_by_staff_profile_id = :staff",
            ),
        ),
        (
            "placement_applications",
            "m67-application",
            (
                "current_round = 9",
                "status = 'unknown'",
                "status = 'not_selected'",
                "updated_at = created_at - interval '1 day'",
            ),
        ),
        (
            "placement_offers",
            offer["id"],
            (
                "role = ''",
                "ctc_annual = -1",
                "currency = 'inr'",
                "status = 'unknown'",
                "status = 'accepted'",
                "responded_at = now()",
                "status = 'declined', responded_at = created_at - interval '1 day'",
            ),
        ),
        ("guidance_sessions", guidance["id"], ("topic = ''", "notes = 'plain'", "next_step = 'plain'")),
        (
            "resume_reviews",
            "m67-review",
            (
                "suggestions = '{}'::jsonb",
                "suggestions = '[]'::jsonb",
                "reasons = ARRAY[]::text[]",
                "reasons = ARRAY[' ']",
            ),
        ),
        (
            "job_matches",
            "m67-match",
            (
                "band = 'unknown'",
                "reasons = ARRAY[]::text[]",
                "reasons = ARRAY[' ']",
                "decision = 'unknown'",
                "decision = 'shown'",
                "decision = 'shown', decided_by_staff_profile_id = :staff",
                "decision = 'shown', decided_by_staff_profile_id = :staff, decided_at = created_at - interval '1 day'",
            ),
        ),
    )
    for table, row_id, changes in cases:
        for change in changes:
            with pytest.raises(IntegrityError), placement_db.begin() as conn:
                conn.execute(
                    text(f"UPDATE {table} SET {change} WHERE id = :id"),  # noqa: S608
                    {"id": row_id, "staff": ids["staff1"]},
                )
    with pytest.raises(IntegrityError), placement_db.begin() as conn:
        conn.execute(
            text("""
                INSERT INTO placement_files (id, tenant_id, kind, learner_id, content_type, size_bytes, sha256,
                    object_key, uploaded_by_learner_id, uploaded_by_user_id, expires_at, completed_at, created_at)
                SELECT 'bad/id', tenant_id, kind, learner_id, content_type, size_bytes, sha256,
                    object_key, uploaded_by_learner_id, uploaded_by_user_id, expires_at, completed_at, created_at
                FROM placement_files WHERE id = 'm67-resume'
            """)
        )


def test_migration_round_trip(postgres: None) -> None:
    name = f"nexus_test_{uuid4().hex[:8]}"
    url, password = create_test_database(name)
    try:
        migrate(url, password)
        engine = create_engine(url)
        try:
            assert set(TABLES) <= set(inspect(engine).get_table_names())
            downgrade(url, password, "0111_trips")
            assert not set(TABLES) & set(inspect(engine).get_table_names())
            migrate(url, password)
            assert set(TABLES) <= set(inspect(engine).get_table_names())
        finally:
            engine.dispose()
    finally:
        drop_test_database(name)
