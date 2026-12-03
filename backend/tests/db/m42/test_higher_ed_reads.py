from collections.abc import Iterator
from dataclasses import dataclass
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Connection, Engine, create_engine, text

from nexus.modules.m42.service import AUDIT_READ, DECIDE, REGISTRATION_READ
from tests.fake_keycloak import FakeKeycloak

API = "/api/v1"
ROUTES = {
    "program-requirements": REGISTRATION_READ,
    "registration-windows": REGISTRATION_READ,
    "elective-registrations": REGISTRATION_READ,
    "degree-audits": AUDIT_READ,
    "theses": AUDIT_READ,
    "path-advice": AUDIT_READ,
}
REASON = "Private study advice"
WARNING = "Private advising warning"
TABLES = (
    "path_advice_suggestions",
    "path_advice",
    "thesis_milestones",
    "thesis_supervisors",
    "theses",
    "degree_audit_requirements",
    "degree_audits",
    "elective_registration_choices",
    "elective_registrations",
    "registration_windows",
    "program_requirement_subjects",
    "program_requirements",
)


@dataclass(frozen=True)
class Data:
    owner: Engine
    app: Engine
    tenant: str
    other: str

    def sql(self, sql: str, **params: object) -> None:
        with self.owner.begin() as db:
            db.execute(text(sql), {"t": self.tenant, **params})


def _seed(db: Connection, tenant: str) -> None:
    names = (
        "institution person student staff profile user role assignment program year group subject "
        "offering learner rule windows draft reg draft_reg audit thesis advice reviewed"
    )
    ids = {name: f"{tenant}-{name}" for name in names.split()}
    values = {
        "t": tenant,
        "email": f"{tenant}@example.test",
        "uuid": uuid4(),
        "reason": REASON,
        "warning": WARNING,
        **ids,
    }
    statements = (
        """INSERT INTO tenants (id, name, type, region)
           SELECT :t, 'M42 test tenant', type, region FROM tenants WHERE region = 'in' ORDER BY id LIMIT 1""",
        """INSERT INTO institutions (id, tenant_id, name, type, region, status, default_locale, supported_locales,
               time_zone, currency, country, weekend_days)
           SELECT :institution, :t, 'M42 test institution', type, region, status, default_locale,
               supported_locales, 'Asia/Kolkata', currency, country, weekend_days
           FROM institutions WHERE region = 'in' ORDER BY id LIMIT 1""",
        """INSERT INTO people (id, tenant_id, legal_name, is_minor, retention_state)
           VALUES (:person, :t, 'Test Registrar', false, 'active'), (:student, :t, 'Test Learner', false, 'active')""",
        """INSERT INTO role_profiles (id, tenant_id, person_id, institution_id, kind, effective_from, status)
           VALUES (:staff, :t, :person, :institution, 'staff', '2020-01-01', 'active'),
                  (:profile, :t, :student, :institution, 'learner', '2020-01-01', 'active')""",
        """INSERT INTO users (id, tenant_id, person_id, email, status, mfa_enabled, passkey_count, sso_only)
           VALUES (:user, :t, :person, :email, 'active', false, 0, false)""",
        "INSERT INTO roles (id, tenant_id, name, system, allowed_scope_kinds) "
        "VALUES (:role, :t, 'M42 Test Role', false, ARRAY['institution'])",
        """INSERT INTO role_assignments
               (id, tenant_id, user_id, role_id, scope_kind, scope_target_id, effective_from, granted_by)
           VALUES (:assignment, :t, :user, :role, 'institution', :institution, '2020-01-01', :user)""",
        "INSERT INTO entitlements (tenant_id, module_id, enabled, source) VALUES (:t, 'M42', true, 'plan')",
        """INSERT INTO academic_calendars
               (id, tenant_id, institution_id, academic_year, starts_on, ends_on, display_calendar, periods, holidays)
           SELECT :year, :t, :institution, academic_year, starts_on, ends_on, display_calendar, periods, holidays
           FROM academic_calendars ORDER BY id LIMIT 1""",
        """INSERT INTO programs (id, tenant_id, institution_id, code, name, kind, active)
           VALUES (:program, :t, :institution, 'M42', 'Example degree', 'degree', true)""",
        """INSERT INTO class_groups (id, tenant_id, institution_id, academic_year_id, program_id, kind, code, name)
           VALUES (:group, :t, :institution, :year, :program, 'cohort', 'M42', 'Example cohort')""",
        """INSERT INTO subjects (id, tenant_id, institution_id, code, name, kind, active)
           VALUES (:subject, :t, :institution, 'M42', 'Example elective', 'elective', true)""",
        """INSERT INTO subject_offerings
               (id, tenant_id, academic_year_id, class_group_id, subject_id, staff_profile_ids)
           VALUES (:offering, :t, :year, :group, :subject, ARRAY[:staff])""",
        """INSERT INTO learners (id, tenant_id, institution_id, person_id, role_profile_id, learner_number,
               admission_date, status, retention_state)
           VALUES (:learner, :t, :institution, :student, :profile, 'M42', '2024-01-01', 'enrolled', 'active')""",
        """INSERT INTO program_requirements
               (id, tenant_id, program_id, name, category, credit_system, min_credits, effective_from_year_id)
           VALUES (:rule, :t, :program, 'Credit rule', 'elective', 'ects', 2.5, :year)""",
        "INSERT INTO program_requirement_subjects (requirement_id, position, subject_id, tenant_id) "
        "VALUES (:rule, 1, :subject, :t)",
        """INSERT INTO registration_windows (id, tenant_id, program_id, academic_year_id,
               opens_at, closes_at, min_credits, max_credits, status)
           VALUES (:windows, :t, :program, :year, '2026-05-01T00:00:00Z', '2026-05-02T00:00:00Z', 1, 10, 'closed'),
                  (:draft, :t, :program, :year, '2026-05-01T00:00:00Z', '2026-05-02T00:00:00Z', 1, 10, 'draft')""",
        """INSERT INTO elective_registrations (id, tenant_id, window_id, learner_id, status, client_id, submitted_at)
           VALUES (:reg, :t, :windows, :learner, 'submitted', :uuid, '2026-05-01T00:00:00Z'),
                  (:draft_reg, :t, :draft, :learner, 'submitted', gen_random_uuid(), '2026-05-01T00:00:00Z')""",
        """INSERT INTO elective_registration_choices (registration_id, priority, subject_offering_id, tenant_id)
           VALUES (:reg, 2, :offering, :t), (:draft_reg, 1, :offering, :t)""",
        """INSERT INTO degree_audits (id, tenant_id, learner_id, program_id, computed_at,
               credits_earned, credits_required, gpa, gpa_scale, eligible_to_graduate)
           VALUES (:audit, :t, :learner, :program, '2026-05-01T00:00:00Z', 2.5, 2.5, 3.75, 4, true)""",
        """INSERT INTO degree_audit_requirements
               (audit_id, position, requirement_id, credits_earned, credits_required, satisfied, tenant_id)
           VALUES (:audit, 1, :rule, 2.5, 2.5, true, :t)""",
        """INSERT INTO theses (id, tenant_id, learner_id, title, stage, external_examiner_name, created_at, updated_at)
           VALUES (:thesis, :t, :learner, 'Example thesis', 'proposal', 'Outside Examiner', now(), now())""",
        "INSERT INTO thesis_supervisors (thesis_id, position, staff_profile_id, tenant_id) "
        "VALUES (:thesis, 1, :staff, :t)",
        """INSERT INTO thesis_milestones (thesis_id, position, name, due_on, tenant_id)
           VALUES (:thesis, 2, 'Proposal', '2026-06-01', :t)""",
        """INSERT INTO path_advice (id, tenant_id, learner_id, ai_generated, tier, warnings, status,
               reviewed_by_staff_profile_id, reviewed_at, created_at)
           VALUES (:advice, :t, :learner, true, 'balanced', ARRAY[:warning], 'draft', NULL, NULL, now()),
                  (:reviewed, :t, :learner, true, 'balanced', ARRAY[]::varchar[], 'reviewed', :staff, now(), now())""",
        """INSERT INTO path_advice_suggestions (advice_id, position, subject_id, reason, tenant_id)
           VALUES (:advice, 1, :subject, :reason, :t), (:reviewed, 1, :subject, :reason, :t)""",
    )
    for statement in statements:
        db.execute(text(statement), values)


@pytest.fixture
def data(request: pytest.FixtureRequest) -> Iterator[Data]:
    urls = request.getfixturevalue("test_db")
    owner = create_engine(urls.owner_url)
    app = create_engine(urls.app_url)
    suffix = uuid4().hex[:8]
    rows = Data(owner, app, f"m42-{suffix}", f"m42-other-{suffix}")
    try:
        with owner.begin() as db:
            _seed(db, rows.tenant)
            _seed(db, rows.other)
        yield rows
    finally:
        with owner.begin() as db:
            db.execute(text("SET LOCAL nexus.audit_maintenance = 'on'"))
            dependents = (
                "audit_events audit_chain_heads sessions entitlements role_assignments role_permissions roles users "
                "learners subject_offerings subjects class_groups programs academic_calendars "
                "role_profiles people institutions"
            )
            tenants = {"t": rows.tenant, "other": rows.other}
            for table in (*TABLES, *dependents.split()):
                db.execute(text(f"DELETE FROM {table} WHERE tenant_id IN (:t, :other)"), tenants)  # noqa: S608
            db.execute(text("DELETE FROM tenants WHERE id IN (:t, :other)"), tenants)
        app.dispose()
        owner.dispose()


def grant(data: Data, *permissions: str) -> None:
    data.sql("DELETE FROM role_permissions WHERE tenant_id = :t")
    with data.owner.begin() as db:
        for permission in permissions:
            db.execute(
                text("INSERT INTO role_permissions (role_id, tenant_id, permission_code) VALUES (:r, :t, :p)"),
                {"r": f"{data.tenant}-role", "t": data.tenant, "p": permission},
            )


def sign_in(client: TestClient, kc: FakeKeycloak, tenant: str) -> None:
    login = client.get(f"{API}/auth/login", follow_redirects=False)
    assert login.status_code == 302
    query = parse_qs(urlsplit(login.headers["location"]).query)
    kc.claims.update(
        sub=f"{tenant}-subject",
        email=f"{tenant}@example.test",
        email_verified=True,
        nonce=query["nonce"][0],
        organization={tenant: {"id": tenant}},
    )
    response = client.get(
        f"{API}/auth/callback", params={"code": "m42", "state": query["state"][0]}, follow_redirects=False
    )
    assert response.status_code == 302, response.text


def test_all_reads_permissions_and_paging(client: TestClient, kc: FakeKeycloak, data: Data) -> None:
    for route in ROUTES:
        assert client.get(f"{API}/{route}").status_code == 401
    sign_in(client, kc, data.tenant)
    for permission in (REGISTRATION_READ, AUDIT_READ):
        grant(data, permission)
        for route, needed in ROUTES.items():
            response = client.get(f"{API}/{route}", params={"pageSize": 1})
            if permission != needed:
                assert response.status_code == 403
                assert response.json()["error"]["code"] == "forbidden"
                continue
            assert response.status_code == 200, response.text
            body = response.json()
            assert body["pageSize"] == 1 and body["page"] == 1
            assert len(body["items"]) == 1
            assert body["items"][0]["tenantId"] == data.tenant
            assert client.get(f"{API}/{route}", params={"page": 0}).status_code == 400
    grant(data, REGISTRATION_READ, AUDIT_READ, DECIDE)
    for route, first, second in (
        ("registration-windows", "draft", "windows"),
        ("elective-registrations", "draft_reg", "reg"),
        ("path-advice", "advice", "reviewed"),
    ):
        for page, expected in enumerate((first, second), start=1):
            result = client.get(f"{API}/{route}", params={"pageSize": 1, "page": page}).json()
            assert result["total"] == 2 and result["items"][0]["id"] == f"{data.tenant}-{expected}"
    data.sql("UPDATE entitlements SET enabled = false WHERE tenant_id = :t")
    grant(data)
    for route in ROUTES:
        response = client.get(f"{API}/{route}")
        assert response.status_code == 403 and response.json()["error"]["code"] == "module_disabled"


def test_filters_advice_visibility_and_nested_wire_shapes(client: TestClient, kc: FakeKeycloak, data: Data) -> None:
    sign_in(client, kc, data.tenant)
    grant(data, REGISTRATION_READ, AUDIT_READ)
    learner = f"{data.tenant}-learner"
    for route in ("elective-registrations", "degree-audits", "theses", "path-advice"):
        for unknown in ("missing", f"{data.other}-learner"):
            assert client.get(f"{API}/{route}", params={"learnerId": unknown}).status_code == 404
        response = client.get(f"{API}/{route}", params={"learnerId": learner})
        assert response.status_code == 200
        assert all(item["learnerId"] == learner for item in response.json()["items"])
    registrations = f"{API}/elective-registrations"
    for unknown in ("missing", f"{data.other}-windows"):
        assert client.get(registrations, params={"windowId": unknown}).status_code == 404
    result = client.get(registrations, params={"windowId": f"{data.tenant}-windows", "learnerId": learner}).json()
    assert result["total"] == 1
    assert result["items"][0]["choices"] == [{"subjectOfferingId": f"{data.tenant}-offering", "priority": 2}]
    requirement = client.get(f"{API}/program-requirements").json()["items"][0]
    assert requirement["subjectIds"] == [f"{data.tenant}-subject"] and requirement["minCredits"] == 2.5
    audit = client.get(f"{API}/degree-audits").json()["items"][0]
    assert audit["eligibleToGraduate"] and audit["gpa"] == 3.75
    assert audit["requirements"] == [
        {"requirementId": f"{data.tenant}-rule", "creditsEarned": 2.5, "creditsRequired": 2.5, "satisfied": True}
    ]
    thesis = client.get(f"{API}/theses").json()["items"][0]
    assert thesis["supervisorStaffProfileIds"] == [f"{data.tenant}-staff"]
    assert thesis["milestones"] == [{"name": "Proposal", "dueOn": "2026-06-01", "completedOn": None}]
    advice = client.get(f"{API}/path-advice").json()["items"]
    assert [row["status"] for row in advice] == ["reviewed"]
    grant(data, REGISTRATION_READ, AUDIT_READ, DECIDE)
    advice = client.get(f"{API}/path-advice").json()["items"]
    assert [row["status"] for row in advice] == ["draft", "reviewed"]
    assert advice[0]["suggestions"] == [{"subjectId": f"{data.tenant}-subject", "reason": REASON}]
    assert advice[0]["warnings"] == [WARNING]
