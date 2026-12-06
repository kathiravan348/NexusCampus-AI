"""M46 on the real database: reads per role (manager, teacher of the learner's space, other staff, staff whose profile
starts tomorrow in the institution's zone, a guardian, a learner) with expired scores hidden, the three staff writes
with their order of checks and replays, the institution's date with a frozen clock (D103), the module switch, tenant
isolation, database checks (factor sources, review and outcome rules), grants and no note, plan, title or outcome in
logs or audit (NEX-290)."""

import asyncio
import json
import logging
from collections.abc import Iterator
from datetime import UTC, datetime
from importlib import import_module
from typing import Any, cast

import pytest
from alembic.operations import Operations
from alembic.runtime.migration import MigrationContext
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import Engine, UniqueConstraint, create_engine, inspect, text
from sqlalchemy.exc import DBAPIError, IntegrityError

from nexus.agent.tenant_export import ENCRYPTED_COLUMNS
from nexus.core.fieldcrypto import FieldCipher
from nexus.core.models import Base
from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from nexus.core.vault import FakeVault, Vault, key_name
from nexus.modules.m46 import service as m46_service
from nexus.modules.m46.models import EngagementSnapshot, Intervention, RiskScore
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.fake_keycloak import FakeKeycloak

API = "/api/v1/"
YEAR = "cal-ls-2026"
# 01:30 on 3 December in Little Steps' zone (Asia/Kolkata), still 2 December in UTC (D103).
FROZEN = datetime(2026, 12, 2, 20, 0, tzinfo=UTC)
ARJUN = {"email": "arjun.mehta@littlesteps.example.edu", "sub": "kc-arjun"}  # teacher of SP1: m46.risk.read
SUNITA = {"email": "sunita.rao@family.test", "sub": "kc-sunita"}  # guardian: no M46 permission
ROHAN = {"email": "rohan.m46@littlesteps.example.edu", "sub": "kc-rohan-m46"}  # the learner: no M46 permission
OTHER = {"email": "other.m46@littlesteps.example.edu", "sub": "kc-other-m46"}  # teaches no space
NOSTAFF = {"email": "nostaff.m46@littlesteps.example.edu", "sub": "kc-nostaff-m46"}
NEWSTAFF = {"email": "new.m46@littlesteps.example.edu", "sub": "kc-new-m46"}  # staff from 3 December
LATER = {"email": "later.m46@littlesteps.example.edu", "sub": "kc-later-m46"}  # staff from 4 December
ROHAN_L, ANAYA_L, OLIVER_L = "m46-l-rohan", "m46-l-anaya", "m46-l-oliver"
PRIYA_STAFF, ARJUN_STAFF = "rp-ls-priya-staff", "rp-ls-arjun-staff"
OTHER_STAFF, NEW_STAFF, LATER_STAFF = "rp-m46-other-staff", "rp-m46-new-staff", "rp-m46-later-staff"
SP1, SP_RV = "m46-sp1", "m46-sp-rv"
ES1, ES2, ES3, ES_RV = "m46-es1", "m46-es2", "m46-es3", "m46-es-rv"
RS1, RS2, RS3, RS4, RS_RV = "m46-rs1", "m46-rs2", "m46-rs3", "m46-rs4", "m46-rs-rv"
IV1, IV2, IV_RV = "m46-iv1", "m46-iv2", "m46-iv-rv"
NOTE = "PRIVATE_NOTE family bereavement"
REVIEWED_NOTE = "PRIVATE_CONFIRMED_NOTE verified with class teacher"
PLAN = "PRIVATE_PLAN weekly check-in with counsellor"
TITLE = "PRIVATE_TITLE support for Rohan"
OUTCOME = "PRIVATE_OUTCOME attendance back to normal"
SEED_TITLE = "Reading support"
SEED_OUTCOME = "Reading level improved"
SEALED_COLS = (
    ("risk_scores", "review_note"),
    ("interventions", "title"),
    ("interventions", "plan"),
    ("interventions", "outcome"),
)
SNAPSHOT_KEYS = {
    "tenantId",
    "learnerId",
    "courseSpaceId",
    "periodStart",
    "periodEnd",
    "logins",
    "activeMinutes",
    "itemsCompleted",
    "submissionsOnTime",
    "submissionsLate",
    "submissionsMissing",
    "attendanceBps",
    "averageScoreBps",
    "computedAt",
}
SCORE_KEYS = {
    "id",
    "tenantId",
    "learnerId",
    "aiGenerated",
    "tier",
    "modelVersion",
    "scoreBps",
    "level",
    "factors",
    "computedAt",
    "validUntil",
    "status",
    "reviewedByStaffProfileId",
    "reviewedAt",
    "reviewNote",
}
INTERVENTION_KEYS = {
    "id",
    "tenantId",
    "learnerId",
    "riskScoreId",
    "kind",
    "title",
    "plan",
    "ownerStaffProfileId",
    "createdByStaffProfileId",
    "status",
    "startOn",
    "reviewOn",
    "outcome",
    "createdAt",
    "updatedAt",
}
TABLES = ("interventions", "risk_scores", "engagement_snapshots")
FACTORS = [
    {"code": "attendance_drop", "weightBps": 4000, "detail": "Attendance fell to 70%", "sourceModule": "M17"},
    {"code": "missing_work", "weightBps": 2500, "detail": "3 missing assignments", "sourceModule": "M32"},
]
CREATE: dict[str, Any] = {
    "learnerId": ROHAN_L,
    "riskScoreId": RS1,
    "kind": "meeting",
    "title": f"  {TITLE}  ",
    "plan": PLAN,
    "ownerStaffProfileId": ARJUN_STAFF,
    "startOn": "2026-12-03",
    "reviewOn": "2026-12-17",
}


def csrf(client: TestClient, key: str | None = None) -> dict[str, str]:
    headers = {CSRF_HEADER: client.cookies.get(CSRF_COOKIE) or ""}
    return headers if key is None else {**headers, "Idempotency-Key": key}


def items(res: Any) -> list[dict[str, Any]]:
    assert res.status_code == 200, res.text
    rows: list[dict[str, Any]] = res.json()["items"]
    return rows


def ids(res: Any) -> list[str]:
    return [row["id"] for row in items(res)]


def get(client: TestClient, path: str, **params: str) -> Any:
    return client.get(API + path, params=params)


def send(client: TestClient, method: str, path: str, body: Any, key: str | None) -> Any:
    raw = body if isinstance(body, str) else json.dumps(body)
    headers = {**csrf(client, key), "Content-Type": "application/json"}
    return client.request(method, API + path, content=raw, headers=headers)


def review(client: TestClient, score: str, body: Any, key: str | None) -> Any:
    return send(client, "POST", f"risk-scores/{score}/review", body, key)


def create(client: TestClient, body: Any, key: str | None) -> Any:
    return send(client, "POST", "interventions", body, key)


def update(client: TestClient, intervention: str, body: Any, key: str | None) -> Any:
    return send(client, "PATCH", f"interventions/{intervention}", body, key)


def as_user(client: TestClient, kc: FakeKeycloak, who: dict[str, str] | None = None) -> None:
    client.cookies.clear()
    sign_in(client, kc, **(who or {}))


def run(conn: Any, sql: str, rows: list[dict[str, Any]]) -> None:
    for row in rows:
        conn.execute(text(sql), row)


def _seed_people(conn: Any) -> None:
    for pid, rpid, start in (
        ("per-m46-other", OTHER_STAFF, "2025-04-01"),
        ("per-m46-nostaff", None, None),
        ("per-m46-new", NEW_STAFF, "2026-12-03"),
        ("per-m46-later", LATER_STAFF, "2026-12-04"),
    ):
        conn.execute(
            text(
                "INSERT INTO people (id, tenant_id, legal_name, is_minor, preferred_locale, retention_state) "
                "VALUES (:p, 'ten-ls', 'M46 Person', false, 'en-IN', 'active')"
            ),
            {"p": pid},
        )
        if rpid is not None:
            conn.execute(
                text(
                    "INSERT INTO role_profiles (id, tenant_id, person_id, institution_id, campus_id, kind, status, "
                    "effective_from) SELECT :rp, tenant_id, :p, institution_id, campus_id, 'staff', 'active', "
                    "CAST(:start AS date) FROM role_profiles WHERE id = 'rp-ls-arjun-staff'"
                ),
                {"rp": rpid, "p": pid, "start": start},
            )
    conn.execute(
        text(
            "INSERT INTO roles (id, tenant_id, name, system, allowed_scope_kinds) "
            "VALUES ('role-m46-reader', 'ten-ls', 'role-m46-reader', false, ARRAY['own']::varchar[])"
        )
    )
    conn.execute(
        text(
            "INSERT INTO role_permissions (role_id, permission_code, tenant_id) "
            "VALUES ('role-m46-reader', 'm46.risk.read', 'ten-ls')"
        )
    )
    for user, who in (("usr-m46-other", OTHER), ("usr-m46-nostaff", NOSTAFF), ("usr-m46-new", NEWSTAFF)):
        _user(conn, user, who, "role-m46-reader")
    _user(conn, "usr-m46-later", LATER, "role-ls-admin")  # a manager whose staff profile starts tomorrow
    _user(conn, "usr-m46-rohan", ROHAN, "role-ls-learner", "per-ls-rohan")
    run(
        conn,
        "INSERT INTO learners (id, tenant_id, institution_id, campus_id, person_id, role_profile_id, learner_number, "
        "status, admission_date, retention_state, custom_fields) SELECT :l, tenant_id, institution_id, campus_id, "
        "person_id, id, :l, 'enrolled', '2026-01-01', 'active', '{}' FROM role_profiles WHERE id = :p",
        [
            {"l": ROHAN_L, "p": "rp-ls-rohan-learner"},
            {"l": ANAYA_L, "p": "rp-ls-anaya-learner"},
            {"l": OLIVER_L, "p": "rp-rv-oliver-learner"},
        ],
    )
    conn.execute(
        text(
            "INSERT INTO programs (id, tenant_id, institution_id, code, name, kind, active) "
            "VALUES ('m46-prog', 'ten-ls', 'ins-ls', 'M46P', 'Program', 'course', true)"
        )
    )
    run(
        conn,
        "INSERT INTO class_groups (id, tenant_id, institution_id, academic_year_id, program_id, kind, code, name) "
        "VALUES (:g, 'ten-ls', 'ins-ls', :y, 'm46-prog', 'batch', :g, 'Group')",
        [{"g": "m46-cg", "y": YEAR}, {"g": "m46-cg-2", "y": YEAR}],
    )
    run(
        conn,
        "INSERT INTO enrolments (id, tenant_id, learner_id, academic_year_id, program_id, class_group_id, roll_number, "
        "status, effective_from) VALUES (:id, 'ten-ls', :l, :y, 'm46-prog', :g, '1', 'active', '2026-01-01')",
        [{"id": "m46-en-rohan", "l": ROHAN_L, "y": YEAR, "g": "m46-cg"}, {"id": "m46-en-anaya", "l": ANAYA_L, "y": YEAR,
                                                                         "g": "m46-cg-2"}],
    )  # fmt: skip
    run(
        conn,
        "INSERT INTO course_spaces (id, tenant_id, institution_id, kind, subject_offering_id, code, title, summary, "
        "academic_year_id, staff_profile_ids, class_group_ids, status, starts_on, ends_on, self_enrol) VALUES "
        "(:id, :t, :i, 'course', NULL, 'M46C', 'Space', NULL, :y, :staff, :groups, 'published', NULL, NULL, false)",
        [
            {"id": SP1, "t": "ten-ls", "i": "ins-ls", "y": YEAR, "staff": [ARJUN_STAFF, NEW_STAFF, LATER_STAFF],
             "groups": ["m46-cg"]},
            {"id": SP_RV, "t": "ten-rv", "i": "ins-rv", "y": None, "staff": ["rp-rv-helen-staff"], "groups": []},
        ],
    )  # fmt: skip


def _user(conn: Any, user: str, who: dict[str, str], role: str, person: str | None = None) -> None:
    conn.execute(
        text(
            "INSERT INTO users (id, tenant_id, person_id, email, status, mfa_enabled, passkey_count, sso_only) "
            "VALUES (:u, 'ten-ls', :p, :e, 'active', false, 0, false)"
        ),
        {"u": user, "p": person or "per-" + user.removeprefix("usr-"), "e": who["email"]},
    )
    conn.execute(
        text(
            "INSERT INTO role_assignments (id, tenant_id, user_id, role_id, scope_kind, scope_target_id, "
            "effective_from, effective_to, granted_by) VALUES (:ra, 'ten-ls', :u, :role, 'own', NULL, "
            "'2026-01-01', NULL, 'usr-ls-priya')"
        ),
        {"ra": f"ra-{user}", "u": user, "role": role},
    )


def _seed_records(conn: Any, vault: Vault) -> None:
    cipher = FieldCipher(vault)

    def seal(field: str, plain: str, tenant: str) -> str:
        return asyncio.run(cipher.encrypt(key_name(tenant, "tenant_data"), field, plain))

    run(
        conn,
        "INSERT INTO engagement_snapshots (id, tenant_id, learner_id, course_space_id, period_start, period_end, "
        "logins, active_minutes, items_completed, submissions_on_time, submissions_late, submissions_missing, "
        "attendance_bps, average_score_bps, computed_at) VALUES (:id, :t, :l, :sp, '2026-11-01', '2026-11-30', 12, "
        "340, 9, 4, 1, 2, :att, 6400, '2026-12-01T02:00:00Z')",
        [
            {"id": ES1, "t": "ten-ls", "l": ROHAN_L, "sp": SP1, "att": 7000},
            {"id": ES2, "t": "ten-ls", "l": ROHAN_L, "sp": None, "att": None},
            {"id": ES3, "t": "ten-ls", "l": ANAYA_L, "sp": None, "att": 9500},
            {"id": ES_RV, "t": "ten-rv", "l": OLIVER_L, "sp": None, "att": 9000},
        ],
    )
    run(
        conn,
        "INSERT INTO risk_scores (id, tenant_id, learner_id, ai_generated, tier, model_version, score_bps, level, "
        "factors, computed_at, valid_until, status, reviewed_by_staff_profile_id, reviewed_at, review_note, "
        "review_key) VALUES (:id, :t, :l, true, 'balanced', 'ew-2026.11', :s, :lv, CAST(:f AS jsonb), "
        "'2026-12-01T02:00:00Z', :until, :st, :by, :at, :note, NULL)",
        [
            {"id": RS1, "t": "ten-ls", "l": ROHAN_L, "s": 7200, "lv": "high", "until": "2026-12-31T00:00:00Z",
             "st": "open", "by": None, "at": None, "note": None, "f": json.dumps(FACTORS)},
            {"id": RS2, "t": "ten-ls", "l": ROHAN_L, "s": 5000, "lv": "medium", "until": "2026-12-02T19:59:59Z",
             "st": "open", "by": None, "at": None, "note": None, "f": json.dumps(FACTORS[:1])},  # expired 1 s ago
            {"id": RS3, "t": "ten-ls", "l": ANAYA_L, "s": 2100, "lv": "low", "until": "2026-12-31T00:00:00Z",
             "st": "open", "by": None, "at": None, "note": None, "f": json.dumps(FACTORS[1:])},
            {"id": RS4, "t": "ten-ls", "l": ROHAN_L, "s": 5500, "lv": "medium", "until": "2026-12-02T20:00:00Z",
             "st": "confirmed", "by": PRIYA_STAFF, "at": "2026-12-01T05:00:00Z",
             "note": seal("risk_scores.review_note", REVIEWED_NOTE, "ten-ls"), "f": json.dumps(FACTORS)},
            {"id": RS_RV, "t": "ten-rv", "l": OLIVER_L, "s": 8000, "lv": "high", "until": "2026-12-31T00:00:00Z",
             "st": "open", "by": None, "at": None, "note": None, "f": json.dumps(FACTORS)},
        ],
    )  # fmt: skip
    run(
        conn,
        "INSERT INTO interventions (id, tenant_id, learner_id, risk_score_id, kind, title, plan, "
        "owner_staff_profile_id, created_by_staff_profile_id, status, start_on, review_on, outcome, created_at, "
        "updated_at, request_keys) VALUES (:id, :t, :l, :rs, 'tutoring', :title, :plan, :owner, :owner, :st, "
        "'2026-11-20', NULL, :outcome, '2026-11-20T05:00:00Z', '2026-11-25T05:00:00Z', '{}')",
        [
            {"id": IV1, "t": "ten-ls", "l": ROHAN_L, "rs": RS1,
             "title": seal("interventions.title", SEED_TITLE, "ten-ls"),
             "plan": seal("interventions.plan", "", "ten-ls"), "owner": ARJUN_STAFF, "st": "planned",
             "outcome": None},
            {"id": IV2, "t": "ten-ls", "l": ANAYA_L, "rs": None,
             "title": seal("interventions.title", SEED_TITLE, "ten-ls"),
             "plan": seal("interventions.plan", "", "ten-ls"), "owner": PRIYA_STAFF, "st": "completed",
             "outcome": seal("interventions.outcome", SEED_OUTCOME, "ten-ls")},
            {"id": IV_RV, "t": "ten-rv", "l": OLIVER_L, "rs": RS_RV,
             "title": seal("interventions.title", SEED_TITLE, "ten-rv"),
             "plan": seal("interventions.plan", "", "ten-rv"), "owner": "rp-rv-helen-staff", "st": "planned",
             "outcome": None},
        ],
    )  # fmt: skip


@pytest.fixture
def m46(test_db: DbUrls, client: TestClient, monkeypatch: pytest.MonkeyPatch) -> Iterator[Engine]:
    monkeypatch.setattr(m46_service, "_now", lambda: FROZEN)
    vault: Vault = cast(FastAPI, client.app).state.vault
    engine = create_engine(test_db.owner_url)
    with engine.begin() as conn:
        _seed_people(conn)
        _seed_records(conn, vault)
    try:
        yield engine
    finally:
        with engine.begin() as conn:
            for table in TABLES:
                conn.execute(text(f"DELETE FROM {table} WHERE tenant_id LIKE 'ten-%'"))  # noqa: S608
            for table, col, pat in (
                ("course_spaces", "id", "m46-%"),
                ("enrolments", "id", "m46-%"),
                ("class_groups", "id", "m46-%"),
                ("programs", "id", "m46-%"),
                ("learners", "id", "m46-%"),
                ("idempotency_keys", "user_id", "usr-m46-%"),
                ("idempotency_keys", "user_id", "usr-ls-%"),
                ("sessions", "user_id", "usr-m46-%"),
                ("role_assignments", "user_id", "usr-m46-%"),
                ("role_permissions", "role_id", "role-m46-%"),
                ("roles", "id", "role-m46-%"),
                ("users", "id", "usr-m46-%"),
                ("role_profiles", "id", "rp-m46-%"),
                ("people", "id", "per-m46-%"),
            ):
                conn.execute(text(f"DELETE FROM {table} WHERE {col} LIKE :p"), {"p": pat})  # noqa: S608
        engine.dispose()


def audits(engine: Engine, target_id: str) -> list[Any]:
    with engine.connect() as conn:
        return list(
            conn.execute(
                text("SELECT action, changes::text FROM audit_events WHERE target_id = :id ORDER BY seq"),
                {"id": target_id},
            )
        )


def forget_keys(engine: Engine, user: str) -> None:
    """End the guard's 24 h key window for `user`: later replays hit the stored keys."""
    with engine.begin() as conn:
        conn.execute(text("DELETE FROM idempotency_keys WHERE user_id = :u"), {"u": user})


@pytest.mark.usefixtures("m46")
def test_a_manager_reads_every_learner_with_filters_paging_and_expiry(
    client: TestClient, kc: FakeKeycloak, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    as_user(client, kc)  # Priya: m46.intervention.manage
    snapshots = items(get(client, "engagement"))
    assert [(s["learnerId"], s["courseSpaceId"]) for s in snapshots] == [
        (ROHAN_L, SP1),
        (ROHAN_L, None),
        (ANAYA_L, None),
    ]
    assert all(set(s) == SNAPSHOT_KEYS for s in snapshots)
    assert (snapshots[0]["attendanceBps"], snapshots[1]["attendanceBps"], snapshots[0]["periodEnd"]) == (
        7000,
        None,
        "2026-11-30",
    )
    assert len(items(get(client, "engagement", learnerId=ANAYA_L))) == 1

    scores = get(client, "risk-scores")
    assert ids(scores) == [RS1, RS3, RS4]  # RS2 expired a second ago; RS4 is valid until exactly now
    first = items(scores)[0]
    assert set(first) == SCORE_KEYS and first["factors"] == FACTORS
    assert (first["aiGenerated"], first["tier"], first["level"], first["status"]) == (True, "balanced", "high", "open")
    assert (items(scores)[2]["reviewedByStaffProfileId"], items(scores)[2]["reviewedAt"]) == (
        PRIYA_STAFF,
        "2026-12-01T05:00:00Z",
    )
    assert ids(get(client, "risk-scores", level="medium")) == [RS4]
    assert ids(get(client, "risk-scores", learnerId=ROHAN_L, level="high")) == [RS1]
    bad = get(client, "risk-scores", level="severe")
    assert bad.status_code == 400 and bad.json()["error"]["details"][0]["path"] == "level"
    paged = get(client, "risk-scores", page="2", pageSize="2").json()
    assert ([row["id"] for row in paged["items"]], paged["total"]) == ([RS4], 3)
    assert get(client, f"risk-scores/{RS1}").json() == first
    for hidden in (RS2, RS_RV, "missing"):
        assert get(client, f"risk-scores/{hidden}").status_code == 404, hidden

    interventions = items(get(client, "interventions"))
    assert [i["id"] for i in interventions] == [IV1, IV2] and set(interventions[0]) == INTERVENTION_KEYS
    assert (interventions[1]["status"], interventions[1]["outcome"]) == ("completed", "Reading level improved")
    for path in ("engagement", "risk-scores", "interventions"):
        for learner in ("missing", OLIVER_L):
            assert get(client, path, learnerId=learner).status_code == 404, (path, learner)
    assert get(client, "interventions", page="0").status_code == 400


@pytest.mark.usefixtures("m46")
def test_staff_see_only_learners_of_spaces_they_teach_and_families_get_nothing(
    client: TestClient, kc: FakeKeycloak
) -> None:
    for who in (ARJUN, NEWSTAFF):  # teachers of SP1; the new teacher starts today in Kolkata, tomorrow in UTC
        as_user(client, kc, who)
        assert [s["learnerId"] for s in items(get(client, "engagement"))] == [ROHAN_L, ROHAN_L]
        assert ids(get(client, "risk-scores")) == [RS1, RS4]
        assert ids(get(client, "interventions")) == [IV1]
        for path in ("engagement", "risk-scores", "interventions"):
            assert get(client, path, learnerId=ANAYA_L).status_code == 404, path
        assert get(client, f"risk-scores/{RS3}").status_code == 404

    for who in (OTHER, NOSTAFF, LATER):  # teaches no space; no staff profile; manages but is staff only from tomorrow
        as_user(client, kc, who)
        for path in ("engagement", "risk-scores", "interventions"):
            assert items(get(client, path)) == [], (who, path)
            assert get(client, path, learnerId=ROHAN_L).status_code == 404
        assert get(client, f"risk-scores/{RS1}").status_code == 404

    for who in (SUNITA, ROHAN):  # a guardian and the learner never get risk data (A-3)
        as_user(client, kc, who)
        for path in ("engagement", "risk-scores", f"risk-scores/{RS1}", "interventions"):
            res = get(client, path)
            assert res.status_code == 403 and res.json()["error"]["code"] == "forbidden", (who, path)


@pytest.mark.usefixtures("m46")
def test_review_a_score_order_of_checks_replay_and_audit(
    client: TestClient, kc: FakeKeycloak, m46: Engine, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    body = {"status": "dismissed", "reviewNote": f"  {NOTE}  "}
    as_user(client, kc, SUNITA)
    assert review(client, RS1, body, "k-x").status_code == 403
    as_user(client, kc, NOSTAFF)
    assert review(client, RS1, "not json", "k-ns").status_code == 403  # no staff profile
    as_user(client, kc, LATER)
    assert review(client, RS1, "not json", "k-later").status_code == 403  # staff only from tomorrow (institution)
    as_user(client, kc, ARJUN)
    for score in ("missing", RS3, RS_RV):  # unknown, a learner Arjun does not teach, another tenant
        assert review(client, score, "not json", None).status_code == 404, score
    assert review(client, RS1, "not json", None).status_code == 400
    for n, score in enumerate((RS2, RS4)):  # expired; already reviewed
        res = review(client, score, "not json", f"k-409-{n}")
        assert res.status_code == 409 and res.json()["error"]["code"] == "conflict", score
    cases: list[tuple[Any, list[str]]] = [
        ("not json", ["body"]),
        ([1], ["body"]),
        ({**body, "extra": NOTE}, ["body"]),
        ({"status": "open", "reviewNote": None}, ["status"]),
        ({"status": "confirmed"}, ["reviewNote"]),
        ({"status": "dismissed", "reviewNote": None}, ["reviewNote"]),
        ({"status": "dismissed", "reviewNote": "   "}, ["reviewNote"]),
        ({"status": "dismissed", "reviewNote": "x" * 1001}, ["reviewNote"]),
        ({"status": "confirmed", "reviewNote": 5}, ["reviewNote"]),
    ]
    for n, (bad, paths) in enumerate(cases):
        res = review(client, RS1, bad, f"k-bad-{n}")
        assert res.status_code == 422, (bad, res.text)
        details = res.json()["error"]["details"]
        assert [d["path"] for d in details] == paths, bad
        assert all(d["message"] == "Invalid early warning field" for d in details)
        assert NOTE not in res.text

    done = review(client, RS1, body, "k-review")
    assert done.status_code == 200, done.text
    row = done.json()
    assert (row["status"], row["reviewNote"], row["reviewedByStaffProfileId"], row["reviewedAt"]) == (
        "dismissed",
        NOTE,
        ARJUN_STAFF,
        "2026-12-02T20:00:00Z",
    )
    assert row["factors"] == FACTORS and row["scoreBps"] == 7200  # the prediction itself is unchanged
    with m46.connect() as conn:
        raw_note = conn.scalar(text("SELECT review_note FROM risk_scores WHERE id = :id"), {"id": RS1})
    assert isinstance(raw_note, str) and raw_note.startswith("v1:") and NOTE not in raw_note
    assert review(client, RS1, body, "k-review").json() == row  # the guard's stored response
    forget_keys(m46, "usr-ls-arjun")
    replay = review(client, RS1, {"status": "confirmed", "reviewNote": None}, "k-review")  # after the window
    assert replay.status_code == 200 and replay.json() == row
    assert review(client, RS1, body, "k-other").status_code == 409  # a new key: no longer open
    trail = audits(m46, RS1)
    assert len(trail) == 1 and trail[0][0] == "m46.risk.reviewed"
    assert '"reviewNote"' in trail[0][1] and NOTE not in trail[0][1]
    assert NOTE not in caplog.text


@pytest.mark.usefixtures("m46")
def test_create_an_intervention_order_of_checks_replay_and_audit(
    client: TestClient, kc: FakeKeycloak, m46: Engine, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    as_user(client, kc, ARJUN)  # m46.risk.read without manage
    assert create(client, CREATE, "k-arjun").status_code == 403
    as_user(client, kc, LATER)  # manages, but is staff only from tomorrow
    assert create(client, CREATE, "k-later").status_code == 403
    as_user(client, kc)
    for learner in ("missing", OLIVER_L):
        assert create(client, {**CREATE, "learnerId": learner}, None).status_code == 404, learner
    assert create(client, CREATE, None).status_code == 400
    cases: list[tuple[Any, list[str]]] = [
        ("not json", ["body"]),
        ({**CREATE, "id": "x"}, ["body"]),
        ({**CREATE, "createdByStaffProfileId": PRIYA_STAFF}, ["body"]),
        ({**CREATE, "kind": "detention"}, ["kind"]),
        ({**CREATE, "title": "  "}, ["title"]),
        ({**CREATE, "plan": "x" * 2001}, ["plan"]),
        ({k: v for k, v in CREATE.items() if k != "riskScoreId"}, ["riskScoreId"]),
        ({**CREATE, "startOn": "2026/12/03"}, ["startOn"]),
        ({**CREATE, "reviewOn": "2026-12-02"}, ["reviewOn"]),  # before startOn
        ({**CREATE, "riskScoreId": RS3}, ["riskScoreId"]),  # another learner's score
        ({**CREATE, "riskScoreId": RS2}, ["riskScoreId"]),  # expired
        ({**CREATE, "riskScoreId": "missing"}, ["riskScoreId"]),
        ({**CREATE, "ownerStaffProfileId": LATER_STAFF}, ["ownerStaffProfileId"]),  # staff from tomorrow
        ({**CREATE, "ownerStaffProfileId": "rp-ls-rohan-learner"}, ["ownerStaffProfileId"]),
        ({**CREATE, "ownerStaffProfileId": "rp-rv-helen-staff"}, ["ownerStaffProfileId"]),  # another tenant
    ]
    for n, (bad, paths) in enumerate(cases):
        res = create(client, bad, f"k-bad-{n}")
        assert res.status_code == 422, (bad, res.text)
        assert [d["path"] for d in res.json()["error"]["details"]] == paths, bad
        assert PLAN not in res.text and TITLE not in res.text

    body = {**CREATE, "ownerStaffProfileId": NEW_STAFF}  # staff from today in the institution's zone (D103)
    created = create(client, body, "k-new")
    assert created.status_code == 201, created.text
    row = created.json()
    assert set(row) == INTERVENTION_KEYS
    assert (row["title"], row["plan"], row["status"], row["outcome"], row["riskScoreId"]) == (
        TITLE,
        PLAN,
        "planned",
        None,
        RS1,
    )
    assert (row["createdByStaffProfileId"], row["ownerStaffProfileId"], row["createdAt"]) == (
        PRIYA_STAFF,
        NEW_STAFF,
        "2026-12-02T20:00:00Z",
    )
    assert create(client, body, "k-new").json() == row  # the guard's stored response (201)
    forget_keys(m46, "usr-ls-priya")
    replay = create(client, {**CREATE, "riskScoreId": None, "title": "Other"}, "k-new")
    assert replay.status_code == 200 and replay.json() == row
    free = create(client, {**CREATE, "riskScoreId": None, "reviewOn": None, "plan": "   "}, "k-free")
    assert free.status_code == 201 and free.json()["riskScoreId"] is None and free.json()["plan"] == ""
    with m46.connect() as conn:
        count = conn.scalar(text("SELECT count(*) FROM interventions WHERE learner_id = :l"), {"l": ROHAN_L})
        saved = conn.execute(text("SELECT title, plan FROM interventions WHERE id = :id"), {"id": row["id"]}).one()
        empty_plan = conn.scalar(text("SELECT plan FROM interventions WHERE id = :id"), {"id": free.json()["id"]})
    assert count == 3  # IV1, the new one and the free one: the replay added no row
    assert saved[0].startswith("v1:") and TITLE not in saved[0]
    assert saved[1].startswith("v1:") and PLAN not in saved[1]
    assert isinstance(empty_plan, str) and empty_plan.startswith("v1:")
    trail = audits(m46, row["id"])
    assert [t[0] for t in trail] == ["m46.intervention.created"]
    assert '"plan"' in trail[0][1] and PLAN not in trail[0][1] and TITLE not in trail[0][1]
    assert PLAN not in caplog.text and TITLE not in caplog.text


@pytest.mark.usefixtures("m46")
def test_update_an_intervention_order_of_checks_replay_and_closing(
    client: TestClient, kc: FakeKeycloak, m46: Engine, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    start = {"status": "in_progress", "reviewOn": "2026-12-10", "outcome": None}
    as_user(client, kc, ARJUN)
    assert update(client, IV1, start, "k-arjun").status_code == 403
    as_user(client, kc)
    for target in ("missing", IV_RV):
        assert update(client, target, "not json", None).status_code == 404, target
    assert update(client, IV1, "not json", None).status_code == 400
    res = update(client, IV2, "not json", "k-closed")
    assert res.status_code == 409 and res.json()["error"]["code"] == "conflict"
    cases: list[tuple[Any, list[str]]] = [
        ("not json", ["body"]),
        ({**start, "title": TITLE}, ["body"]),
        ({**start, "status": "paused"}, ["status"]),
        ({**start, "outcome": ""}, ["outcome"]),
        ({"status": "completed", "reviewOn": None, "outcome": None}, ["outcome"]),
        ({**start, "reviewOn": "2026-11-19"}, ["reviewOn"]),  # before the intervention's start
    ]
    for n, (bad, paths) in enumerate(cases):
        res = update(client, IV1, bad, f"k-bad-{n}")
        assert res.status_code == 422, (bad, res.text)
        assert [d["path"] for d in res.json()["error"]["details"]] == paths, bad
        assert TITLE not in res.text

    moved = update(client, IV1, start, "k-start")
    assert moved.status_code == 200, moved.text
    row = moved.json()
    assert (row["status"], row["reviewOn"], row["updatedAt"], row["createdAt"]) == (
        "in_progress",
        "2026-12-10",
        "2026-12-02T20:00:00Z",
        "2026-11-20T05:00:00Z",
    )
    forget_keys(m46, "usr-ls-priya")
    replay = update(client, IV1, {**start, "status": "cancelled"}, "k-start")
    assert replay.status_code == 200 and replay.json() == row
    closed = update(client, IV1, {"status": "completed", "reviewOn": None, "outcome": OUTCOME}, "k-close")
    assert closed.status_code == 200 and closed.json()["outcome"] == OUTCOME
    with m46.connect() as conn:
        raw_outcome = conn.scalar(text("SELECT outcome FROM interventions WHERE id = :id"), {"id": IV1})
    assert isinstance(raw_outcome, str) and raw_outcome.startswith("v1:") and OUTCOME not in raw_outcome
    assert update(client, IV1, start, "k-again").status_code == 409
    trail = audits(m46, IV1)
    assert [t[0] for t in trail] == ["m46.intervention.updated", "m46.intervention.updated"]
    assert all(OUTCOME not in t[1] for t in trail) and OUTCOME not in caplog.text


@pytest.mark.usefixtures("m46")
def test_module_switch_blocks_all_routes_before_the_body(client: TestClient, kc: FakeKeycloak, m46: Engine) -> None:
    as_user(client, kc)
    switch = text("UPDATE entitlements SET enabled = :on WHERE tenant_id = 'ten-ls' AND module_id = 'M46'")
    with m46.begin() as conn:
        conn.execute(switch, {"on": False})
    try:
        for path in ("engagement", "risk-scores", f"risk-scores/{RS1}", "interventions"):
            res = get(client, path)
            assert res.status_code == 403 and res.json()["error"]["code"] == "module_disabled", path
        for res in (
            review(client, RS1, "not json", "k-off"),
            create(client, "not json", "k-off2"),
            update(client, IV1, "not json", "k-off3"),
        ):
            assert res.status_code == 403 and res.json()["error"]["code"] == "module_disabled"
    finally:
        with m46.begin() as conn:
            conn.execute(switch, {"on": True})


@pytest.mark.usefixtures("m46")
def test_db_checks_grants_and_isolation(m46: Engine, test_db: DbUrls) -> None:
    def factors(rows: list[dict[str, Any]]) -> tuple[str, dict[str, str]]:
        return "UPDATE risk_scores SET factors = CAST(:f AS jsonb) WHERE id = 'm46-rs1'", {"f": json.dumps(rows)}

    health = {"code": "low_engagement", "weightBps": 100, "detail": "Clinic visits", "sourceModule": "M61"}
    for sql in (
        factors([]),
        factors([*FACTORS, health]),  # a health source (M61) is never a factor
        factors([FACTORS[1], FACTORS[0]]),  # not sorted by weight
        factors([FACTORS[0], {**FACTORS[0], "weightBps": 100}]),  # a code twice
        factors([{**FACTORS[0], "weightBps": 9000}, {**FACTORS[1], "weightBps": 2000}]),  # more than 10000
        factors([{**FACTORS[0], "extra": 1}]),
        factors([{**FACTORS[0], "detail": " padded "}]),
        factors([{**FACTORS[0], "weightBps": "4000"}]),
        factors([{**f, "code": c} for f, c in zip([FACTORS[0]] * 9, range(9), strict=True)]),
        "UPDATE risk_scores SET ai_generated = false WHERE id = 'm46-rs1'",
        "UPDATE risk_scores SET status = 'dismissed' WHERE id = 'm46-rs1'",  # no reviewer
        "UPDATE risk_scores SET valid_until = computed_at WHERE id = 'm46-rs1'",
        "UPDATE risk_scores SET review_note = NULL, status = 'dismissed' WHERE id = 'm46-rs4'",
        "UPDATE risk_scores SET review_note = 'plain note' WHERE id = 'm46-rs4'",
        "UPDATE risk_scores SET reviewed_at = '2026-11-30T00:00:00Z' WHERE id = 'm46-rs4'",  # before computed
        "UPDATE risk_scores SET learner_id = 'm46-l-oliver' WHERE id = 'm46-rs1'",  # another tenant's learner
        "UPDATE interventions SET risk_score_id = 'm46-rs3' WHERE id = 'm46-iv1'",  # another learner's score
        "UPDATE interventions SET title = 'plain title' WHERE id = 'm46-iv1'",
        "UPDATE interventions SET plan = 'plain plan' WHERE id = 'm46-iv1'",
        "UPDATE interventions SET outcome = 'plain outcome' WHERE id = 'm46-iv2'",
        "UPDATE interventions SET outcome = NULL WHERE id = 'm46-iv2'",  # completed without an outcome
        "UPDATE interventions SET review_on = '2026-11-01' WHERE id = 'm46-iv1'",
        "UPDATE interventions SET updated_at = '2026-11-01T00:00:00Z' WHERE id = 'm46-iv1'",
        "UPDATE interventions SET request_keys = array_fill('k'::text, ARRAY[51]) WHERE id = 'm46-iv1'",
        "UPDATE engagement_snapshots SET logins = -1 WHERE id = 'm46-es1'",
        "UPDATE engagement_snapshots SET average_score_bps = 10001 WHERE id = 'm46-es1'",
        "UPDATE engagement_snapshots SET period_end = '2026-10-01' WHERE id = 'm46-es1'",
        "UPDATE engagement_snapshots SET learner_id = 'm46-l-rohan' WHERE id = 'm46-es3'",  # same period, both null
    ):
        statement, params = sql if isinstance(sql, tuple) else (sql, {})
        with pytest.raises(IntegrityError), m46.begin() as conn:
            conn.execute(text(statement), params)

    app = create_engine(test_db.app_url)
    try:
        for sql in (
            "UPDATE risk_scores SET factors = '[]' WHERE id = 'm46-rs1'",
            "UPDATE risk_scores SET score_bps = 0 WHERE id = 'm46-rs1'",
            "INSERT INTO risk_scores SELECT * FROM risk_scores WHERE id = 'm46-rs1'",
            "UPDATE engagement_snapshots SET logins = 0 WHERE id = 'm46-es1'",
            "DELETE FROM risk_scores WHERE id = 'm46-rs2'",
            "DELETE FROM interventions WHERE id = 'm46-iv1'",
        ):
            with pytest.raises(DBAPIError, match="permission denied"), app.begin() as conn:
                conn.execute(text("SELECT set_config('app.tenant_id', 'ten-ls', true)"))
                conn.execute(text(sql))
        with app.begin() as conn:  # RLS: another tenant's rows are invisible to the app role
            conn.execute(text("SELECT set_config('app.tenant_id', 'ten-ls', true)"))
            for table in TABLES:
                count = conn.scalar(text(f"SELECT count(*) FROM {table} WHERE tenant_id = 'ten-rv'"))  # noqa: S608
                assert count == 0, table
    finally:
        app.dispose()

    with m46.connect() as conn:
        for name in TABLES:
            privileges = conn.execute(
                text(
                    "SELECT has_table_privilege('nexus_app', :n, 'SELECT'), has_table_privilege('nexus_app', :n, "
                    "'INSERT'), has_table_privilege('nexus_app', :n, 'UPDATE'), "
                    "has_table_privilege('nexus_app', :n, 'DELETE')"
                ),
                {"n": name},
            ).one()
            writable = name == "interventions"
            assert tuple(privileges) == (True, writable, writable, False), name
        columns = conn.execute(
            text(
                "SELECT column_name FROM information_schema.column_privileges WHERE grantee = 'nexus_app' "
                "AND table_name = 'risk_scores' AND privilege_type = 'UPDATE' ORDER BY column_name"
            )
        ).scalars()
        assert list(columns) == ["review_key", "review_note", "reviewed_at", "reviewed_by_staff_profile_id", "status"]


def test_reads_unseal_columns_and_audit_sensitive_pages(
    client: TestClient, kc: FakeKeycloak, m46: Engine, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    for pair in SEALED_COLS:
        assert ENCRYPTED_COLUMNS[pair].purpose == "tenant_data"
        assert ENCRYPTED_COLUMNS[pair].field == ".".join(pair)
    with m46.connect() as conn:
        for table, column in SEALED_COLS:
            values = conn.scalars(text(f"SELECT {column} FROM {table} WHERE {column} IS NOT NULL")).all()  # noqa: S608
            assert values and all(v.startswith("v1:") for v in values), (table, column)
            for plain in (REVIEWED_NOTE, SEED_TITLE, SEED_OUTCOME):
                assert all(plain not in v for v in values)

    as_user(client, kc)
    with m46.connect() as conn:
        before_score = int(
            conn.scalar(text("SELECT count(*) FROM audit_events WHERE action = 'm46.riskScore.sensitiveRead'")) or 0
        )
        before_itv = int(
            conn.scalar(text("SELECT count(*) FROM audit_events WHERE action = 'm46.intervention.sensitiveRead'")) or 0
        )
    assert items(get(client, "risk-scores"))[2]["reviewNote"] == REVIEWED_NOTE
    assert items(get(client, "risk-scores", learnerId=ROHAN_L))[1]["reviewNote"] == REVIEWED_NOTE
    assert get(client, f"risk-scores/{RS4}").json()["reviewNote"] == REVIEWED_NOTE
    assert items(get(client, "risk-scores", level="high"))[0]["reviewNote"] is None  # no note returned: no audit
    assert get(client, f"risk-scores/{RS1}").json()["reviewNote"] is None  # no note returned: no audit
    assert items(get(client, "risk-scores", page="3", pageSize="2")) == []
    assert [(i["title"], i["plan"], i["outcome"]) for i in items(get(client, "interventions"))] == [
        (SEED_TITLE, "", None),
        (SEED_TITLE, "", SEED_OUTCOME),
    ]
    assert items(get(client, "interventions", learnerId=ROHAN_L))[0]["title"] == SEED_TITLE
    assert items(get(client, "interventions", page="3", pageSize="2")) == []

    as_user(client, kc, SUNITA)  # denied role gets nothing and writes no audit
    for path in ("risk-scores", f"risk-scores/{RS4}", "interventions"):
        denied = get(client, path)
        assert denied.status_code == 403
        for plain in (REVIEWED_NOTE, SEED_TITLE, SEED_OUTCOME):
            assert plain not in denied.text

    with m46.connect() as conn:
        score_events = conn.execute(
            text(
                "SELECT target_type, target_id, changes::text FROM audit_events "
                "WHERE action = 'm46.riskScore.sensitiveRead' ORDER BY seq"
            )
        ).all()[before_score:]
        itv_events = conn.execute(
            text(
                "SELECT target_type, target_id, changes::text FROM audit_events "
                "WHERE action = 'm46.intervention.sensitiveRead' ORDER BY seq"
            )
        ).all()[before_itv:]
    assert [tuple(r) for r in score_events] == [
        ("riskScore", "riskScoreList", "[]"),
        ("riskScore", ROHAN_L, "[]"),
        ("riskScore", RS4, "[]"),
    ]
    assert [tuple(r) for r in itv_events] == [
        ("intervention", "interventionList", "[]"),
        ("intervention", ROHAN_L, "[]"),
    ]
    for plain in (REVIEWED_NOTE, SEED_TITLE, SEED_OUTCOME):
        assert plain not in caplog.text


@pytest.mark.usefixtures("m46")
def test_destroyed_key_blocks_sealed_reads_and_writes(client: TestClient, kc: FakeKeycloak) -> None:
    as_user(client, kc)
    vault: FakeVault = cast(FastAPI, client.app).state.vault
    data_key = key_name("ten-ls", "tenant_data")
    asyncio.run(vault.destroy(data_key))
    cast(FastAPI, client.app).state.field_cipher.forget(data_key)
    for path in ("risk-scores", f"risk-scores/{RS4}", "interventions"):
        res = get(client, path)
        assert res.status_code == 500 and res.json()["error"]["code"] == "internal", path
        for plain in (REVIEWED_NOTE, SEED_TITLE, SEED_OUTCOME):
            assert plain not in res.text
    for res in (
        review(client, RS1, {"status": "dismissed", "reviewNote": NOTE}, "k-destroyed-rev"),
        create(client, CREATE, "k-destroyed-crt"),
        update(client, IV1, {"status": "completed", "reviewOn": None, "outcome": OUTCOME}, "k-destroyed-upd"),
    ):
        assert res.status_code == 500 and res.json()["error"]["code"] == "internal"
        for plain in (NOTE, TITLE, PLAN, OUTCOME):
            assert plain not in res.text


def test_seal_migration_refuses_existing_plaintext(m46: Engine) -> None:
    migration = import_module("migrations.versions.0071_seal_early_warning_media")
    with m46.connect() as conn, conn.begin() as txn, Operations.context(MigrationContext.configure(conn)):
        migration.downgrade()
        for table, column, row_id in (
            ("risk_scores", "review_note", RS4),
            ("interventions", "title", IV1),
            ("interventions", "plan", IV1),
            ("interventions", "outcome", IV2),
        ):
            with conn.begin_nested() as sp:
                conn.execute(text(f"UPDATE {table} SET {column} = 'Plain fixture' WHERE id = :id"), {"id": row_id})  # noqa: S608
                with (
                    pytest.raises(DBAPIError, match=rf"Plaintext in {table}\.{column}.*nexus-seed --clear"),
                    conn.begin_nested(),
                ):
                    migration.upgrade()
                sp.rollback()
        txn.rollback()


def test_models_match_the_migration_with_forced_rls(test_db: DbUrls) -> None:
    engine = create_engine(test_db.owner_url)
    try:
        with engine.connect() as conn:
            inspector = inspect(conn)
            for model in (EngagementSnapshot, RiskScore, Intervention):
                name = str(model.__tablename__)
                table = Base.metadata.tables[name]
                cols = {
                    c["name"]: (c["type"].compile(dialect=conn.dialect), c["nullable"])
                    for c in inspector.get_columns(name)
                }
                assert cols == {c.name: (str(c.type.compile(dialect=conn.dialect)), c.nullable) for c in table.columns}
                assert {tuple(u["column_names"]) for u in inspector.get_unique_constraints(name)} == {
                    tuple(c.name for c in u.columns) for u in table.constraints if isinstance(u, UniqueConstraint)
                }
                assert {c["name"] for c in inspector.get_check_constraints(name)} == {
                    str(c.name) for c in table.constraints if c.__class__.__name__ == "CheckConstraint"
                }
                assert len(inspector.get_foreign_keys(name)) == len(table.foreign_key_constraints), name
                pk = inspector.get_pk_constraint(name)["constrained_columns"]
                assert pk == [c.name for c in table.primary_key.columns], name
                rls = conn.execute(
                    text("SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE oid = to_regclass(:n)"),
                    {"n": name},
                ).one()
                assert tuple(rls) == (True, True)
                policy = conn.scalar(text("SELECT policyname FROM pg_policies WHERE tablename = :n"), {"n": name})
                assert policy == "tenant_isolation"
    finally:
        engine.dispose()
