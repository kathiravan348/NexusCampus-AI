"""M35 on the real database: mastery, learning paths, tutor settings (read and save with replays, AI switch and
source checks) and transcripts, visibility per role, module switch, tenant isolation, a minor's consent enforced by
the database, grants and no message text in logs or audit (NEX-286)."""

import asyncio
import json
import logging
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from importlib import import_module
from typing import Any, cast

import pytest
from alembic.migration import MigrationContext
from alembic.operations import Operations
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import Engine, UniqueConstraint, create_engine, inspect, text
from sqlalchemy.exc import DBAPIError, IntegrityError

from nexus.agent.tenant_export import ENCRYPTED_COLUMNS
from nexus.core.fieldcrypto import FieldCipher
from nexus.core.models import Base
from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from nexus.core.vault import FakeVault, Vault, key_name
from nexus.modules.m35.models import LearningPath, MasteryRecord, TutorMessage, TutorSession, TutorSettings
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.fake_keycloak import FakeKeycloak

API = "/api/v1/"
YEAR = "cal-ls-2026"
TEACHER = {"email": "teacher.m35@littlesteps.example.edu", "sub": "kc-teacher-m35"}
NOSTAFF = {"email": "nostaff.m35@littlesteps.example.edu", "sub": "kc-nostaff-m35"}
ROHAN = {"email": "rohan.m35@littlesteps.example.edu", "sub": "kc-rohan-m35"}
PEER = {"email": "peer.m35@littlesteps.example.edu", "sub": "kc-peer-m35"}
GUARDIAN = {"email": "sunita.rao@family.test", "sub": "kc-sunita"}
L_ROHAN, L_PEER, L_OUT, L_RV = "m35-l-rohan", "m35-l-peer", "m35-l-out", "m35-l-rv"
SP_A, SP_B, SP_RV = "m35-sp-a", "m35-sp-b", "m35-sp-rv"
O1, O2, O_RV = "m35-o-1", "m35-o-2", "m35-o-rv"
LP_ROHAN, LP_OUT, LP_RV = "m35-lp-rohan", "m35-lp-out", "m35-lp-rv"
TS_OPEN, TS_PRIV, TS_FLAG, TS_B, TS_RV = "m35-ts-open", "m35-ts-priv", "m35-ts-flag", "m35-ts-b", "m35-ts-rv"
C_PUB, C_DRAFT, C_RV = "m35-c-pub", "m35-c-draft", "m35-c-rv"
LEARNER_TEXT = "SECRET_TUTOR my home address is"
TUTOR_TEXT = "Try the first step."
BLOCKED_TEXT = "I can't help with that here."
VALID_CIPHER = "v1:1:YWJj:ZGVm"
TEACHER_STAFF = "rp-m35-teacher-staff"
MASTERY_KEYS = {
    "tenantId",
    "learnerId",
    "outcomeId",
    "level",
    "scoreBps",
    "evidenceCount",
    "lastEvidenceAt",
    "updatedAt",
}
PATH_KEYS = {
    "id",
    "tenantId",
    "learnerId",
    "courseSpaceId",
    "source",
    "assignedByStaffProfileId",
    "status",
    "steps",
    "createdAt",
    "updatedAt",
}
SETTINGS_KEYS = {
    "tenantId",
    "courseSpaceId",
    "enabled",
    "mode",
    "audience",
    "sourceContentIds",
    "dailyMessageLimit",
    "transcriptsVisibleToStaff",
    "updatedByStaffProfileId",
    "updatedAt",
}
SESSION_KEYS = {
    "id",
    "tenantId",
    "learnerId",
    "courseSpaceId",
    "learnerIsMinor",
    "consentId",
    "status",
    "startedAt",
    "endedAt",
    "messageCount",
    "transcriptsVisibleToStaff",
    "flaggedForReview",
}
LEARNER_MSG_KEYS = {"id", "tenantId", "sessionId", "createdAt", "role", "text"}
TUTOR_MSG_KEYS = LEARNER_MSG_KEYS | {
    "aiGenerated",
    "tier",
    "sources",
    "locale",
    "blocked",
    "safetyCategory",
    "feedback",
}
TABLES = ("mastery_records", "learning_paths", "tutor_settings", "tutor_sessions", "tutor_messages")
VALID: dict[str, Any] = {
    "enabled": False,
    "mode": "hints_only",
    "audience": "teens",
    "sourceContentIds": [C_PUB],
    "dailyMessageLimit": 20,
    "transcriptsVisibleToStaff": True,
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


def pairs(res: Any) -> list[tuple[str, str]]:
    return [(row["learnerId"], row["outcomeId"]) for row in items(res)]


def put(client: TestClient, space: str, body: Any, key: str | None) -> Any:
    raw = body if isinstance(body, str) else json.dumps(body)
    headers = {**csrf(client, key), "Content-Type": "application/json"}
    return client.put(API + f"course-spaces/{space}/tutor", content=raw, headers=headers)


def as_user(client: TestClient, kc: FakeKeycloak, who: dict[str, str] | None = None) -> None:
    client.cookies.clear()
    sign_in(client, kc, **(who or {}))


def run(conn: Any, sql: str, rows: list[dict[str, Any]]) -> None:
    for row in rows:
        conn.execute(text(sql), row)


def _seed_people(conn: Any) -> list[str]:
    added = list(
        conn.execute(
            text(
                "INSERT INTO entitlements (tenant_id, module_id, enabled, source, expires_at) "
                "SELECT t, 'M35', true, 'plan', NULL FROM unnest(ARRAY['ten-ls', 'ten-rv']) AS t "
                "ON CONFLICT (tenant_id, module_id) DO NOTHING RETURNING tenant_id"
            )
        ).scalars()
    )
    conn.execute(
        text(
            "INSERT INTO programs (id, tenant_id, institution_id, code, name, kind, active) "
            "VALUES ('m35-prog', 'ten-ls', 'ins-ls', 'M35P', 'Program', 'course', true)"
        )
    )
    run(
        conn,
        "INSERT INTO class_groups (id, tenant_id, institution_id, academic_year_id, program_id, kind, code, name) "
        "VALUES (:g, 'ten-ls', 'ins-ls', :y, 'm35-prog', 'batch', :g, 'Group')",
        [{"g": g, "y": YEAR} for g in ("m35-cg", "m35-cg-2")],
    )
    for pid, rpid, kind in (
        ("per-m35-teacher", TEACHER_STAFF, "staff"),
        ("per-m35-nostaff", None, None),
        ("per-m35-peer", "rp-m35-peer-learner", "learner"),
        ("per-m35-out", "rp-m35-out-learner", "learner"),
    ):
        conn.execute(
            text(
                "INSERT INTO people (id, tenant_id, legal_name, is_minor, preferred_locale, retention_state) "
                "VALUES (:p, 'ten-ls', 'M35 Person', false, 'en-IN', 'active')"
            ),
            {"p": pid},
        )
        if rpid is not None:
            conn.execute(
                text(
                    "INSERT INTO role_profiles (id, tenant_id, person_id, institution_id, campus_id, kind, status, "
                    "effective_from) SELECT :rp, tenant_id, :p, institution_id, campus_id, :k, 'active', "
                    "'2026-01-01' FROM role_profiles WHERE id = 'rp-ls-arjun-staff'"
                ),
                {"rp": rpid, "p": pid, "k": kind},
            )
    for role_id, perms in (
        ("role-m35-teacher", ("m35.mastery.read", "m35.transcript.read")),
        ("role-m35-manage", ("m35.tutor.manage", "m35.mastery.read", "m35.transcript.read")),
        ("role-m35-learner", ("m35.mastery.read",)),
    ):
        conn.execute(
            text(
                "INSERT INTO roles (id, tenant_id, name, system, allowed_scope_kinds) "
                "VALUES (:r, 'ten-ls', :r, false, ARRAY['own']::varchar[])"
            ),
            {"r": role_id},
        )
        run(
            conn,
            "INSERT INTO role_permissions (role_id, permission_code, tenant_id) VALUES (:r, :p, 'ten-ls')",
            [{"r": role_id, "p": perm} for perm in perms],
        )
    for uid, pid, email, role_id in (
        ("usr-m35-teacher", "per-m35-teacher", TEACHER["email"], "role-m35-teacher"),
        ("usr-m35-nostaff", "per-m35-nostaff", NOSTAFF["email"], "role-m35-manage"),
        ("usr-m35-rohan", "per-ls-rohan", ROHAN["email"], "role-m35-learner"),
        ("usr-m35-peer", "per-m35-peer", PEER["email"], "role-m35-learner"),
    ):
        conn.execute(
            text(
                "INSERT INTO users (id, tenant_id, person_id, email, status, mfa_enabled, passkey_count, sso_only) "
                "VALUES (:u, 'ten-ls', :p, :e, 'active', false, 0, false)"
            ),
            {"u": uid, "p": pid, "e": email},
        )
        conn.execute(
            text(
                "INSERT INTO role_assignments (id, tenant_id, user_id, role_id, scope_kind, scope_target_id, "
                "effective_from, effective_to, granted_by) VALUES (:ra, 'ten-ls', :u, :role, 'own', NULL, "
                "'2026-01-01', NULL, 'usr-ls-priya')"
            ),
            {"ra": f"ra-{uid}", "u": uid, "role": role_id},
        )
    for lid, rpid, tenant, ins, group in (
        (L_ROHAN, "rp-ls-rohan-learner", "ten-ls", "ins-ls", "m35-cg"),
        (L_PEER, "rp-m35-peer-learner", "ten-ls", "ins-ls", "m35-cg"),
        (L_OUT, "rp-m35-out-learner", "ten-ls", "ins-ls", "m35-cg-2"),
        (L_RV, "rp-rv-oliver-learner", "ten-rv", "ins-rv", None),
    ):
        conn.execute(
            text(
                "INSERT INTO learners (id, tenant_id, institution_id, campus_id, person_id, role_profile_id, "
                "learner_number, status, admission_date, retention_state, custom_fields) SELECT :id, :t, :i, "
                "campus_id, person_id, id, :id, 'enrolled', '2026-01-01', 'active', '{}' "
                "FROM role_profiles WHERE id = :p"
            ),
            {"id": lid, "t": tenant, "i": ins, "p": rpid},
        )
        if group is not None:
            conn.execute(
                text(
                    "INSERT INTO enrolments (id, tenant_id, learner_id, academic_year_id, program_id, class_group_id, "
                    "roll_number, status, effective_from) VALUES (:id, 'ten-ls', :l, :y, 'm35-prog', :g, '1', "
                    "'active', '2026-01-01')"
                ),
                {"id": f"{lid}-en", "l": lid, "y": YEAR, "g": group},
            )
    return added


def _seed_learning(conn: Any) -> None:
    run(
        conn,
        "INSERT INTO course_spaces (id, tenant_id, institution_id, kind, subject_offering_id, code, title, summary, "
        "academic_year_id, staff_profile_ids, class_group_ids, status, starts_on, ends_on, self_enrol) VALUES "
        "(:id, :t, :i, 'course', NULL, 'M35C', 'Space', NULL, :y, :staff, :groups, 'published', NULL, NULL, false)",
        [
            {"id": SP_A, "t": "ten-ls", "i": "ins-ls", "y": YEAR, "staff": [TEACHER_STAFF], "groups": ["m35-cg"]},
            {
                "id": SP_B,
                "t": "ten-ls",
                "i": "ins-ls",
                "y": YEAR,
                "staff": ["rp-ls-priya-staff"],
                "groups": ["m35-cg-2"],
            },
            {"id": SP_RV, "t": "ten-rv", "i": "ins-rv", "y": None, "staff": ["rp-rv-helen-staff"], "groups": []},
        ],
    )
    for fw, tenant, outcomes in (("m35-fw", "ten-ls", (O1, O2)), ("m35-fw-rv", "ten-rv", (O_RV,))):
        conn.execute(
            text(
                "INSERT INTO outcome_frameworks (id, tenant_id, institution_id, code, name, kind, source, "
                "case_document_uri, version, active) VALUES (:fw, :t, NULL, 'M35F', 'FW', 'skills', 'local', "
                "NULL, '1', true)"
            ),
            {"fw": fw, "t": tenant},
        )
        run(
            conn,
            'INSERT INTO outcomes (id, tenant_id, framework_id, parent_id, code, statement, "order", case_item_id, '
            "subject_ids, year_level_ids) VALUES (:o, :t, :fw, NULL, :o, 'Goal', 1, NULL, '{}', '{}')",
            [{"o": o, "t": tenant, "fw": fw} for o in outcomes],
        )
    run(
        conn,
        'INSERT INTO course_modules (id, tenant_id, course_space_id, title, "order", unlock_on, '
        "prerequisite_module_ids, outcome_ids) VALUES (:id, 'ten-ls', :s, 'Module', 1, NULL, '{}', :o)",
        [{"id": "m35-mod-a", "s": SP_A, "o": [O1]}, {"id": "m35-mod-b", "s": SP_B, "o": [O2]}],
    )
    now = datetime.now(UTC)
    run(
        conn,
        "INSERT INTO mastery_records (tenant_id, learner_id, outcome_id, level, score_bps, evidence_count, "
        "last_evidence_at, updated_at) VALUES (:t, :l, :o, :lv, :s, :n, :at, :up)",
        [
            {"t": t, "l": lid, "o": o, "lv": lv, "s": s, "n": n, "at": now if n else None, "up": now}
            for t, lid, o, lv, s, n in (
                ("ten-ls", L_ROHAN, O1, "developing", 5500, 3),
                ("ten-ls", L_ROHAN, O2, "not_started", 0, 0),
                ("ten-ls", L_PEER, O1, "secure", 8000, 5),
                ("ten-ls", L_OUT, O2, "emerging", 2000, 1),
                ("ten-rv", L_RV, O_RV, "mastered", 9500, 9),
            )
        ],
    )
    step = [{"id": "st-1", "order": 1, "kind": "content", "refId": C_PUB, "outcomeId": O1, "status": "available",
             "reason": "Revise the basics first"}]  # fmt: skip
    run(
        conn,
        "INSERT INTO learning_paths (id, tenant_id, learner_id, course_space_id, source, "
        "assigned_by_staff_profile_id, status, steps, created_at, updated_at) VALUES "
        "(:id, :t, :l, :s, :src, :by, 'active', CAST(:steps AS jsonb), :at, :at)",
        [
            {**row, "steps": json.dumps(step), "at": now}
            for row in (
                {"id": LP_ROHAN, "t": "ten-ls", "l": L_ROHAN, "s": SP_A, "src": "teacher", "by": TEACHER_STAFF},
                {"id": LP_OUT, "t": "ten-ls", "l": L_OUT, "s": SP_B, "src": "adaptive", "by": None},
                {"id": LP_RV, "t": "ten-rv", "l": L_RV, "s": SP_RV, "src": "adaptive", "by": None},
            )
        ],
    )


def _seal_text(vault: Vault, tenant_id: str, value: str) -> str:
    return asyncio.run(FieldCipher(vault).encrypt(key_name(tenant_id, "tenant_data"), "tutor_messages.text", value))


def _seed_tutor(conn: Any, vault: Vault) -> None:
    ok_ac = json.dumps({"checkedAt": "2026-11-30T10:00:00Z", "issues": []})
    blocks = json.dumps([{"type": "text", "markdown": "# Lesson"}])
    run(
        conn,
        "INSERT INTO content_items (id, tenant_id, institution_id, kind, title, language, outcome_ids, status, "
        "version, blocks, asset_id, text_track_asset_ids, package, duration_seconds, ai_assisted, accessibility, "
        "created_by_profile_id) VALUES (:id, :t, :i, 'lesson', 'Lesson', 'en-IN', '{}', :st, 1, "
        "CAST(:b AS jsonb), NULL, '{}', NULL, NULL, false, CAST(:ac AS jsonb), :pr)",
        [
            {"id": C_PUB, "t": "ten-ls", "i": "ins-ls", "st": "published", "b": blocks, "ac": ok_ac,
             "pr": "rp-ls-arjun-staff"},
            {"id": C_DRAFT, "t": "ten-ls", "i": "ins-ls", "st": "draft", "b": blocks, "ac": None,
             "pr": "rp-ls-arjun-staff"},
            {"id": C_RV, "t": "ten-rv", "i": "ins-rv", "st": "published", "b": blocks, "ac": ok_ac,
             "pr": "rp-rv-helen-staff"},
        ],
    )  # fmt: skip
    now = datetime.now(UTC)
    conn.execute(
        text(
            "INSERT INTO tutor_settings (tenant_id, course_space_id, enabled, mode, audience, source_content_ids, "
            "daily_message_limit, transcripts_visible_to_staff, updated_by_staff_profile_id, updated_at, "
            "request_key) VALUES ('ten-ls', :s, false, 'explain', 'teens', :src, 30, true, 'rp-ls-priya-staff', "
            ":at, NULL)"
        ),
        {"s": SP_A, "src": [C_PUB], "at": now},
    )
    run(
        conn,
        "INSERT INTO consents (id, tenant_id, person_id, purpose, status, given_by_person_id, method, recorded_at, "
        "withdrawn_at) SELECT :id, :t, person_id, 'ai_features', 'granted', NULL, 'in_app', now(), NULL "
        "FROM learners WHERE id = :l",
        [{"id": "m35-consent", "t": "ten-ls", "l": L_ROHAN}, {"id": "m35-consent-rv", "t": "ten-rv", "l": L_RV}],
    )
    started = now - timedelta(hours=1)
    run(
        conn,
        "INSERT INTO tutor_sessions (id, tenant_id, learner_id, course_space_id, learner_is_minor, consent_id, "
        "status, started_at, ended_at, message_count, transcripts_visible_to_staff, flagged_for_review) VALUES "
        "(:id, :t, :l, :s, :minor, :c, 'closed', :st, :end, 2, :vis, :flag)",
        [
            {"id": sid, "t": t, "l": lid, "s": sp, "minor": c is not None, "c": c, "vis": vis, "flag": flag,
             "st": started, "end": started + timedelta(minutes=20)}
            for sid, t, lid, sp, c, vis, flag in (
                (TS_OPEN, "ten-ls", L_ROHAN, SP_A, "m35-consent", True, False),
                (TS_PRIV, "ten-ls", L_PEER, SP_A, None, False, False),
                (TS_FLAG, "ten-ls", L_PEER, SP_A, None, False, True),
                (TS_B, "ten-ls", L_OUT, SP_B, None, True, False),
                (TS_RV, "ten-rv", L_RV, SP_RV, "m35-consent-rv", True, False),
            )
        ],
    )  # fmt: skip
    source = json.dumps([{"moduleId": "M31", "recordType": "contentItem", "recordId": C_PUB, "label": "Lesson"}])
    tutor_sql = (
        "INSERT INTO tutor_messages (id, tenant_id, session_id, role, text, ai_generated, tier, sources, locale, "
        "blocked, safety_category, feedback, created_at) VALUES (:id, 'ten-ls', :s, :role, :txt, :ai, :tier, "
        "CAST(:src AS jsonb), :loc, :blocked, :cat, NULL, :at)"
    )
    learner = {"ai": None, "tier": None, "src": None, "loc": None, "blocked": None, "cat": None, "role": "learner"}
    tutor = {"ai": True, "tier": "fast", "loc": "en-IN", "role": "tutor"}
    run(
        conn,
        tutor_sql,
        [
            {**learner, "id": "m35-m-1", "s": TS_OPEN, "txt": _seal_text(vault, "ten-ls", LEARNER_TEXT), "at": started},
            {**tutor, "id": "m35-m-2", "s": TS_OPEN, "txt": _seal_text(vault, "ten-ls", TUTOR_TEXT), "src": source,
             "blocked": False, "cat": None, "at": started + timedelta(minutes=1)},
            {**learner, "id": "m35-m-3", "s": TS_PRIV, "txt": _seal_text(vault, "ten-ls", LEARNER_TEXT), "at": started},
            {**learner, "id": "m35-m-4", "s": TS_FLAG, "txt": _seal_text(vault, "ten-ls", LEARNER_TEXT), "at": started},
            {**tutor, "id": "m35-m-5", "s": TS_FLAG, "txt": _seal_text(vault, "ten-ls", BLOCKED_TEXT), "src": "[]",
             "blocked": True, "cat": "self_harm", "at": started + timedelta(minutes=1)},
        ],
    )  # fmt: skip


@pytest.fixture
def m35(test_db: DbUrls, client: TestClient) -> Iterator[Engine]:
    vault: Vault = cast(FastAPI, client.app).state.vault
    engine = create_engine(test_db.owner_url)
    with engine.begin() as conn:
        added = _seed_people(conn)
        _seed_learning(conn)
        _seed_tutor(conn, vault)
    try:
        yield engine
    finally:
        with engine.begin() as conn:
            for table, col, pat in (
                ("tutor_messages", "id", "m35-%"),
                ("tutor_sessions", "id", "m35-%"),
                ("tutor_settings", "course_space_id", "m35-%"),
                ("consents", "id", "m35-%"),
                ("learning_paths", "id", "m35-%"),
                ("mastery_records", "learner_id", "m35-%"),
                ("content_items", "id", "m35-%"),
                ("course_modules", "id", "m35-%"),
                ("course_spaces", "id", "m35-%"),
                ("outcomes", "id", "m35-%"),
                ("outcome_frameworks", "id", "m35-%"),
                ("enrolments", "id", "m35-%"),
                ("learners", "id", "m35-%"),
                ("class_groups", "id", "m35-%"),
                ("programs", "id", "m35-%"),
                ("idempotency_keys", "user_id", "usr-m35-%"),
                ("idempotency_keys", "user_id", "usr-ls-priya"),
                ("sessions", "user_id", "usr-m35-%"),
                ("role_assignments", "user_id", "usr-m35-%"),
                ("role_permissions", "role_id", "role-m35-%"),
                ("roles", "id", "role-m35-%"),
                ("users", "id", "usr-m35-%"),
                ("role_profiles", "id", "rp-m35-%"),
                ("people", "id", "per-m35-%"),
            ):
                conn.execute(text(f"DELETE FROM {table} WHERE {col} LIKE :p"), {"p": pat})  # noqa: S608
            conn.execute(text("DELETE FROM entitlements WHERE module_id = 'M35' AND tenant_id = ANY(:t)"), {"t": added})
        engine.dispose()


def audits(engine: Engine, target_id: str) -> list[Any]:
    with engine.connect() as conn:
        return list(
            conn.execute(
                text("SELECT action, changes::text FROM audit_events WHERE target_id = :id ORDER BY seq"),
                {"id": target_id},
            )
        )


@pytest.mark.usefixtures("m35")
def test_mastery_and_paths_per_role(client: TestClient, kc: FakeKeycloak) -> None:
    as_user(client, kc)  # owner: tutor manager with a staff profile, sees the tenant
    res = client.get(API + "mastery")
    assert pairs(res) == [(L_OUT, O2), (L_PEER, O1), (L_ROHAN, O1), (L_ROHAN, O2)]
    assert all(set(row) == MASTERY_KEYS for row in items(res))
    assert pairs(client.get(API + "mastery", params={"learnerId": L_ROHAN})) == [(L_ROHAN, O1), (L_ROHAN, O2)]
    # A space keeps its enrolled learners and its modules' outcomes.
    assert pairs(client.get(API + "mastery", params={"courseSpaceId": SP_A})) == [(L_PEER, O1), (L_ROHAN, O1)]
    assert pairs(client.get(API + "mastery", params={"courseSpaceId": SP_B})) == [(L_OUT, O2)]
    for params in (
        {"learnerId": "missing"},
        {"learnerId": L_RV},
        {"courseSpaceId": "missing"},
        {"courseSpaceId": SP_RV},
    ):
        assert client.get(API + "mastery", params=params).status_code == 404, params
    paged = client.get(API + "mastery", params={"page": 2, "pageSize": 1}).json()
    assert (paged["items"][0]["learnerId"], paged["total"]) == (L_PEER, 4)
    paths = client.get(API + "learning-paths")
    assert ids(paths) == [LP_OUT, LP_ROHAN]
    path = items(paths)[1]
    assert set(path) == PATH_KEYS and path["assignedByStaffProfileId"] == TEACHER_STAFF
    assert path["steps"][0]["refId"] == C_PUB and path["steps"][0]["order"] == 1
    assert client.get(API + "learning-paths", params={"learnerId": L_RV}).status_code == 404

    as_user(client, kc, TEACHER)  # teaches SP_A: its enrolled learners only
    assert pairs(client.get(API + "mastery")) == [(L_PEER, O1), (L_ROHAN, O1), (L_ROHAN, O2)]
    assert client.get(API + "mastery", params={"learnerId": L_OUT}).status_code == 404
    assert client.get(API + "mastery", params={"courseSpaceId": SP_B}).status_code == 404
    assert ids(client.get(API + "learning-paths")) == [LP_ROHAN]

    as_user(client, kc, ROHAN)  # a learner: own records; may filter by a space they are enrolled in
    assert pairs(client.get(API + "mastery")) == [(L_ROHAN, O1), (L_ROHAN, O2)]
    assert pairs(client.get(API + "mastery", params={"courseSpaceId": SP_A})) == [(L_ROHAN, O1)]
    assert client.get(API + "mastery", params={"courseSpaceId": SP_B}).status_code == 404
    assert client.get(API + "mastery", params={"learnerId": L_PEER}).status_code == 404
    assert ids(client.get(API + "learning-paths")) == [LP_ROHAN]
    as_user(client, kc, PEER)
    assert pairs(client.get(API + "mastery")) == [(L_PEER, O1)]
    assert ids(client.get(API + "learning-paths")) == []
    assert client.get(API + "learning-paths", params={"learnerId": L_ROHAN}).status_code == 404

    for who in (ROHAN, GUARDIAN):  # no tutor or transcript permission; the guardian has no M35 permission at all
        as_user(client, kc, who)
        for path_ in (f"course-spaces/{SP_A}/tutor", "tutor-sessions", f"tutor-sessions/{TS_OPEN}/messages"):
            assert client.get(API + path_).status_code == 403, (who, path_)
        assert put(client, SP_A, VALID, "k-x").status_code == 403
    assert client.get(API + "mastery").status_code == 403


@pytest.mark.usefixtures("m35")
def test_tutor_settings_read_save_replay_and_ai_switch(client: TestClient, kc: FakeKeycloak, m35: Engine) -> None:
    as_user(client, kc)
    res = client.get(API + f"course-spaces/{SP_A}/tutor")
    assert res.status_code == 200, res.text
    assert set(res.json()) == SETTINGS_KEYS
    assert (res.json()["mode"], res.json()["sourceContentIds"]) == ("explain", [C_PUB])
    for missing in (SP_B, SP_RV, "missing"):  # no settings yet, foreign (RLS), unknown
        assert client.get(API + f"course-spaces/{missing}/tutor").status_code == 404

    as_user(client, kc, TEACHER)
    assert client.get(API + f"course-spaces/{SP_A}/tutor").status_code == 403
    as_user(client, kc, NOSTAFF)  # manager without a staff profile: may read, may not save
    assert client.get(API + f"course-spaces/{SP_A}/tutor").status_code == 200
    assert put(client, SP_B, VALID, "k-ns").status_code == 403

    as_user(client, kc)
    assert put(client, SP_B, VALID, None).status_code == 400
    for missing in ("missing", SP_RV):
        assert put(client, missing, "{", "k-404").status_code == 404
    cases: list[tuple[Any, list[str]]] = [
        ("not json", ["body"]),
        ([1], ["body"]),
        ({**VALID, "extra": LEARNER_TEXT}, ["body"]),
        ({**VALID, "enabled": "yes"}, ["enabled"]),
        ({**VALID, "dailyMessageLimit": 0}, ["dailyMessageLimit"]),
        ({**VALID, "sourceContentIds": [C_PUB, C_PUB]}, ["sourceContentIds"]),
        ({k: v for k, v in VALID.items() if k != "mode"}, ["mode"]),
    ]
    for n, (bad, paths) in enumerate(cases):
        res = put(client, SP_B, bad, f"k-bad-{n}")
        assert res.status_code == 422, (bad, res.text)
        assert [d["path"] for d in res.json()["error"]["details"]] == paths, bad
        assert "SECRET_TUTOR" not in res.text
    assert put(client, SP_B, {**VALID, "enabled": True}, "k-ai").status_code == 409  # tenant AI switch off
    res = put(client, SP_B, {**VALID, "sourceContentIds": [C_PUB, C_DRAFT, C_RV, "missing"]}, "k-src")
    assert res.status_code == 422
    assert [d["path"] for d in res.json()["error"]["details"]] == [
        "sourceContentIds.1",
        "sourceContentIds.2",
        "sourceContentIds.3",
    ]

    res = put(client, SP_B, VALID, "k-save")
    assert res.status_code == 200, res.text
    saved = res.json()
    assert set(saved) == SETTINGS_KEYS
    assert (saved["courseSpaceId"], saved["updatedByStaffProfileId"], saved["enabled"]) == (
        SP_B,
        "rp-ls-priya-staff",
        False,
    )
    assert client.get(API + f"course-spaces/{SP_B}/tutor").json() == saved
    # Replay inside the key window (guard) and after it (stored `request_key`): same row, no second audit.
    assert put(client, SP_B, VALID, "k-save").json() == saved
    with m35.begin() as conn:
        conn.execute(text("DELETE FROM idempotency_keys WHERE user_id = 'usr-ls-priya'"))
    replay = put(client, SP_B, {**VALID, "dailyMessageLimit": 99}, "k-save")
    assert replay.status_code == 200 and replay.json() == saved
    rows = audits(m35, SP_B)
    assert [row[0] for row in rows] == ["m35.tutor.settings.saved"]
    assert '"sourceContentIds"' in rows[0][1] and C_PUB not in rows[0][1]

    ai = text("UPDATE ai_settings SET enabled = :on, modules = CAST(:m AS jsonb) WHERE tenant_id = 'ten-ls'")
    with m35.begin() as conn:
        before = conn.execute(text("SELECT enabled, modules::text FROM ai_settings WHERE tenant_id = 'ten-ls'")).one()
        conn.execute(ai, {"on": True, "m": '{"M35": true}'})
    try:
        res = put(client, SP_B, {**VALID, "enabled": True, "mode": "socratic"}, "k-on")
        assert res.status_code == 200, res.text
        assert (res.json()["enabled"], res.json()["mode"]) == (True, "socratic")
        block = "UPDATE ai_settings SET blocked_modules = blocked_modules || ARRAY['M35']::varchar[]"
        with m35.begin() as conn:
            conn.execute(text(block + " WHERE tenant_id = 'ten-ls'"))
        assert put(client, SP_B, {**VALID, "enabled": True}, "k-blocked").status_code == 409
    finally:
        with m35.begin() as conn:
            conn.execute(ai, {"on": before[0], "m": before[1]})
            conn.execute(
                text(
                    "UPDATE ai_settings SET blocked_modules = array_remove(blocked_modules, 'M35') "
                    "WHERE tenant_id = 'ten-ls'"
                )
            )
    assert [row[0] for row in audits(m35, SP_B)] == ["m35.tutor.settings.saved"] * 2


@pytest.mark.usefixtures("m35")
def test_transcripts_visibility_and_no_text_in_logs(
    client: TestClient, kc: FakeKeycloak, m35: Engine, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    as_user(client, kc)
    sessions = client.get(API + "tutor-sessions")
    assert ids(sessions) == [TS_B, TS_FLAG, TS_OPEN, TS_PRIV]
    assert all(set(row) == SESSION_KEYS for row in items(sessions))
    open_ = next(row for row in items(sessions) if row["id"] == TS_OPEN)
    assert (open_["learnerIsMinor"], open_["consentId"]) == (True, "m35-consent")
    assert ids(client.get(API + "tutor-sessions", params={"courseSpaceId": SP_B})) == [TS_B]
    for missing in ("missing", SP_RV):
        assert client.get(API + "tutor-sessions", params={"courseSpaceId": missing}).status_code == 404
    paged = client.get(API + "tutor-sessions", params={"page": 2, "pageSize": 3}).json()
    assert ([row["id"] for row in paged["items"]], paged["total"]) == ([TS_PRIV], 4)

    msgs = items(client.get(API + f"tutor-sessions/{TS_OPEN}/messages"))
    assert [m["role"] for m in msgs] == ["learner", "tutor"]
    assert set(msgs[0]) == LEARNER_MSG_KEYS and msgs[0]["text"] == LEARNER_TEXT
    assert set(msgs[1]) == TUTOR_MSG_KEYS and msgs[1]["aiGenerated"] is True
    source = {"moduleId": "M31", "recordType": "contentItem", "recordId": C_PUB, "label": "Lesson"}
    assert msgs[1]["sources"] == [source]
    flagged = items(client.get(API + f"tutor-sessions/{TS_FLAG}/messages"))  # private, but flagged for review
    assert (flagged[1]["blocked"], flagged[1]["safetyCategory"], flagged[1]["sources"]) == (True, "self_harm", [])
    assert client.get(API + f"tutor-sessions/{TS_PRIV}/messages").status_code == 403
    for missing in ("missing", TS_RV):
        assert client.get(API + f"tutor-sessions/{missing}/messages").status_code == 404

    as_user(client, kc, TEACHER)  # transcripts of the spaces they teach only
    assert ids(client.get(API + "tutor-sessions")) == [TS_FLAG, TS_OPEN, TS_PRIV]
    assert client.get(API + "tutor-sessions", params={"courseSpaceId": SP_B}).status_code == 404
    assert client.get(API + f"tutor-sessions/{TS_B}/messages").status_code == 404
    assert len(items(client.get(API + f"tutor-sessions/{TS_OPEN}/messages"))) == 2

    assert "SECRET_TUTOR" not in caplog.text
    with m35.connect() as conn:
        leaked = conn.scalar(text("SELECT count(*) FROM audit_events WHERE changes::text LIKE '%SECRET_TUTOR%'"))
    assert leaked == 0


def test_transcripts_sealed_at_rest_and_sensitive_read_audited(
    client: TestClient, kc: FakeKeycloak, m35: Engine, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    spec = ENCRYPTED_COLUMNS[("tutor_messages", "text")]
    assert (spec.purpose, spec.field) == ("tenant_data", "tutor_messages.text")
    with m35.connect() as conn:
        raw = conn.scalars(text("SELECT text FROM tutor_messages WHERE id LIKE 'm35-%'")).all()
        assert len(raw) == 5 and all(v.startswith("v1:") for v in raw)
        for plain in (LEARNER_TEXT, TUTOR_TEXT, BLOCKED_TEXT):
            assert all(plain not in v for v in raw)
        before = int(
            conn.scalar(text("SELECT count(*) FROM audit_events WHERE action = 'm35.tutorMessage.sensitiveRead'")) or 0
        )

    as_user(client, kc)
    open_msgs = items(client.get(API + f"tutor-sessions/{TS_OPEN}/messages"))
    assert [m["text"] for m in open_msgs] == [LEARNER_TEXT, TUTOR_TEXT]
    assert items(client.get(API + f"tutor-sessions/{TS_OPEN}/messages", params={"page": 2, "pageSize": 10})) == []
    flag_msgs = items(client.get(API + f"tutor-sessions/{TS_FLAG}/messages"))
    assert [m["text"] for m in flag_msgs] == [LEARNER_TEXT, BLOCKED_TEXT]
    with m35.connect() as conn:
        events = conn.execute(
            text(
                "SELECT target_type, target_id, changes::text FROM audit_events "
                "WHERE action = 'm35.tutorMessage.sensitiveRead' ORDER BY seq"
            )
        ).all()[before:]
    assert [tuple(r) for r in events] == [("tutorSession", TS_OPEN, "[]"), ("tutorSession", TS_FLAG, "[]")]

    for who in (ROHAN, PEER):  # learners remain excluded from staff transcript routes
        as_user(client, kc, who)
        assert client.get(API + f"tutor-sessions/{TS_OPEN}/messages").status_code == 403
    for plain in (LEARNER_TEXT, TUTOR_TEXT, BLOCKED_TEXT):
        assert plain not in caplog.text


def test_role_length_limits_and_destroyed_key_block_tutor_reads(
    client: TestClient, kc: FakeKeycloak, m35: Engine
) -> None:
    as_user(client, kc)
    vault: FakeVault = cast(FastAPI, client.app).state.vault
    # Role-based limits (4,000 learner / 8,000 tutor) moved from the DB CHECK to the service.
    with m35.begin() as conn:
        conn.execute(
            text("UPDATE tutor_messages SET text = :txt WHERE id = 'm35-m-1'"),
            {"txt": _seal_text(vault, "ten-ls", "L" * 4001)},
        )
    res = client.get(API + f"tutor-sessions/{TS_OPEN}/messages")
    assert res.status_code == 500 and res.json()["error"]["code"] == "internal" and "LLLL" not in res.text
    with m35.begin() as conn:
        conn.execute(
            text("UPDATE tutor_messages SET text = :txt WHERE id = 'm35-m-1'"),
            {"txt": _seal_text(vault, "ten-ls", LEARNER_TEXT)},
        )
        conn.execute(
            text("UPDATE tutor_messages SET text = :txt WHERE id = 'm35-m-2'"),
            {"txt": _seal_text(vault, "ten-ls", "T" * 4001)},
        )
    assert len(items(client.get(API + f"tutor-sessions/{TS_OPEN}/messages"))[1]["text"]) == 4001
    with m35.begin() as conn:
        conn.execute(
            text("UPDATE tutor_messages SET text = :txt WHERE id = 'm35-m-2'"),
            {"txt": _seal_text(vault, "ten-ls", "T" * 8001)},
        )
    res = client.get(API + f"tutor-sessions/{TS_OPEN}/messages")
    assert res.status_code == 500 and res.json()["error"]["code"] == "internal" and "TTTT" not in res.text
    with m35.begin() as conn:
        conn.execute(
            text("UPDATE tutor_messages SET text = :txt WHERE id = 'm35-m-2'"),
            {"txt": _seal_text(vault, "ten-ls", TUTOR_TEXT)},
        )

    data_key = key_name("ten-ls", "tenant_data")
    asyncio.run(vault.destroy(data_key))
    cast(FastAPI, client.app).state.field_cipher.forget(data_key)
    res = client.get(API + f"tutor-sessions/{TS_OPEN}/messages")
    assert res.status_code == 500 and res.json()["error"]["code"] == "internal"
    assert LEARNER_TEXT not in res.text and TUTOR_TEXT not in res.text


def test_seal_migration_refuses_tutor_plaintext(m35: Engine) -> None:
    migration = import_module("migrations.versions.0067_seal_tutor_proctoring")
    with m35.connect() as conn, conn.begin() as txn, Operations.context(MigrationContext.configure(conn)):
        migration.downgrade()
        with conn.begin_nested() as sp:
            conn.execute(text("UPDATE tutor_messages SET text = 'Plain fixture' WHERE id = 'm35-m-1'"))
            with (
                pytest.raises(DBAPIError, match=r"Plaintext in tutor_messages\.text.*nexus-seed --clear"),
                conn.begin_nested(),
            ):
                migration.upgrade()
            sp.rollback()
        txn.rollback()


@pytest.mark.usefixtures("m35")
def test_module_switch_blocks_all_routes_before_the_body(client: TestClient, kc: FakeKeycloak, m35: Engine) -> None:
    as_user(client, kc)
    switch = text("UPDATE entitlements SET enabled = :on WHERE tenant_id = 'ten-ls' AND module_id = 'M35'")
    with m35.begin() as conn:
        conn.execute(switch, {"on": False})
    try:
        for path in (
            "mastery",
            "learning-paths",
            f"course-spaces/{SP_A}/tutor",
            "tutor-sessions",
            f"tutor-sessions/{TS_OPEN}/messages",
        ):
            res = client.get(API + path)
            assert res.status_code == 403 and res.json()["error"]["code"] == "module_disabled", path
        res = put(client, SP_A, "not json", "k-off")
        assert res.status_code == 403 and res.json()["error"]["code"] == "module_disabled"
    finally:
        with m35.begin() as conn:
            conn.execute(switch, {"on": True})


@pytest.mark.usefixtures("m35")
def test_db_checks_consent_grants_and_isolation(m35: Engine, test_db: DbUrls) -> None:
    session_sql = (
        "INSERT INTO tutor_sessions (id, tenant_id, learner_id, course_space_id, learner_is_minor, consent_id, "
        "status, started_at, ended_at, message_count, transcripts_visible_to_staff, flagged_for_review) VALUES "
        "('m35-ts-bad', 'ten-ls', :l, :s, :minor, :c, 'open', now(), NULL, 0, false, false)"
    )
    for bad in (
        {"l": L_ROHAN, "s": SP_A, "minor": True, "c": None},  # a minor without a guardian's consent (A-3)
        {"l": L_ROHAN, "s": SP_A, "minor": True, "c": "m35-consent-rv"},  # another tenant's consent
        {"l": L_RV, "s": SP_A, "minor": False, "c": None},  # another tenant's learner
    ):
        with pytest.raises(IntegrityError), m35.begin() as conn:
            conn.execute(text(session_sql), bad)
    message_sql = (
        "INSERT INTO tutor_messages (id, tenant_id, session_id, role, text, ai_generated, tier, sources, locale, "
        "blocked, safety_category, feedback, created_at) VALUES ('m35-m-bad', 'ten-ls', :s, :role, :txt, "
        ":ai, :tier, CAST(:src AS jsonb), :loc, :blocked, :cat, NULL, now())"
    )
    tutor: dict[str, Any] = {"s": TS_OPEN, "role": "tutor", "ai": True, "tier": "fast", "loc": "en-IN", "cat": None}
    learner: dict[str, Any] = {
        "s": TS_OPEN,
        "role": "learner",
        "tier": None,
        "src": None,
        "loc": None,
        "blocked": None,
        "cat": None,
    }
    for bad in (
        {**tutor, "src": "[]", "blocked": False},  # an unblocked answer must cite a source (A-5)
        {**tutor, "ai": False, "src": "[]", "blocked": True, "cat": "violence"},  # always labelled AI
        {**tutor, "src": "[]", "blocked": True},  # blocked without a category
        {**learner, "ai": True},  # a learner message carries no AI fields
    ):
        with pytest.raises(IntegrityError), m35.begin() as conn:
            conn.execute(text(message_sql), {"txt": VALID_CIPHER, **bad})
    for sql in (
        "UPDATE mastery_records SET level = 'not_started' WHERE learner_id = 'm35-l-peer'",  # evidence but not started
        "UPDATE learning_paths SET assigned_by_staff_profile_id = NULL WHERE id = 'm35-lp-rohan'",
        "UPDATE tutor_settings SET daily_message_limit = 0 WHERE course_space_id = 'm35-sp-a'",
        "UPDATE tutor_messages SET text = 'Plain fixture' WHERE id = 'm35-m-1'",
    ):
        with pytest.raises(IntegrityError), m35.begin() as conn:
            conn.execute(text(sql))

    app = create_engine(test_db.app_url)
    try:
        with pytest.raises(DBAPIError, match="permission denied"), app.begin() as conn:
            conn.execute(text("SELECT set_config('app.tenant_id', 'ten-ls', true)"))
            conn.execute(text("UPDATE tutor_messages SET text = 'Changed' WHERE id = 'm35-m-1'"))
        with pytest.raises(DBAPIError, match="permission denied"), app.begin() as conn:
            conn.execute(text("SELECT set_config('app.tenant_id', 'ten-ls', true)"))
            conn.execute(text("DELETE FROM tutor_settings WHERE course_space_id = :s"), {"s": SP_A})
        with app.begin() as conn:  # RLS: another tenant's rows are invisible to the app role
            conn.execute(text("SELECT set_config('app.tenant_id', 'ten-ls', true)"))
            for table in TABLES:
                count = conn.scalar(text(f"SELECT count(*) FROM {table} WHERE tenant_id = 'ten-rv'"))  # noqa: S608
                assert count == 0, table
    finally:
        app.dispose()

    with m35.connect() as conn:
        for name in TABLES:
            privileges = conn.execute(
                text(
                    "SELECT has_table_privilege('nexus_app', :n, 'SELECT'), has_table_privilege('nexus_app', :n, "
                    "'INSERT'), has_table_privilege('nexus_app', :n, 'UPDATE'), "
                    "has_table_privilege('nexus_app', :n, 'DELETE')"
                ),
                {"n": name},
            ).one()
            writable = name == "tutor_settings"
            assert tuple(privileges) == (True, writable, writable, False), name


def test_models_match_the_migration_with_forced_rls(test_db: DbUrls) -> None:
    engine = create_engine(test_db.owner_url)
    try:
        with engine.connect() as conn:
            inspector = inspect(conn)
            for model in (MasteryRecord, LearningPath, TutorSettings, TutorSession, TutorMessage):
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
