"""The demo seed (D16) loads all five tenants from the exported mock fixtures, idempotently."""

import asyncio
import json
from collections import Counter
from hashlib import sha256
from secrets import token_urlsafe
from typing import cast

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import Connection, create_engine, text

from nexus.agent.tenant_export import ENCRYPTED_COLUMNS
from nexus.core.fieldcrypto import FieldCipher
from nexus.core.vault import Vault, key_name
from nexus.seed import demo
from nexus.seed.demo import load_fixtures, seed
from nexus.seed.stage3 import STAGE3_TABLES, Row, Sealer
from nexus.seed.stage4 import STAGE4_TABLES
from nexus.seed.stage5 import STAGE5_TABLES, row_tenant, seed_stage5
from nexus.settings import get_settings
from tests.db.conftest import DbUrls

TABLES = {
    "tenants": "tenants",
    "groups": "groups",
    "institutions": "institutions",
    "campuses": "campuses",
    "academic_calendars": "calendars",
    "audit_events": "auditEvents",
    "people": "people",
    "users": "users",
    "role_profiles": "roleProfiles",
    "sessions": "sessions",
    "roles": "roles",
    "role_assignments": "roleAssignments",
    "entitlements": "entitlements",
    "consents": "consents",
}


def counts(owner_url: str) -> dict[str, int]:
    engine = create_engine(owner_url)
    try:
        with engine.connect() as conn:
            return {
                t: int(conn.execute(text(f"SELECT count(*) FROM {t}")).scalar_one())  # noqa: S608
                for t in TABLES
            }
    finally:
        engine.dispose()


def expected() -> dict[str, int]:
    fixtures = load_fixtures()
    return {t: len(fixtures[key]) for t, key in TABLES.items()}


def test_reset_seed_counts_match_the_mock_fixtures(test_db: DbUrls) -> None:
    # Other tests in this session append audit events; a reset brings the demo data back to the fixtures.
    seed(test_db.owner_url, reset=True)
    assert counts(test_db.owner_url) == expected()
    assert expected()["tenants"] == 5


def test_seed_is_idempotent(test_db: DbUrls) -> None:
    before = counts(test_db.owner_url)
    seed(test_db.owner_url)
    assert counts(test_db.owner_url) == before


def test_clear_only_removes_demo_tenants(test_db: DbUrls) -> None:
    engine = create_engine(test_db.owner_url)
    try:
        with engine.begin() as conn:
            conn.execute(
                text("INSERT INTO tenants (id, name, type, region) VALUES ('ten-clear-other', 'Other', 'school', 'IN')")
            )
            conn.execute(
                text(
                    "INSERT INTO idempotency_keys (tenant_id, key, user_id, request_hash, status_code) "
                    "VALUES ('ten-ls', 'clear-test', 'usr-ls-priya', 'fixture', 201)"
                )
            )
        assert demo.clear(test_db.owner_url) == 5
        with engine.connect() as conn:
            assert list(conn.scalars(text("SELECT id FROM tenants"))) == ["ten-clear-other"]
            assert conn.scalar(text("SELECT count(*) FROM idempotency_keys WHERE key = 'clear-test'")) == 0
    finally:
        with engine.begin() as conn:
            conn.execute(text("DELETE FROM tenants WHERE id = 'ten-clear-other'"))
        engine.dispose()
        seed(test_db.owner_url)


def test_clear_is_refused_outside_dev(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("sys.argv", ["nexus-seed", "--clear"])
    monkeypatch.setenv("NEXUS_ENVIRONMENT", "prod")
    get_settings.cache_clear()
    try:
        with pytest.raises(SystemExit, match="--clear is only allowed with NEXUS_ENVIRONMENT=dev"):
            demo.main()
    finally:
        get_settings.cache_clear()


def test_seeded_values_round_trip(test_db: DbUrls) -> None:
    engine = create_engine(test_db.owner_url)
    try:
        with engine.connect() as conn:
            row = conn.execute(
                text(
                    "SELECT default_locale, supported_locales, time_zone, currency, weekend_days "
                    "FROM institutions WHERE id = 'ins-ax'"
                )
            ).one()
            holiday = conn.execute(
                text("SELECT holidays->0->>'name' FROM academic_calendars WHERE id = 'cal-ax-2026'")
            ).scalar_one()
    finally:
        engine.dispose()
    assert tuple(row) == ("ta-IN", ["ta-IN", "en-IN"], "Asia/Kolkata", "INR", [0])
    assert holiday == "பொங்கல்"


def _seeded_rows(
    conn: Connection, vault: Vault, collection_tables: tuple[tuple[str, str], ...]
) -> dict[str, list[Row]]:
    tables = {
        table: list(conn.scalars(text(f"SELECT to_jsonb(r) FROM {table} AS r")))  # noqa: S608
        for _, table in collection_tables
    }
    cipher = FieldCipher(vault)

    async def unseal() -> None:
        for (table, column), spec in ENCRYPTED_COLUMNS.items():
            for row in tables.get(table, []):
                if row[column] is not None:
                    row[column] = await cipher.decrypt(
                        key_name(row["tenant_id"], spec.purpose), spec.field, row[column]
                    )

    asyncio.run(unseal())
    for rows in tables.values():
        rows.sort(key=lambda row: json.dumps(row, sort_keys=True))
    return tables


def _assert_seeded_columns_are_sealed(conn: Connection, tables: set[str], *, require_all: bool = False) -> None:
    sealed = 0
    for table, column in ENCRYPTED_COLUMNS:
        if table in tables:
            values = conn.scalars(
                text(f'SELECT "{column}" FROM {table} WHERE "{column}" IS NOT NULL')  # noqa: S608
            ).all()
            assert all(value.startswith("v1:") for value in values), (table, column)
            if (
                require_all
                or table.startswith("support_")
                or table
                in {
                    "diary_entries",
                    "observations",
                    "day_summaries",
                    "pickup_checks",
                    "tutor_messages",
                    "proctoring_flags",
                    "discussion_posts",
                    "assignment_submissions",
                    "submission_feedback",
                    "peer_reviews",
                    "live_summaries",
                    "survey_answers",
                    "test_responses",
                    "doubts",
                    "doubt_answers",
                    "practice_feedback",
                    "risk_scores",
                    "interventions",
                    "media_items",
                    "portfolio_entries",
                }
            ):
                assert values, (table, column)
            sealed += len(values)
    assert sealed > 0


def _staff_session(conn: Connection, tenant_id: str, session_id: str) -> str:
    # Refresh a fictional staff session locally for the API checks.
    secret = token_urlsafe(32)
    conn.execute(
        text(
            "UPDATE sessions SET token_hash = :digest, expires_at = now() + interval '1 hour', last_seen_at = now() "
            "WHERE tenant_id = :tenant_id AND id = :session_id"
        ),
        {"digest": sha256(secret.encode()).hexdigest(), "tenant_id": tenant_id, "session_id": session_id},
    )
    return f"{tenant_id}.{session_id}.{secret}"


_STAFF_READS = {
    ("ten-ax", "ses-ax-karthik-1"): (
        ("outcome-frameworks", "ofw-ax-exam-syllabus"),
        ("course-spaces", "csp-ax-algebra"),
        ("content-items", "cnt-ax-cmi5-drill"),
        ("assignments", "asg-ax-quad-sheet"),
        ("online-tests", "tst-ax-mock"),
        ("proctoring-sessions?testId=tst-ax-mock", "prs-ax-vijay"),
        ("learning-paths?learnerId=lrn-ax-vijay", "lpa-ax-vijay-alg"),
        ("risk-scores?learnerId=lrn-ax-divya", "rsk-ax-divya-current"),
        ("interventions?learnerId=lrn-ax-divya", "itv-ax-divya-tutoring"),
    ),
    ("ten-nb", "ses-nb-robert-1"): (("risk-scores?learnerId=lrn-nb-aiden", "rsk-nb-aiden-current"),),
    ("ten-rv", "ses-rv-helen-1"): (
        ("live-sessions", "lvs-rv-y5-math-1"),
        ("support-plans", "spl-rv-reading"),
        ("risk-scores?learnerId=lrn-rv-oliver", "rsk-rv-oliver-current"),
    ),
    ("ten-ls", "ses-ls-priya-1"): (
        ("observations?learnerId=lrn-ls-ishaan", "obs-ls-turn-taking"),
        ("media-items", "mdi-ls-activity"),
        ("portfolios/pfl-ls-ishaan/entries", "pfe-media"),
    ),
}

_NESTED_FIXTURES = {
    "test_series_class_groups": "classGroupIds",
    "test_series_tests": "testIds",
    "weak_topic_plan_topics": "topics",
    "program_requirement_subjects": "subjectIds",
    "elective_registration_choices": "choices",
    "degree_audit_requirements": "requirements",
    "thesis_supervisors": "supervisorStaffProfileIds",
    "thesis_milestones": "milestones",
    "path_advice_suggestions": "suggestions",
    "store_product_refs": "refIds",
    "coupon_products": "productIds",
    "store_order_lines": "lines",
    "survey_questions": "questions",
    "survey_class_groups": "targetClassGroupIds",
    "survey_course_spaces": "targetCourseSpaceIds",
    "survey_result_viewers": "resultViewerProfileIds",
    "survey_answers": "answers",
    "issued_credential_evidence": "evidenceEntryIds",
}

_MODULE_READS = (
    (("ten-rv", "ses-rv-helen-1"), "catalogue-records", "catalogueRecords", "digitalAccess"),
    (("ten-ax", "ses-ax-karthik-1"), "test-series", "testSeries", "testIds"),
    (("ten-hm", "ses-hm-seed-test"), "catalogue-courses", "catalogueCourses", "deliveryMode"),
    (("ten-hm", "ses-hm-seed-test"), "level-exams", "levelExams", "result"),
    (("ten-hm", "ses-hm-seed-test"), "practice-feedback", "practiceFeedback", "feedback"),
    (("ten-hm", "ses-hm-seed-test"), "practice-feedback", "practiceFeedback", "focusPoints"),
    (("ten-nb", "ses-nb-robert-1"), "program-requirements", "programRequirements", "subjectIds"),
    (("ten-ax", "ses-ax-karthik-1"), "store-products", "storeProducts", "refIds"),
    (("ten-rv", "ses-rv-helen-1"), "surveys", "surveys", "questions"),
    (("ten-rv", "ses-rv-helen-1"), "issued-credentials", "issuedCredentials", "evidenceEntryIds"),
)


def _assert_module_reads(client: TestClient, sessions: dict[tuple[str, str], str], stage4: Row) -> None:
    for account, route, collection, field in _MODULE_READS:
        client.cookies.set("nexus_session", sessions[account])
        response = client.get(f"/api/v1/{route}")
        assert response.status_code == 200, (route, response.text)
        expected = {row["id"]: row[field] for row in stage4[collection] if row["tenantId"] == account[0]}
        rows = response.json()["items"]
        assert rows, route
        for row in rows:
            assert row[field] == expected[row["id"]], route


def _assert_anonymous_responses_and_credentials(rows: dict[str, list[Row]], stage4: Row) -> None:
    anonymous = [row for row in rows["survey_responses"] if row["anonymous"]]
    assert anonymous
    assert {row["id"] for row in anonymous}.isdisjoint(row["id"] for row in stage4["surveyResponses"])
    for row in anonymous:
        assert row["respondent_profile_id"] is row["device_id"] is row["request_user_id"] is None
        assert row["submitted_at"][11:19] == "00:00:00"
    assert all(row["signature"] is None for row in rows["issued_credentials"])


def _assert_staff_reads(client: TestClient, sessions: dict[tuple[str, str], str]) -> None:
    for account, reads in _STAFF_READS.items():
        client.cookies.set("nexus_session", sessions[account])
        for route, row_id in reads:
            response = client.get(f"/api/v1/{route}")
            assert response.status_code == 200, (route, response.text)
            assert row_id in {row["id"] for row in response.json()["items"]}, route


def test_stage4_demo_seed(test_db: DbUrls, client: TestClient) -> None:
    fixtures = load_fixtures()
    fixtures.pop("stage5")
    fixtures.pop("stage6", None)
    fixtures.pop("stage7", None)
    vault: Vault = cast(FastAPI, client.app).state.vault
    engine = create_engine(test_db.owner_url)
    try:
        seed(test_db.owner_url, data=fixtures, vault=vault)
        stage4 = fixtures["stage4"]
        with engine.connect() as conn:
            before = _seeded_rows(conn, vault, STAGE4_TABLES)
            for key, table in STAGE4_TABLES:
                fixture_rows = stage4[key]
                if table == "consents":
                    fixture_rows = [*fixtures["consents"], *fixture_rows]
                nested = _NESTED_FIXTURES.get(table)
                expected_counts: Counter[str] = Counter()
                for row in fixture_rows:
                    expected_counts[row["tenantId"]] += len(row[nested]) if nested is not None else 1
                assert Counter(row["tenant_id"] for row in before[table]) == expected_counts, table
            _assert_seeded_columns_are_sealed(conn, {table for _, table in (*STAGE3_TABLES, *STAGE4_TABLES)})
            _assert_anonymous_responses_and_credentials(before, stage4)
        seed(test_db.owner_url, data=fixtures, vault=vault)
        with engine.begin() as conn:
            assert _seeded_rows(conn, vault, STAGE4_TABLES) == before
            # The test client serves the IN cell. Reset restores the fixture regions and sessions.
            conn.execute(text("UPDATE tenants SET region = 'in' WHERE id IN ('ten-rv', 'ten-nb', 'ten-hm')"))
            conn.execute(
                text(
                    "INSERT INTO sessions (id, tenant_id, user_id, device_id, device_label, auth_method, mfa_verified, "
                    "ip_address, created_at, last_seen_at, expires_at) VALUES ('ses-hm-seed-test', 'ten-hm', "
                    "'usr-hm-weiling', 'dev-hm-weiling-pc', 'Demo seed test', 'passkey', true, '192.0.2.1', "
                    "now(), now(), now() + interval '1 hour')"
                )
            )
            accounts = _STAFF_READS.keys() | {account for account, *_ in _MODULE_READS}
            sessions = {account: _staff_session(conn, *account) for account in accounts}
        _assert_staff_reads(client, sessions)
        _assert_module_reads(client, sessions, stage4)
    finally:
        client.cookies.clear()
        engine.dispose()
        seed(test_db.owner_url, reset=True)


def test_stage5_demo_seed(test_db: DbUrls, client: TestClient) -> None:
    fixtures = load_fixtures()
    stage5 = fixtures["stage5"]
    vault: Vault = cast(FastAPI, client.app).state.vault
    engine = create_engine(test_db.owner_url)
    earlier_tables = (*STAGE3_TABLES, *STAGE4_TABLES)
    all_tables = (
        *earlier_tables,
        *STAGE5_TABLES,
        ("payrollRulePacks", "payroll_rule_packs"),
        ("statutoryReturnPacks", "statutory_return_packs"),
    )
    pack_ids = [row["id"] for row in stage5["payrollRulePacks"]]
    reads = {
        "positions": ("ten-rv", "positions", "pos-rv-principal"),
        "pay-runs": ("ten-rv", "payRuns", "pay-run-rv-paid"),
        "shifts": ("ten-rv", "shifts", "shift-rv"),
        "appraisal-cycles": ("ten-rv", "appraisalCycles", "appr-cycle-rv"),
        "cover-requests": ("ten-nb", "coverRequests", "cover-req-nb-covered"),
        "stock-items": ("ten-rv", "stockItems", "item-rv-paper"),
        "vendors": ("ten-rv", "vendors", "vnd-rv-paper"),
        "facility-bookings": ("ten-nb", "facilityBookings", "fkb-nb-requested"),
        "service-catalogue-items": ("ten-nb", "serviceCatalogueItems", "sci-nb-academic"),
        "lab-risk-checks": ("ten-nb", "labRiskChecks", "lrk-nb-blocked"),
        "aid-sponsors": ("ten-nb", "aidSponsors", "aid-spn-nb-donor"),
        "statutory-return-runs": ("ten-nb", "statutoryReturnRuns", "srr-nb-fall-submitted"),
        "governance-bodies": ("ten-nb", "governanceBodies", "gov-body-nb-senate"),
        "research-projects": ("ten-nb", "researchProjects", "rpr-nb-ml-systems"),
        "accreditation-frameworks": ("ten-nb", "accreditationFrameworks", "afw-nb-cs-2027"),
    }
    framework_tenant = {row["id"]: row["tenantId"] for row in stage5["accreditationFrameworks"]}
    global_ids = {
        table: [row["id"] for row in stage5[key] if row_tenant(stage5, key, row) is None]
        for key, table in (
            ("statutoryReturnPacks", "statutory_return_packs"),
            ("accreditationCriteria", "accreditation_criteria"),
            ("accreditationFrameworks", "accreditation_frameworks"),
        )
    }
    try:
        seed(test_db.owner_url, reset=True, data={**fixtures, "stage5": {}, "stage6": {}, "stage7": {}}, vault=vault)
        with engine.connect() as conn:
            earlier_rows = _seeded_rows(conn, vault, earlier_tables)
        seed(test_db.owner_url, vault=vault)
        with engine.connect() as conn:
            before = _seeded_rows(conn, vault, all_tables)
            assert {table: before[table] for table in earlier_rows} == earlier_rows
            for key, table in STAGE5_TABLES:
                assert Counter(
                    framework_tenant[row["framework_id"]] if table == "accreditation_criteria" else row["tenant_id"]
                    for row in before[table]
                ) == Counter(row_tenant(stage5, key, row) for row in stage5[key]), table
            assert {row["id"] for row in before["payroll_rule_packs"]} == set(pack_ids)
            assert set(global_ids["statutory_return_packs"]) <= {row["id"] for row in before["statutory_return_packs"]}
            assert ENCRYPTED_COLUMNS["staff_leave_requests", "reason"].purpose == "field_health"
            _assert_seeded_columns_are_sealed(conn, {table for _, table in STAGE5_TABLES}, require_all=True)
        seed(test_db.owner_url, vault=vault)
        with engine.begin() as conn:
            assert _seeded_rows(conn, vault, all_tables) == before
            conn.execute(text("UPDATE tenants SET region = 'in' WHERE id IN ('ten-rv', 'ten-nb')"))
            sessions = {
                "ten-rv": _staff_session(conn, "ten-rv", "ses-rv-helen-1"),
                "ten-nb": _staff_session(conn, "ten-nb", "ses-nb-robert-1"),
            }
        for route, (tenant_id, key, row_id) in reads.items():
            client.cookies.set("nexus_session", sessions[tenant_id])
            response = client.get(f"/api/v1/{route}")
            assert response.status_code == 200, (route, response.text)
            assert row_id in {row["id"] for row in stage5[key] if row["tenantId"] == tenant_id}
            assert row_id in {row["id"] for row in response.json()["items"]}, route
        # Every tenant also reads the global framework (D185).
        assert "afw-global-he-2026" in {
            row["id"] for row in client.get("/api/v1/accreditation-frameworks").json()["items"]
        }
    finally:
        client.cookies.clear()
        try:
            seed(test_db.owner_url, reset=True)
            with engine.begin() as conn:
                conn.execute(text("DELETE FROM payroll_rule_packs WHERE id = ANY(:ids)"), {"ids": pack_ids})
                for table, ids in global_ids.items():
                    conn.execute(text(f"DELETE FROM {table} WHERE id = ANY(:ids)"), {"ids": ids})  # noqa: S608
        finally:
            engine.dispose()


def test_stage5_seed_rejects_a_cross_tenant_fixture_id(test_db: DbUrls, client: TestClient) -> None:
    fixtures = load_fixtures()
    original = next(row for row in fixtures["stage5"]["positions"] if row["tenantId"] == "ten-rv")
    institution = next(row for row in fixtures["institutions"] if row["tenantId"] == "ten-nb")
    conflicting = {**original, "tenantId": "ten-nb", "institutionId": institution["id"], "campusId": None}
    vault: Vault = cast(FastAPI, client.app).state.vault
    sealer = Sealer(vault)
    engine = create_engine(test_db.owner_url)
    try:
        with engine.connect() as conn:
            demo._scope(conn, "ten-rv")
            seed_stage5(conn, {"positions": [original]}, "ten-rv", sealer)
            demo._scope(conn, "ten-nb")
            with pytest.raises(ValueError, match="fixture ID belongs to a different tenant"):
                seed_stage5(conn, {"positions": [conflicting]}, "ten-nb", sealer)
            assert (
                conn.scalar(text("SELECT tenant_id FROM positions WHERE id = :id"), {"id": original["id"]}) == "ten-rv"
            )
    finally:
        sealer.close()
        engine.dispose()
