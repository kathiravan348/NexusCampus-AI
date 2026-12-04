"""M44 database integration tests."""

from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Protocol
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import Connection, Engine, create_engine, select, text

from nexus.core.models import Base
from tests.fake_keycloak import FakeKeycloak

NOW = datetime(2026, 10, 23, 23, 30, tzinfo=UTC)
BASE = "/api/v1/surveys"
FIXTURE_PREFIX = "m44-test-"


class DbUrls(Protocol):
    owner_url: str
    app_url: str


def fixture_id(label: str) -> str:
    return f"{FIXTURE_PREFIX}{label}-{uuid4()}"


def response_url(survey: str) -> str:
    return f"{BASE}/{survey}/responses"


def _remove_fixtures(db: Connection) -> None:
    tables = Base.metadata.tables
    summaries = tables["theme_summaries"]
    themes = tables["survey_themes"]
    summary_ids = select(summaries.c.id).where(summaries.c.survey_id.startswith(FIXTURE_PREFIX))
    db.execute(themes.delete().where(themes.c.summary_id.in_(summary_ids)))
    for name in (
        "theme_summaries",
        "survey_answers",
        "survey_responses",
        "survey_answered_markers",
        "survey_result_viewers",
        "survey_class_groups",
        "survey_course_spaces",
        "survey_questions",
    ):
        table = tables[name]
        db.execute(table.delete().where(table.c.survey_id.startswith(FIXTURE_PREFIX)))
    for name in ("surveys", "course_spaces", "enrolments", "learners", "class_groups", "programs", "role_assignments"):
        table = tables[name]
        db.execute(table.delete().where(table.c.id.startswith(FIXTURE_PREFIX)))
    permissions = tables["role_permissions"]
    db.execute(permissions.delete().where(permissions.c.role_id.startswith(FIXTURE_PREFIX)))
    roles = tables["roles"]
    db.execute(roles.delete().where(roles.c.id.startswith(FIXTURE_PREFIX)))
    db.execute(
        text("UPDATE users SET idp_subject = NULL WHERE idp_subject = :prefix || id"), {"prefix": FIXTURE_PREFIX}
    )


@contextmanager
def database(test_db: DbUrls) -> Iterator[Engine]:
    engine = create_engine(test_db.owner_url, hide_parameters=True)
    with engine.begin() as db:
        region = db.execute(text("SELECT region FROM tenants WHERE id = 'ten-rv'")).scalar_one()
        db.execute(text("UPDATE tenants SET region = 'in' WHERE id = 'ten-rv'"))
    try:
        yield engine
    finally:
        with engine.begin() as db:
            _remove_fixtures(db)
            db.execute(text("UPDATE tenants SET region = :region WHERE id = 'ten-rv'"), {"region": region})
        engine.dispose()


@dataclass(frozen=True)
class Viewer:
    tenant: str
    institution: str
    user: str
    person: str
    profile: str
    email: str
    subject: str | None


def viewer(db: Connection, kind: str, *, institution: str = "ins-rv", offset: int = 0) -> Viewer:
    row = db.execute(
        text("""
            SELECT p.tenant_id, p.institution_id, u.id, u.person_id, p.id, u.email, u.idp_subject
            FROM role_profiles p JOIN users u ON u.tenant_id = p.tenant_id AND u.person_id = p.person_id
            WHERE p.kind = :kind AND p.institution_id = :institution AND p.status = 'active' AND u.status = 'active'
            ORDER BY u.id LIMIT 1 OFFSET :offset
        """),
        {"kind": kind, "institution": institution, "offset": offset},
    ).one()
    selected = Viewer(*row)
    if selected.subject is None:
        db.execute(
            text("UPDATE users SET idp_subject = :subject WHERE tenant_id = :tenant AND id = :user"),
            {"tenant": selected.tenant, "user": selected.user, "subject": f"{FIXTURE_PREFIX}{selected.user}"},
        )
    return selected


def sign_in(client: TestClient, kc: FakeKeycloak, who: Viewer) -> dict[str, str]:
    client.cookies.clear()
    login = client.get("/api/v1/auth/login", follow_redirects=False)
    query = parse_qs(urlsplit(login.headers["location"]).query)
    kc.claims.update(
        {
            "email": who.email,
            "sub": who.subject or f"{FIXTURE_PREFIX}{who.user}",
            "nonce": query["nonce"][0],
            "organization": {who.tenant: {}},
        }
    )
    callback = client.get(
        "/api/v1/auth/callback", params={"code": "demo", "state": query["state"][0]}, follow_redirects=False
    )
    assert callback.status_code == 302, callback.json()
    return {"X-CSRF-Token": client.cookies["nexus_csrf"]}


def add_survey(
    db: Connection,
    staff: Viewer,
    name: str,
    *,
    audience: str = "learners",
    anonymity: str = "anonymous",
    status: str = "open",
    faculty: bool = False,
    opens_at: str = "2026-10-01T00:00:00Z",
    closes_at: str = "2026-12-31T00:00:00Z",
) -> str:
    survey = fixture_id(name)
    args = {
        "id": survey,
        "tenant": staff.tenant,
        "institution": staff.institution,
        "staff": staff.profile,
        "subject": staff.profile if faculty else None,
        "kind": "faculty_feedback" if faculty else "general",
        "audience": audience,
        "anonymity": anonymity,
        "status": status,
        "opens": opens_at,
        "closes": closes_at,
    }
    db.execute(
        text("""
        INSERT INTO surveys (id, tenant_id, institution_id, title, kind, audience, subject_staff_profile_id,
            anonymity, min_responses_to_show, opens_at, closes_at, status, created_by_staff_profile_id, created_at,
            updated_at)
        VALUES (:id, :tenant, :institution, 'Teaching feedback', :kind, :audience, :subject, :anonymity, 5,
            :opens, :closes, :status, :staff, :opens, :opens)
    """),
        args,
    )
    db.execute(
        text("""
        INSERT INTO survey_questions (id, tenant_id, survey_id, position, type, prompt, required, scale_max, max_length)
        VALUES (:id || '-rating', :tenant, :id, 1, 'rating', 'How was the class?', true, 5, NULL),
               (:id || '-text', :tenant, :id, 2, 'text', 'What could improve?', false, NULL, 100)
    """),
        args,
    )
    return survey


def add_choice_questions(db: Connection, staff: Viewer, survey: str) -> None:
    db.execute(
        text("""
        INSERT INTO survey_questions (id, tenant_id, survey_id, position, type, prompt, required, options)
        VALUES (:survey || '-single', :tenant, :survey, 3, 'single_choice', 'Pick one', false, ARRAY['A', 'B']),
               (:survey || '-multiple', :tenant, :survey, 4, 'multiple_choice', 'Pick any', false, ARRAY['A', 'B'])
    """),
        {"survey": survey, "tenant": staff.tenant},
    )


def add_enrolment(db: Connection, staff: Viewer, learner: Viewer) -> str:
    suffix = uuid4().hex[:10]
    group = fixture_id("group")
    args = {
        "tenant": staff.tenant,
        "institution": staff.institution,
        "group": group,
        "program": fixture_id("program"),
        "learner": fixture_id("learner"),
        "enrolment": fixture_id("enrolment"),
        "person": learner.person,
        "profile": learner.profile,
        "year": db.scalar(
            text("SELECT id FROM academic_calendars WHERE institution_id = :id ORDER BY id LIMIT 1"),
            {"id": staff.institution},
        ),
        "code": f"s{suffix}",
    }
    db.execute(
        text("""
        INSERT INTO programs (id, tenant_id, institution_id, code, name, kind, duration_years, active,
            created_at, updated_at)
        VALUES (:program, :tenant, :institution, :code, 'Survey program', 'school_stage', 1, true, now(), now())
    """),
        args,
    )
    db.execute(
        text("""
        INSERT INTO class_groups (id, tenant_id, institution_id, academic_year_id, program_id, kind, code, name,
            created_at, updated_at)
        VALUES (:group, :tenant, :institution, :year, :program, 'section', :code, 'Survey group', now(), now())
    """),
        args,
    )
    db.execute(
        text("""
        INSERT INTO learners (id, tenant_id, institution_id, person_id, role_profile_id, learner_number, admission_date,
            status, retention_state, custom_fields, created_at, updated_at)
        VALUES (:learner, :tenant, :institution, :person, :profile, :code, '2026-10-01', 'enrolled', 'active', '{}',
            now(), now())
    """),
        args,
    )
    db.execute(
        text("""
        INSERT INTO enrolments (id, tenant_id, learner_id, academic_year_id, program_id, class_group_id,
            status, effective_from, effective_to, created_at, updated_at)
        VALUES (:enrolment, :tenant, :learner, :year, :program, :group, 'active', '2026-10-24', '2026-10-24',
            now(), now())
    """),
        args,
    )
    return group


@contextmanager
def guardian_link(engine: Engine, guardian: Viewer, learner: Viewer) -> Iterator[None]:
    args = {"tenant": guardian.tenant, "guardian": guardian.person, "learner": learner.person}
    with engine.begin() as db:
        added = db.scalar(
            text("""
            INSERT INTO guardian_links (tenant_id, guardian_person_id, learner_person_id)
            VALUES (:tenant, :guardian, :learner) ON CONFLICT DO NOTHING RETURNING guardian_person_id
            """),
            args,
        )
    try:
        yield
    finally:
        if added is not None:
            with engine.begin() as db:
                db.execute(
                    text("""
                    DELETE FROM guardian_links
                    WHERE tenant_id = :tenant AND guardian_person_id = :guardian AND learner_person_id = :learner
                    """),
                    args,
                )
