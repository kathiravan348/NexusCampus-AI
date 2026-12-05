"""Database coverage for M40 test prep."""

import asyncio
from collections.abc import Iterator
from dataclasses import dataclass
from typing import Protocol, cast
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import Connection, Engine, create_engine, text

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.vault import key_name
from tests.fake_keycloak import FakeKeycloak

TENANT = "ten-ax"
OTHER = "ten-rv"
DOUBT_TEXT = "Private example doubt"
ANSWER_TEXT = "Private example answer"
REPORT_TEXT = "Private example report comment"


class DbUrls(Protocol):
    owner_url: str
    app_url: str


@pytest.fixture
def owner(test_db: DbUrls) -> Iterator[Engine]:
    engine = create_engine(test_db.owner_url, hide_parameters=True)
    try:
        yield engine
    finally:
        engine.dispose()


@pytest.fixture
def app_db(test_db: DbUrls) -> Iterator[Engine]:
    engine = create_engine(test_db.app_url, hide_parameters=True)
    try:
        yield engine
    finally:
        engine.dispose()


def tenant_context(db: Connection, tenant: str) -> None:
    db.execute(text("SELECT set_config('app.tenant_id', :tenant, true)"), {"tenant": tenant})


def run(db: Connection, sql: str, **params: object) -> None:
    db.execute(text(sql), params)


@dataclass(frozen=True)
class Data:
    prefix: str

    def id(self, suffix: str) -> str:
        return f"{self.prefix}-{suffix}"

    def path(self, route: str) -> str:
        return "/api/v1/" + route.format(
            doubt=self.id("doubt"),
            plan=self.id("plan"),
            series=self.id("series"),
            ai=self.id("ai"),
        )


def _learner(db: Connection, data: Data, tenant: str, suffix: str) -> str:
    learner = data.id(suffix)
    for statement in (
        """
        INSERT INTO people (id, tenant_id, legal_name, is_minor, preferred_locale, retention_state)
        VALUES (:learner, :tenant, 'Example Learner', false, 'en', 'active')
        """,
        """
        INSERT INTO role_profiles (id, tenant_id, person_id, institution_id, kind, status, effective_from)
        SELECT :learner, tenant_id, :learner, id, 'learner', 'active', DATE '2025-01-01'
        FROM institutions WHERE tenant_id = :tenant ORDER BY id LIMIT 1
        """,
        """
        INSERT INTO learners
          (id, tenant_id, institution_id, person_id, role_profile_id, learner_number, admission_date, status,
           left_on, retention_state)
        SELECT id, tenant_id, institution_id, person_id, id, id,
               DATE '2025-06-01', 'withdrawn', DATE '2026-06-01', 'active'
        FROM role_profiles WHERE id = :learner AND tenant_id = :tenant
        """,
    ):
        run(db, statement, learner=learner, tenant=tenant)
    return learner


def _academic(db: Connection, data: Data, tenant: str, suffix: str) -> tuple[str, str]:
    prefix = data.id(suffix)
    calendar = text("SELECT institution_id, id FROM academic_calendars WHERE tenant_id = :tenant ORDER BY id LIMIT 1")
    institution, year = db.execute(calendar, {"tenant": tenant}).one()
    params: dict[str, object] = {"id": prefix, "institution": institution, "tenant": tenant, "year": year}
    for statement in (
        """
            INSERT INTO programs (id, tenant_id, institution_id, code, name, kind, active)
            VALUES (:id, :tenant, :institution, :id, 'Example batch', 'batch_program', true)
        """,
        """
            INSERT INTO class_groups (id, tenant_id, institution_id, academic_year_id, program_id, code, name, kind)
            VALUES (:id, :tenant, :institution, :year, :id, :id, 'Example batch', 'batch')
        """,
        """
            INSERT INTO online_tests (id, tenant_id, title, mode, sections, opens_at, closes_at,
                                      shuffle_options, show_results, proctored, status)
            VALUES (:id, :tenant, 'Example test', 'practice',
                    '[{"id":"example-section","title":"Section","itemIds":["item-example"],"pool": null}]',
                    '2026-01-01Z', '2026-01-02Z', false, 'immediately', false, 'closed')
        """,
    ):
        run(db, statement, **params)
    return institution, prefix


def _series(db: Connection, data: Data, tenant: str, suffix: str) -> str:
    series = data.id(suffix)
    institution, first = _academic(db, data, tenant, f"{suffix}-b")
    _, second = _academic(db, data, tenant, f"{suffix}-a")
    run(
        db,
        """
        INSERT INTO test_series (id, tenant_id, institution_id, code, name, target_exam, status, created_at, updated_at)
        VALUES (:series, :tenant, :institution, :series, 'Example series', 'Example exam', 'active', now(), now())
        """,
        series=series,
        tenant=tenant,
        institution=institution,
    )
    for statement in (
        """
        INSERT INTO test_series_class_groups (series_id, tenant_id, position, class_group_id)
        VALUES (:series, :tenant, 2, :second), (:series, :tenant, 1, :first)
        """,
        """
        INSERT INTO test_series_tests (series_id, tenant_id, position, test_id)
        VALUES (:series, :tenant, 2, :second), (:series, :tenant, 1, :first)
        """,
    ):
        run(db, statement, series=series, tenant=tenant, first=first, second=second)
    return series


def _doubt(db: Connection, tenant: str, doubt: str, learner: str, private_text: str, status: str = "open") -> None:
    run(
        db,
        """
        INSERT INTO doubts (id, tenant_id, learner_id, text, attachment_count, status, client_id, created_at)
        VALUES (:id, :tenant, :learner, :private_text, 0, :status, :client, now())
        """,
        id=doubt,
        tenant=tenant,
        learner=learner,
        private_text=private_text,
        status=status,
        client=uuid4(),
    )


@pytest.fixture
def data(owner: Engine, client: TestClient) -> Iterator[Data]:
    data = Data(f"m40-{uuid4().hex[:8]}")
    cipher: FieldCipher = cast(FastAPI, client.app).state.field_cipher
    key = key_name(TENANT, "tenant_data")
    doubt_text = asyncio.run(cipher.encrypt(key, "doubts.text", DOUBT_TEXT))
    answer_text = asyncio.run(cipher.encrypt(key, "doubt_answers.text", ANSWER_TEXT))
    report_text = asyncio.run(cipher.encrypt(key, "parent_reports.teacher_comment", REPORT_TEXT))
    foreign_text = asyncio.run(cipher.encrypt(key_name(OTHER, "tenant_data"), "doubts.text", DOUBT_TEXT))
    with owner.begin() as db:
        tenant_context(db, TENANT)
        learner = _learner(db, data, TENANT, "learner")
        second_learner = _learner(db, data, TENANT, "learner-two")
        series = _series(db, data, TENANT, "series")
        _doubt(db, TENANT, data.id("doubt"), learner, doubt_text, "ai_answered")
        _doubt(db, TENANT, data.id("doubt-two"), second_learner, doubt_text)
        _write_rows(db, data, learner, series, answer_text, report_text)
        tenant_context(db, OTHER)
        other = _learner(db, data, OTHER, "foreign-learner")
        _doubt(db, OTHER, data.id("foreign-doubt"), other, foreign_text)
        _series(db, data, OTHER, "foreign-series")
    yield data

    # Remove fixture rows in dependency order before the shared demo seed resets their parent tables.
    for tenant, learners in ((TENANT, [learner, second_learner]), (OTHER, [other])):
        with owner.begin() as db:
            tenant_context(db, tenant)
            for table, key in (
                ("doubt_answers", "doubt_id"),
                ("doubts", "id"),
                ("weak_topic_plan_topics", "plan_id"),
                ("weak_topic_plans", "id"),
                ("parent_reports", "id"),
                ("test_ranks", "id"),
                ("test_series_tests", "series_id"),
                ("test_series_class_groups", "series_id"),
                ("test_series", "id"),
                ("online_tests", "id"),
                ("class_groups", "id"),
                ("programs", "id"),
                ("outcomes", "id"),
                ("outcome_frameworks", "id"),
            ):
                statement = f"DELETE FROM {table} WHERE tenant_id = :tenant AND {key} LIKE :prefix"  # noqa: S608
                run(db, statement, tenant=tenant, prefix=f"{data.prefix}-%")
            for table in ("learners", "role_profiles", "people"):
                statement = f"DELETE FROM {table} WHERE tenant_id = :tenant AND id = ANY(:learners)"  # noqa: S608
                run(db, statement, tenant=tenant, learners=learners)


def _write_rows(db: Connection, data: Data, learner: str, series: str, answer_text: str, report_text: str) -> None:
    params = {name: data.id(name) for name in ("ai", "rank", "report", "doubt", "framework", "outcome", "plan")}
    params.update(
        tenant=TENANT,
        learner=learner,
        series=series,
        test=data.id("series-b"),
        private_text=answer_text,
        report_text=report_text,
    )
    for statement in (
        """
        INSERT INTO doubt_answers (id, tenant_id, doubt_id, kind, text, ai_generated, tier, sources, created_at)
        VALUES (:ai, :tenant, :doubt, 'ai', :private_text, true, 'fast',
                '[{"moduleId":"M33","recordType":"questionItem","recordId":"item-example","label":"Example"}]', now())
        """,
        """
        INSERT INTO test_ranks (id, tenant_id, series_id, test_id, learner_id, score_points, max_points, participants,
                                rank, percentile_bps, section_scores, published_at)
        VALUES (:rank, :tenant, :series, :test, :learner, -0.33, 4, 10, 8, 2000,
                '[{"sectionId":"example-section","scorePoints": -0.33,"maxPoints": 4}]', now())
        """,
        """
        INSERT INTO outcome_frameworks (id, tenant_id, code, name, kind, source, version, active)
        VALUES (:framework, :tenant, :framework, 'Example outcomes', 'skills', 'local', '1', true)
        """,
        """
        INSERT INTO outcomes (id, tenant_id, framework_id, code, statement, "order", subject_ids, year_level_ids)
        VALUES (:outcome, :tenant, :framework, 'ALG-1', 'Explain an example', 1, '{}', '{}')
        """,
        """
        INSERT INTO weak_topic_plans (id, tenant_id, learner_id, series_id, ai_generated, tier, status, created_at)
        VALUES (:plan, :tenant, :learner, :series, true, 'balanced', 'draft', now())
        """,
        """
        INSERT INTO weak_topic_plan_topics (plan_id, position, tenant_id, outcome_id, reason, suggested_item_count)
        VALUES (:plan, 1, :tenant, :outcome, 'Practise an example', 4)
        """,
        """
        INSERT INTO parent_reports (id, tenant_id, learner_id, series_id, period_start, period_end,
                                    tests_taken, average_percentile_bps, attendance_bps, teacher_comment, status)
        VALUES (:report, :tenant, :learner, :series, '2026-01-01', '2026-01-31', 1, 2000, 10000, :report_text, 'draft')
        """,
    ):
        run(db, statement, **params)


@pytest.fixture
def staff(client: TestClient, kc: FakeKeycloak, owner: Engine, data: Data) -> TestClient:
    user = data.id("user")
    email = f"{user}@example.test"
    params = {name: data.id(name) for name in ("user", "person", "role")}
    params.update(tenant=TENANT, profile=data.id("staff"), email=email)
    with owner.begin() as db:
        tenant_context(db, TENANT)
        for statement in (
            """
                INSERT INTO people (id, tenant_id, legal_name, is_minor, preferred_locale, retention_state)
                VALUES (:person, :tenant, 'Example Teacher', false, 'en', 'active')
            """,
            """
                INSERT INTO users
                    (id, tenant_id, person_id, email, status, idp_subject, mfa_enabled, passkey_count, sso_only)
                VALUES (:user, :tenant, :person, :email, 'active', :user, false, 0, false)
            """,
            """
                INSERT INTO role_profiles (id, tenant_id, person_id, institution_id, kind, status, effective_from)
                VALUES (:profile, :tenant, :person, 'ins-ax', 'staff', 'active', '2025-01-01')
            """,
            """
                INSERT INTO roles (id, tenant_id, name, system, allowed_scope_kinds)
                VALUES (:role, :tenant, 'Example M40 staff', false, '{institution}')
            """,
            """
                INSERT INTO role_permissions (role_id, permission_code, tenant_id)
                VALUES (:role, 'm40.series.read', :tenant), (:role, 'm40.doubt.answer', :tenant)
            """,
            """
                INSERT INTO role_assignments
                  (id, tenant_id, user_id, role_id, scope_kind, scope_target_id, effective_from, granted_by)
                VALUES (:role, :tenant, :user, :role, 'institution', 'ins-ax', '2025-01-01', :user)
            """,
        ):
            run(db, statement, **params)
    start = client.get("/api/v1/auth/login", follow_redirects=False)
    query = parse_qs(urlsplit(start.headers["location"]).query)
    kc.claims.update(
        {
            "sub": user,
            "email": email,
            "email_verified": True,
            "nonce": query["nonce"][0],
            "organization": {TENANT: {"id": TENANT}},
        }
    )
    result = client.get(
        "/api/v1/auth/callback", params={"state": query["state"][0], "code": "example"}, follow_redirects=False
    )
    assert result.status_code == 302, result.text
    return client
