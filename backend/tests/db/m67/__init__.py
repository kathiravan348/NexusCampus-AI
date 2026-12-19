"""M67 placement test data."""

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Connection, Engine, text

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from tests.db.auth_fixtures import sign_in
from tests.db.m60 import TENANT_A, tenant_ids
from tests.db.m64 import activities_db as activities_db
from tests.fake_keycloak import FakeKeycloak

TABLES = (
    "job_matches",
    "resume_reviews",
    "guidance_sessions",
    "placement_offers",
    "placement_applications",
    "placement_files",
    "placement_drives",
    "recruiters",
)


@pytest.fixture
def placement_db(activities_db: Engine) -> Iterator[Engine]:
    with activities_db.begin() as conn:
        subjects = conn.execute(text("SELECT id, idp_subject FROM users WHERE tenant_id = 'ten-nb'")).all()
        enabled = conn.scalar(text("SELECT enabled FROM entitlements WHERE tenant_id = 'ten-nb' AND module_id = 'M67'"))
        conn.execute(
            text("""
            INSERT INTO entitlements
            SELECT (jsonb_populate_record(NULL::entitlements,
                to_jsonb(e) || jsonb_build_object('module_id', 'M67', 'enabled', true))).*
            FROM entitlements e WHERE tenant_id = 'ten-nb' AND module_id = 'M64'
            ON CONFLICT (tenant_id, module_id) DO UPDATE SET enabled = true
        """)
        )
    try:
        yield activities_db
    finally:
        with activities_db.begin() as conn:
            conn.execute(text("DELETE FROM placement_offers"))
            conn.execute(text("DELETE FROM placement_files WHERE kind = 'offer_letter'"))
            for table in TABLES:
                conn.execute(text(f"DELETE FROM {table}"))  # noqa: S608
            conn.execute(text("DELETE FROM learners WHERE id = 'm60-lrn-m67-other'"))
            conn.execute(text("DELETE FROM role_profiles WHERE id = 'm67-other-profile'"))
            for user_id, subject in subjects:
                conn.execute(
                    text("UPDATE users SET idp_subject = :subject WHERE id = :id"),
                    {"subject": subject, "id": user_id},
                )
            if enabled is None:
                conn.execute(text("DELETE FROM entitlements WHERE tenant_id = 'ten-nb' AND module_id = 'M67'"))
            else:
                conn.execute(
                    text("UPDATE entitlements SET enabled = :enabled WHERE tenant_id = 'ten-nb' AND module_id = 'M67'"),
                    {"enabled": enabled},
                )


def recruiter_input() -> dict[str, object]:
    return {
        "name": "Acme",
        "sector": "Technology",
        "website": None,
        "contactName": "Sam Example",
        "contactEmail": "sam@example.test",
    }


def drive_input(recruiter_id: object) -> dict[str, object]:
    return {
        "recruiterId": recruiter_id,
        "title": "Graduate drive",
        "roles": ["Analyst"],
        "mode": "virtual",
        "opensAt": "2026-01-01T00:00:00Z",
        "closesAt": "2099-12-31T23:59:59Z",
        "eligibility": {"programmeIds": [], "minGradePointBps": None, "graduationYears": [], "maxActiveBacklogs": None},
        "rounds": ["Interview"],
        "ctcMin": None,
        "ctcMax": None,
        "currency": None,
    }


def seed_application(conn: Connection, drive_id: object, status: str) -> dict[str, str]:
    ids = tenant_ids(conn, TENANT_A)
    conn.execute(
        text("""
            INSERT INTO placement_files (id, tenant_id, kind, learner_id, content_type, size_bytes, sha256,
                object_key, uploaded_by_learner_id, uploaded_by_user_id, expires_at, completed_at, created_at)
            VALUES ('m67-resume', :tenant, 'resume', :learner, 'application/pdf', 1, repeat('a',64),
                'private', :learner, 'uploader', now(), now(), now())
        """),
        {"tenant": TENANT_A, **ids},
    )
    conn.execute(
        text("""
            INSERT INTO placement_applications (id, tenant_id, drive_id, learner_id, resume_file_id,
                current_round, status, created_at, updated_at)
            VALUES ('m67-application', :tenant, :drive, :learner, 'm67-resume', 0, :status, now(), now())
        """),
        {"tenant": TENANT_A, "drive": drive_id, "status": status, **ids},
    )
    return ids


def sign_in_learner(client: TestClient, kc: FakeKeycloak, db: Engine) -> str:
    with db.begin() as conn:
        actor = conn.execute(
            text("""
                SELECT u.id, u.email, u.idp_subject, p.id AS profile, l.id AS learner
                FROM users u JOIN role_profiles p ON p.person_id = u.person_id AND p.tenant_id = u.tenant_id
                LEFT JOIN learners l ON l.role_profile_id = p.id AND l.tenant_id = p.tenant_id
                WHERE u.tenant_id = 'ten-nb' AND p.kind = 'learner' AND p.status = 'active'
                ORDER BY p.id LIMIT 1
            """)
        ).one()
        learner_id = actor.learner or "m60-lrn-m67-own"
        if actor.learner is None:
            conn.execute(
                text("""
                    INSERT INTO learners (id, tenant_id, institution_id, person_id, role_profile_id,
                        learner_number, admission_date, status, retention_state)
                    SELECT :id, tenant_id, institution_id, person_id, id, :id, '2026-01-01', 'enrolled', 'active'
                    FROM role_profiles WHERE id = :profile
                """),
                {"id": learner_id, "profile": actor.profile},
            )
    sign_in(
        client,
        kc,
        organization=[TENANT_A],
        email=actor.email,
        sub=actor.idp_subject or f"kc-m67-{actor.id}",
    )
    client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
    return str(learner_id)
