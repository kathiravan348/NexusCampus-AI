"""M36 on the real database: live-session reads per role (joins, recordings and summaries masked for non-staff),
scheduling and summary publishing with their order of checks and replays, the AI switch, the module switch, the
institution's date (D103), tenant isolation, database checks, grants, no link / password / storage-key column and no
title text in logs or audit (NEX-287)."""

import asyncio
import json
import logging
from collections.abc import Iterator
from datetime import UTC, datetime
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
from nexus.modules.m36 import service as m36_service
from nexus.modules.m36.models import LiveJoin, LiveRecording, LiveSession, LiveSummary
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.fake_keycloak import FakeKeycloak

API = "/api/v1/"
YEAR = "cal-ls-2026"
# 01:30 on 3 December in Little Steps' zone (Asia/Kolkata), still 2 December in UTC (D103).
FROZEN = datetime(2026, 12, 2, 20, 0, tzinfo=UTC)
TEACHER = {"email": "arjun.mehta@littlesteps.example.edu", "sub": "kc-arjun"}
HOSTER = {"email": "host.m36@littlesteps.example.edu", "sub": "kc-host-m36"}
NOSTAFF = {"email": "nostaff.m36@littlesteps.example.edu", "sub": "kc-nostaff-m36"}
ROHAN = {"email": "rohan.m36@littlesteps.example.edu", "sub": "kc-rohan-m36"}
GUARDIAN = {"email": "sunita.rao@family.test", "sub": "kc-sunita"}
ARJUN_STAFF, PRIYA_STAFF, HOST_STAFF = "rp-ls-arjun-staff", "rp-ls-priya-staff", "rp-m36-host-staff"
NEW_STAFF, LATER_STAFF, ROHAN_PROFILE = "rp-m36-new-staff", "rp-m36-later-staff", "rp-ls-rohan-learner"
SP_A, SP_B, SP_RV = "m36-sp-a", "m36-sp-b", "m36-sp-rv"
S_A1, S_A2, S_A3, S_B, S_WIDE, S_RV = "m36-s-a1", "m36-s-a2", "m36-s-a3", "m36-s-b", "m36-s-wide", "m36-s-rv"
J_HOST, J_ROHAN = "m36-j-host", "m36-j-rohan"
R_READY, R_HIDDEN, R_PROC, R_A3, R_RV = "m36-r-ready", "m36-r-hidden", "m36-r-proc", "m36-r-a3", "m36-r-rv"
SUM_DRAFT, SUM_PUB, SUM_RV = "m36-sum-draft", "m36-sum-pub", "m36-sum-rv"
TITLE_TEXT = "PRIVATE_LIVE algebra revision"
SUMMARY_TEXT = "SECRET_SUMMARY The class practised fractions."
SESSION_KEYS = {
    "id",
    "tenantId",
    "courseSpaceId",
    "title",
    "scheduledStart",
    "scheduledEnd",
    "hostStaffProfileIds",
    "recordingEnabled",
    "attendanceFromJoins",
    "timetableSlotId",
    "provider",
    "externalMeetingId",
    "status",
    "actualStart",
    "actualEnd",
    "createdAt",
    "updatedAt",
}
JOIN_KEYS = {"id", "tenantId", "sessionId", "profileId", "role", "joinedAt", "leftAt", "durationSeconds"}
RECORDING_KEYS = {
    "id",
    "tenantId",
    "sessionId",
    "status",
    "durationSeconds",
    "sizeBytes",
    "deleteOn",
    "visibleToLearners",
    "noticeShownToParticipants",
    "createdAt",
}
SUMMARY_KEYS = {
    "id",
    "tenantId",
    "sessionId",
    "recordingId",
    "aiGenerated",
    "tier",
    "language",
    "summary",
    "chapters",
    "status",
    "publishedByStaffProfileId",
    "publishedAt",
    "createdAt",
}
TABLES = ("live_sessions", "live_joins", "live_recordings", "live_summaries")
VALID: dict[str, Any] = {
    "courseSpaceId": SP_A,
    "title": TITLE_TEXT,
    "scheduledStart": "2026-12-03T04:00:00Z",
    "scheduledEnd": "2026-12-03T05:00:00Z",
    "hostStaffProfileIds": [ARJUN_STAFF],
    "recordingEnabled": True,
    "attendanceFromJoins": False,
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


def post(client: TestClient, path: str, body: Any, key: str | None) -> Any:
    raw = body if isinstance(body, str) else json.dumps(body)
    headers = {**csrf(client, key), "Content-Type": "application/json"}
    return client.post(API + path, content=raw, headers=headers)


def schedule(client: TestClient, body: Any, key: str | None) -> Any:
    return post(client, "live-sessions", body, key)


def publish(client: TestClient, session: str, key: str | None, body: str = "") -> Any:
    return post(client, f"live-sessions/{session}/summary/publish", body, key)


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
                "SELECT t, 'M36', true, 'plan', NULL FROM unnest(ARRAY['ten-ls', 'ten-rv']) AS t "
                "ON CONFLICT (tenant_id, module_id) DO NOTHING RETURNING tenant_id"
            )
        ).scalars()
    )
    conn.execute(
        text(
            "INSERT INTO programs (id, tenant_id, institution_id, code, name, kind, active) "
            "VALUES ('m36-prog', 'ten-ls', 'ins-ls', 'M36P', 'Program', 'course', true)"
        )
    )
    run(
        conn,
        "INSERT INTO class_groups (id, tenant_id, institution_id, academic_year_id, program_id, kind, code, name) "
        "VALUES (:g, 'ten-ls', 'ins-ls', :y, 'm36-prog', 'batch', :g, 'Group')",
        [{"g": g, "y": YEAR} for g in ("m36-cg", "m36-cg-2")],
    )
    # Staff active from 3 December (the institution's date at the frozen time) and from 4 December (not yet).
    for pid, rpid, start in (
        ("per-m36-host", HOST_STAFF, "2026-01-01"),
        ("per-m36-nostaff", None, None),
        ("per-m36-new", NEW_STAFF, "2026-12-03"),
        ("per-m36-later", LATER_STAFF, "2026-12-04"),
    ):
        conn.execute(
            text(
                "INSERT INTO people (id, tenant_id, legal_name, is_minor, preferred_locale, retention_state) "
                "VALUES (:p, 'ten-ls', 'M36 Person', false, 'en-IN', 'active')"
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
    for role_id, perms in (
        ("role-m36-host", ("m36.live.read", "m36.live.host")),
        ("role-m36-learner", ("m36.live.read",)),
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
        ("usr-m36-host", "per-m36-host", HOSTER["email"], "role-m36-host"),
        ("usr-m36-nostaff", "per-m36-nostaff", NOSTAFF["email"], "role-m36-host"),
        ("usr-m36-rohan", "per-ls-rohan", ROHAN["email"], "role-m36-learner"),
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
    conn.execute(
        text(
            "INSERT INTO learners (id, tenant_id, institution_id, campus_id, person_id, role_profile_id, "
            "learner_number, status, admission_date, retention_state, custom_fields) SELECT 'm36-l-rohan', "
            "'ten-ls', 'ins-ls', campus_id, person_id, id, 'm36-l-rohan', 'enrolled', '2026-01-01', 'active', '{}' "
            "FROM role_profiles WHERE id = :p"
        ),
        {"p": ROHAN_PROFILE},
    )
    conn.execute(
        text(
            "INSERT INTO enrolments (id, tenant_id, learner_id, academic_year_id, program_id, class_group_id, "
            "roll_number, status, effective_from) VALUES ('m36-l-rohan-en', 'ten-ls', 'm36-l-rohan', :y, "
            "'m36-prog', 'm36-cg', '1', 'active', '2026-01-01')"
        ),
        {"y": YEAR},
    )
    return added


def _seal_summary(vault: Vault, tenant_id: str, value: str) -> str:
    return asyncio.run(FieldCipher(vault).encrypt(key_name(tenant_id, "tenant_data"), "live_summaries.summary", value))


def _seed_live(conn: Any, vault: Vault) -> None:
    run(
        conn,
        "INSERT INTO course_spaces (id, tenant_id, institution_id, kind, subject_offering_id, code, title, summary, "
        "academic_year_id, staff_profile_ids, class_group_ids, status, starts_on, ends_on, self_enrol) VALUES "
        "(:id, :t, :i, 'course', NULL, 'M36C', 'Space', NULL, :y, :staff, :groups, 'published', NULL, NULL, false)",
        [
            {"id": SP_A, "t": "ten-ls", "i": "ins-ls", "y": YEAR, "staff": [ARJUN_STAFF], "groups": ["m36-cg"]},
            {"id": SP_B, "t": "ten-ls", "i": "ins-ls", "y": YEAR, "staff": [PRIYA_STAFF], "groups": ["m36-cg-2"]},
            {"id": SP_RV, "t": "ten-rv", "i": "ins-rv", "y": None, "staff": ["rp-rv-helen-staff"], "groups": []},
        ],
    )
    run(
        conn,
        "INSERT INTO live_sessions (id, tenant_id, course_space_id, title, scheduled_start, scheduled_end, "
        "host_staff_profile_ids, recording_enabled, attendance_from_joins, timetable_slot_id, provider, "
        "external_meeting_id, status, actual_start, actual_end, created_at, updated_at, "
        "scheduled_by_staff_profile_id, request_key) VALUES (:id, :t, :s, 'Live class', "
        "'2026-11-20T09:00:00Z', '2026-11-20T10:00:00Z', :hosts, true, true, NULL, 'demo', NULL, :st, :a, :e, "
        "'2026-11-01T00:00:00Z', '2026-11-01T00:00:00Z', NULL, NULL)",
        [
            {"id": sid, "t": t, "s": sp, "hosts": hosts, "st": st, "a": a, "e": e}
            for sid, t, sp, hosts, st, a, e in (
                (S_A1, "ten-ls", SP_A, [ARJUN_STAFF], "scheduled", None, None),
                (S_A2, "ten-ls", SP_A, [HOST_STAFF], "ended", "2026-11-20T09:01:00Z", "2026-11-20T09:59:00Z"),
                (S_A3, "ten-ls", SP_A, [ARJUN_STAFF], "ended", "2026-11-20T09:00:00Z", "2026-11-20T10:00:00Z"),
                (S_B, "ten-ls", SP_B, [PRIYA_STAFF], "cancelled", None, None),
                (S_WIDE, "ten-ls", None, [PRIYA_STAFF], "live", "2026-11-20T09:00:00Z", None),
                (S_RV, "ten-rv", SP_RV, ["rp-rv-helen-staff"], "scheduled", None, None),
            )
        ],
    )
    run(
        conn,
        "INSERT INTO live_joins (id, tenant_id, session_id, profile_id, role, joined_at, left_at, duration_seconds) "
        "VALUES (:id, 'ten-ls', :s, :p, :r, '2026-11-20T09:01:00Z', '2026-11-20T09:31:00Z', 1800)",
        [
            {"id": J_HOST, "s": S_A2, "p": HOST_STAFF, "r": "host"},
            {"id": J_ROHAN, "s": S_A2, "p": ROHAN_PROFILE, "r": "participant"},
        ],
    )
    run(
        conn,
        "INSERT INTO live_recordings (id, tenant_id, session_id, status, duration_seconds, size_bytes, delete_on, "
        "visible_to_learners, notice_shown_to_participants, created_at) VALUES (:id, :t, :s, :st, :d, :b, "
        "'2027-01-31', :vis, true, '2026-11-20T10:00:00Z')",
        [
            {"id": rid, "t": t, "s": sid, "st": st, "d": d, "b": b, "vis": vis}
            for rid, t, sid, st, d, b, vis in (
                (R_READY, "ten-ls", S_A2, "ready", 3480, 5_000_000_000, True),
                (R_HIDDEN, "ten-ls", S_A2, "ready", 3480, 1000, False),
                (R_PROC, "ten-ls", S_A2, "processing", None, None, True),
                (R_A3, "ten-ls", S_A3, "ready", 3600, 2000, True),
                (R_RV, "ten-rv", S_RV, "ready", 60, 10, True),
            )
        ],
    )
    chapters = json.dumps([{"title": "Warm-up", "startSeconds": 0}, {"title": "Practice", "startSeconds": 600}])
    ls_sum = _seal_summary(vault, "ten-ls", SUMMARY_TEXT)
    rv_sum = _seal_summary(vault, "ten-rv", SUMMARY_TEXT)
    run(
        conn,
        "INSERT INTO live_summaries (id, tenant_id, session_id, recording_id, ai_generated, tier, language, summary, "
        "chapters, status, published_by_staff_profile_id, published_at, created_at, publish_key) VALUES "
        "(:id, :t, :s, :r, true, 'balanced', 'en-IN', :sum, CAST(:ch AS jsonb), :st, "
        ":by, :at, '2026-11-20T11:00:00Z', NULL)",
        [
            {"id": SUM_DRAFT, "t": "ten-ls", "s": S_A2, "r": R_READY, "sum": ls_sum, "ch": chapters, "st": "draft",
             "by": None, "at": None},
            {"id": SUM_PUB, "t": "ten-ls", "s": S_A3, "r": R_A3, "sum": ls_sum, "ch": "[]", "st": "published",
             "by": ARJUN_STAFF, "at": "2026-11-20T12:00:00Z"},
            {"id": SUM_RV, "t": "ten-rv", "s": S_RV, "r": R_RV, "sum": rv_sum, "ch": "[]", "st": "draft", "by": None,
             "at": None},
        ],
    )  # fmt: skip


@pytest.fixture
def m36(test_db: DbUrls, client: TestClient, monkeypatch: pytest.MonkeyPatch) -> Iterator[Engine]:
    monkeypatch.setattr(m36_service, "_now", lambda: FROZEN)
    vault: Vault = cast(FastAPI, client.app).state.vault
    engine = create_engine(test_db.owner_url)
    with engine.begin() as conn:
        added = _seed_people(conn)
        _seed_live(conn, vault)
    try:
        yield engine
    finally:
        with engine.begin() as conn:
            for table, col, pat in (
                ("live_summaries", "id", "m36-%"),
                ("live_recordings", "id", "m36-%"),
                ("live_joins", "id", "m36-%"),
                ("live_sessions", "tenant_id", "ten-%"),
                ("course_spaces", "id", "m36-%"),
                ("enrolments", "id", "m36-%"),
                ("learners", "id", "m36-%"),
                ("class_groups", "id", "m36-%"),
                ("programs", "id", "m36-%"),
                ("idempotency_keys", "user_id", "usr-m36-%"),
                ("idempotency_keys", "user_id", "usr-ls-%"),
                ("sessions", "user_id", "usr-m36-%"),
                ("role_assignments", "user_id", "usr-m36-%"),
                ("role_permissions", "role_id", "role-m36-%"),
                ("roles", "id", "role-m36-%"),
                ("users", "id", "usr-m36-%"),
                ("role_profiles", "id", "rp-m36-%"),
                ("people", "id", "per-m36-%"),
            ):
                conn.execute(text(f"DELETE FROM {table} WHERE {col} LIKE :p"), {"p": pat})  # noqa: S608
            conn.execute(text("DELETE FROM entitlements WHERE module_id = 'M36' AND tenant_id = ANY(:t)"), {"t": added})
        engine.dispose()


def audits(engine: Engine, target_id: str) -> list[Any]:
    with engine.connect() as conn:
        return list(
            conn.execute(
                text("SELECT action, changes::text FROM audit_events WHERE target_id = :id ORDER BY seq"),
                {"id": target_id},
            )
        )


AI = text("UPDATE ai_settings SET enabled = :on, modules = CAST(:m AS jsonb) WHERE tenant_id = 'ten-ls'")


@pytest.fixture
def ai_on(m36: Engine) -> Iterator[None]:
    with m36.begin() as conn:
        before = conn.execute(text("SELECT enabled, modules::text FROM ai_settings WHERE tenant_id = 'ten-ls'")).one()
        conn.execute(AI, {"on": True, "m": '{"M36": true}'})
    try:
        yield
    finally:
        with m36.begin() as conn:
            conn.execute(AI, {"on": before[0], "m": before[1]})
            conn.execute(
                text(
                    "UPDATE ai_settings SET blocked_modules = array_remove(blocked_modules, 'M36') "
                    "WHERE tenant_id = 'ten-ls'"
                )
            )


@pytest.mark.usefixtures("m36")
def test_reads_per_role_and_masking(client: TestClient, kc: FakeKeycloak) -> None:
    as_user(client, kc)  # Priya: host administrator, staff of every session
    res = client.get(API + "live-sessions")
    assert ids(res) == [S_A1, S_A2, S_A3, S_B, S_WIDE]
    assert all(set(row) == SESSION_KEYS for row in items(res))
    assert ids(client.get(API + "live-sessions", params={"courseSpaceId": SP_A})) == [S_A1, S_A2, S_A3]
    for missing in ("missing", SP_RV):
        assert client.get(API + "live-sessions", params={"courseSpaceId": missing}).status_code == 404
    paged = client.get(API + "live-sessions", params={"page": 2, "pageSize": 2}).json()
    assert ([row["id"] for row in paged["items"]], paged["total"]) == ([S_A3, S_B], 5)
    one = client.get(API + f"live-sessions/{S_WIDE}")
    assert one.status_code == 200 and one.json()["courseSpaceId"] is None and one.json()["actualEnd"] is None
    joins = client.get(API + f"live-sessions/{S_A2}/joins")
    assert ids(joins) == [J_HOST, J_ROHAN] and set(items(joins)[0]) == JOIN_KEYS
    recs = client.get(API + f"live-sessions/{S_A2}/recordings")
    assert ids(recs) == [R_HIDDEN, R_PROC, R_READY] and set(items(recs)[0]) == RECORDING_KEYS
    ready = next(row for row in items(recs) if row["id"] == R_READY)
    assert (ready["sizeBytes"], ready["deleteOn"], ready["noticeShownToParticipants"]) == (
        5_000_000_000,
        "2027-01-31",
        True,
    )
    draft = client.get(API + f"live-sessions/{S_A2}/summary")
    assert draft.status_code == 200 and set(draft.json()) == SUMMARY_KEYS
    assert draft.json()["summary"] == SUMMARY_TEXT
    assert (draft.json()["status"], draft.json()["aiGenerated"], draft.json()["chapters"][1]["startSeconds"]) == (
        "draft",
        True,
        600,
    )
    for path in (f"live-sessions/{S_RV}", f"live-sessions/{S_RV}/joins", "live-sessions/missing/summary"):
        assert client.get(API + path).status_code == 404, path
    assert client.get(API + f"live-sessions/{S_A1}/summary").status_code == 404  # no summary

    as_user(client, kc, TEACHER)  # a host who teaches SP_A only; not a course manager
    assert ids(client.get(API + "live-sessions")) == [S_A1, S_A2, S_A3]
    for path in (f"live-sessions/{S_WIDE}", f"live-sessions/{S_B}", f"live-sessions/{S_B}/joins"):
        assert client.get(API + path).status_code == 404, path  # SP_B is not at the place of their right
    assert ids(client.get(API + f"live-sessions/{S_A2}/joins")) == [J_HOST, J_ROHAN]  # teaches the space

    as_user(client, kc, HOSTER)  # listed host of S_A2, teaches nothing
    assert len(ids(client.get(API + f"live-sessions/{S_A2}/recordings"))) == 3
    assert client.get(API + f"live-sessions/{S_A2}/summary").json()["status"] == "draft"
    assert ids(client.get(API + "live-sessions")) == [S_A2]
    assert client.get(API + f"live-sessions/{S_A3}/recordings").status_code == 404

    as_user(client, kc, ROHAN)  # learner enrolled in SP_A: learner view
    assert ids(client.get(API + "live-sessions")) == [S_A1, S_A2, S_A3]
    for path in (f"live-sessions/{S_B}", f"live-sessions/{S_WIDE}/joins", f"live-sessions/{S_A2}/summary"):
        assert client.get(API + path).status_code == 404, path
    assert client.get(API + "live-sessions", params={"courseSpaceId": SP_B}).status_code == 404
    assert ids(client.get(API + f"live-sessions/{S_A2}/joins")) == [J_ROHAN]
    assert ids(client.get(API + f"live-sessions/{S_A2}/recordings")) == [R_READY]
    published = client.get(API + f"live-sessions/{S_A3}/summary")
    assert published.status_code == 200 and published.json()["publishedByStaffProfileId"] == ARJUN_STAFF
    assert published.json()["summary"] == SUMMARY_TEXT

    as_user(client, kc, GUARDIAN)  # no M36 permission
    for path in ("live-sessions", f"live-sessions/{S_A3}", f"live-sessions/{S_A3}/summary"):
        assert client.get(API + path).status_code == 403, path


@pytest.mark.usefixtures("m36")
def test_schedule_order_of_checks_replay_and_institution_date(
    client: TestClient, kc: FakeKeycloak, m36: Engine, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    as_user(client, kc, ROHAN)
    assert schedule(client, VALID, "k-x").status_code == 403  # no host permission
    as_user(client, kc, NOSTAFF)
    assert schedule(client, "not json", "k-ns").status_code == 403  # host without an active staff profile
    as_user(client, kc, TEACHER)
    assert schedule(client, VALID, None).status_code == 400
    cases: list[tuple[Any, list[str]]] = [
        ("not json", ["body"]),
        ([1], ["body"]),
        ({**VALID, "extra": TITLE_TEXT}, ["body"]),
        ({**VALID, "title": "  "}, ["title"]),
        ({**VALID, "scheduledStart": "2026-12-03T09:30:00+05:30"}, ["scheduledStart"]),
        ({**VALID, "scheduledEnd": "2026-12-03T04:00:00Z"}, ["scheduledEnd"]),
        ({**VALID, "hostStaffProfileIds": []}, ["hostStaffProfileIds"]),
        ({**VALID, "hostStaffProfileIds": [ARJUN_STAFF, ARJUN_STAFF]}, ["hostStaffProfileIds"]),
        ({**VALID, "recordingEnabled": "yes"}, ["recordingEnabled"]),
        ({k: v for k, v in VALID.items() if k != "courseSpaceId"}, ["courseSpaceId"]),
    ]
    for n, (bad, paths) in enumerate(cases):
        res = schedule(client, bad, f"k-bad-{n}")
        assert res.status_code == 422, (bad, res.text)
        assert [d["path"] for d in res.json()["error"]["details"]] == paths, bad
        assert "PRIVATE_LIVE" not in res.text
    for missing in ("missing", SP_RV):
        assert schedule(client, {**VALID, "courseSpaceId": missing}, f"k-404-{missing}").status_code == 404
    assert (
        schedule(client, {**VALID, "courseSpaceId": SP_B}, "k-b").status_code == 404
    )  # not at the place of their right
    assert schedule(client, {**VALID, "courseSpaceId": None}, "k-null").status_code == 403  # not a course manager
    past = schedule(client, {**VALID, "scheduledStart": "2026-12-02T19:59:59Z"}, "k-past")
    assert past.status_code == 422 and past.json()["error"]["details"][0]["path"] == "scheduledStart"
    hosts = [ARJUN_STAFF, "rp-rv-helen-staff", ROHAN_PROFILE, NEW_STAFF, LATER_STAFF]
    res = schedule(client, {**VALID, "hostStaffProfileIds": hosts}, "k-hosts")
    assert res.status_code == 422
    # Another tenant's staff, a learner profile and staff from tomorrow are refused; staff from today (the
    # institution's 3 December, still 2 December in UTC) are accepted (D103).
    assert [d["path"] for d in res.json()["error"]["details"]] == [
        "hostStaffProfileIds.1",
        "hostStaffProfileIds.2",
        "hostStaffProfileIds.4",
    ]

    res = schedule(client, {**VALID, "hostStaffProfileIds": [ARJUN_STAFF, NEW_STAFF]}, "k-save")
    assert res.status_code == 201, res.text
    created = res.json()
    assert set(created) == SESSION_KEYS
    assert (created["provider"], created["status"], created["courseSpaceId"]) == ("demo", "scheduled", SP_A)
    assert (created["externalMeetingId"], created["actualStart"], created["timetableSlotId"]) == (None, None, None)
    assert client.get(API + f"live-sessions/{created['id']}").json() == created
    # Replay inside the key window (guard) and after it (stored scheduler and key): same session, no second audit.
    inside = schedule(client, {**VALID, "hostStaffProfileIds": [ARJUN_STAFF, NEW_STAFF]}, "k-save")
    assert inside.json() == created
    with m36.begin() as conn:
        conn.execute(text("DELETE FROM idempotency_keys WHERE user_id = 'usr-ls-arjun'"))
    replay = schedule(client, {**VALID, "title": "Changed"}, "k-save")
    assert replay.status_code == 200 and replay.json() == created
    rows = audits(m36, created["id"])
    assert [row[0] for row in rows] == ["m36.session.scheduled"]
    assert '"title"' in rows[0][1] and "PRIVATE_LIVE" not in rows[0][1]
    with m36.connect() as conn:
        stored = conn.execute(
            text("SELECT scheduled_by_staff_profile_id, request_key FROM live_sessions WHERE id = :id"),
            {"id": created["id"]},
        ).one()
    assert tuple(stored) == (ARJUN_STAFF, "k-save")

    as_user(client, kc)  # Priya, a course manager: may schedule an institution-wide session
    wide = schedule(client, {**VALID, "courseSpaceId": None, "hostStaffProfileIds": [PRIYA_STAFF]}, "k-wide")
    assert wide.status_code == 201 and wide.json()["courseSpaceId"] is None
    assert "PRIVATE_LIVE" not in caplog.text


@pytest.mark.usefixtures("m36")
def test_publish_order_of_checks_ai_switch_and_replay(client: TestClient, kc: FakeKeycloak, m36: Engine) -> None:
    as_user(client, kc, ROHAN)
    assert publish(client, S_A2, "k-x").status_code == 403  # no host permission
    as_user(client, kc, TEACHER)
    assert publish(client, S_A2, None).status_code == 400
    for missing in ("missing", S_RV, S_WIDE, S_B):
        assert publish(client, missing, f"k-404-{missing}").status_code == 404
    assert publish(client, S_A1, "k-none").status_code == 404  # no summary yet
    res = publish(client, S_A2, "k-body", body="{}")
    assert res.status_code == 422 and res.json()["error"]["details"][0]["path"] == "body"
    assert publish(client, S_A2, "k-off").status_code == 409  # tenant AI switch off


@pytest.mark.usefixtures("ai_on")
def test_publish_with_ai_on(
    client: TestClient, kc: FakeKeycloak, m36: Engine, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    with m36.connect() as conn:
        raw_before = conn.scalar(text("SELECT summary FROM live_summaries WHERE id = :id"), {"id": SUM_DRAFT})
    as_user(client, kc, TEACHER)  # teaches SP_A
    res = publish(client, S_A2, "k-pub")
    assert res.status_code == 200, res.text
    out = res.json()
    assert set(out) == SUMMARY_KEYS
    assert out["summary"] == SUMMARY_TEXT
    assert (out["status"], out["publishedByStaffProfileId"], out["aiGenerated"]) == ("published", ARJUN_STAFF, True)
    with m36.connect() as conn:
        raw_after = conn.scalar(text("SELECT summary FROM live_summaries WHERE id = :id"), {"id": SUM_DRAFT})
        cached = conn.scalar(text("SELECT response::text FROM idempotency_keys WHERE key = 'k-pub'"))
    assert raw_after == raw_before  # publishing updates only the publish columns (no re-seal)
    assert isinstance(cached, str) and "SECRET_SUMMARY" not in cached
    assert publish(client, S_A2, "k-pub").json() == out  # guard replay
    with m36.begin() as conn:
        conn.execute(text("DELETE FROM idempotency_keys WHERE user_id = 'usr-ls-arjun'"))
    replay = publish(client, S_A2, "k-pub")
    assert replay.status_code == 200 and replay.json() == out
    assert publish(client, S_A2, "k-again").status_code == 409  # already published
    with m36.begin() as conn:
        conn.execute(text("DELETE FROM idempotency_keys WHERE user_id = 'usr-ls-arjun'"))
    as_user(client, kc, HOSTER)  # another staff member's use of the same key is not a replay
    assert publish(client, S_A2, "k-pub").status_code == 409
    rows = audits(m36, SUM_DRAFT)
    assert [row[0] for row in rows] == ["m36.summary.published"]
    assert "SECRET_SUMMARY" not in rows[0][1] and "fractions" not in rows[0][1]

    as_user(client, kc)
    assert client.get(API + f"live-sessions/{S_A2}/summary").json() == out
    as_user(client, kc, ROHAN)  # learners now read it
    learner_sum = client.get(API + f"live-sessions/{S_A2}/summary").json()
    assert learner_sum["status"] == "published" and learner_sum["summary"] == SUMMARY_TEXT
    assert "SECRET_SUMMARY" not in caplog.text

    with m36.begin() as conn:
        conn.execute(
            text(
                "UPDATE ai_settings SET blocked_modules = blocked_modules || ARRAY['M36']::varchar[] "
                "WHERE tenant_id = 'ten-ls'"
            )
        )
    as_user(client, kc, TEACHER)
    assert publish(client, S_A2, "k-pub").status_code == 409  # M36 blocked for AI: even the replay


def test_live_summaries_sealed_at_rest_and_destroyed_key_blocks_reads(
    client: TestClient, kc: FakeKeycloak, m36: Engine, ai_on: None, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    spec = ENCRYPTED_COLUMNS[("live_summaries", "summary")]
    assert (spec.purpose, spec.field) == ("tenant_data", "live_summaries.summary")
    with m36.connect() as conn:
        raw = conn.scalars(text("SELECT summary FROM live_summaries WHERE id LIKE 'm36-%'")).all()
    assert len(raw) == 3 and all(v.startswith("v1:") for v in raw)
    assert all("SECRET_SUMMARY" not in v and "fractions" not in v for v in raw)

    as_user(client, kc, TEACHER)
    assert client.get(API + f"live-sessions/{S_A2}/summary").json()["summary"] == SUMMARY_TEXT
    as_user(client, kc, ROHAN)
    assert client.get(API + f"live-sessions/{S_A3}/summary").json()["summary"] == SUMMARY_TEXT
    assert "SECRET_SUMMARY" not in caplog.text

    vault: FakeVault = cast(FastAPI, client.app).state.vault
    data_key = key_name("ten-ls", "tenant_data")
    asyncio.run(vault.destroy(data_key))
    cast(FastAPI, client.app).state.field_cipher.forget(data_key)
    as_user(client, kc, TEACHER)
    for res in (
        client.get(API + f"live-sessions/{S_A2}/summary"),
        client.get(API + f"live-sessions/{S_A3}/summary"),
        publish(client, S_A2, "k-destroyed"),
    ):
        assert res.status_code == 500 and res.json()["error"]["code"] == "internal"
        assert "SECRET_SUMMARY" not in res.text


def test_seal_migration_refuses_live_summary_plaintext(m36: Engine) -> None:
    migration = import_module("migrations.versions.0069_seal_live_surveys")
    with m36.connect() as conn, conn.begin() as txn, Operations.context(MigrationContext.configure(conn)):
        migration.downgrade()
        with conn.begin_nested() as sp:
            conn.execute(text("UPDATE live_summaries SET summary = 'Plain fixture' WHERE id = 'm36-sum-draft'"))
            with (
                pytest.raises(DBAPIError, match=r"Plaintext in live_summaries\.summary.*nexus-seed --clear"),
                conn.begin_nested(),
            ):
                migration.upgrade()
            sp.rollback()
        txn.rollback()


@pytest.mark.usefixtures("m36")
def test_module_switch_blocks_all_routes_before_the_body(client: TestClient, kc: FakeKeycloak, m36: Engine) -> None:
    as_user(client, kc)
    switch = text("UPDATE entitlements SET enabled = :on WHERE tenant_id = 'ten-ls' AND module_id = 'M36'")
    with m36.begin() as conn:
        conn.execute(switch, {"on": False})
    try:
        for path in (
            "live-sessions",
            f"live-sessions/{S_A2}",
            f"live-sessions/{S_A2}/joins",
            f"live-sessions/{S_A2}/recordings",
            f"live-sessions/{S_A2}/summary",
        ):
            res = client.get(API + path)
            assert res.status_code == 403 and res.json()["error"]["code"] == "module_disabled", path
        for res in (schedule(client, "not json", "k-off"), publish(client, S_A2, "k-off-2", body="x")):
            assert res.status_code == 403 and res.json()["error"]["code"] == "module_disabled"
    finally:
        with m36.begin() as conn:
            conn.execute(switch, {"on": True})


@pytest.mark.usefixtures("m36")
def test_db_checks_grants_isolation_and_no_secret_columns(m36: Engine, test_db: DbUrls) -> None:
    for sql in (
        "UPDATE live_sessions SET actual_start = now() WHERE id = 'm36-s-a1'",  # scheduled with an actual start
        "UPDATE live_sessions SET scheduled_end = scheduled_start WHERE id = 'm36-s-a1'",
        "UPDATE live_sessions SET host_staff_profile_ids = '{}' WHERE id = 'm36-s-a1'",
        "UPDATE live_sessions SET request_key = 'k' WHERE id = 'm36-s-a1'",  # a key without its scheduler
        "UPDATE live_joins SET left_at = joined_at - interval '1 minute' WHERE id = 'm36-j-host'",
        "UPDATE live_joins SET duration_seconds = 1801 WHERE id = 'm36-j-host'",
        "UPDATE live_recordings SET notice_shown_to_participants = false WHERE id = 'm36-r-ready'",
        "UPDATE live_recordings SET delete_on = '2026-11-19' WHERE id = 'm36-r-ready'",
        "UPDATE live_summaries SET ai_generated = false WHERE id = 'm36-sum-draft'",
        "UPDATE live_summaries SET status = 'published' WHERE id = 'm36-sum-draft'",  # without a person and time
        "UPDATE live_summaries SET recording_id = 'm36-r-a3' WHERE id = 'm36-sum-draft'",  # another session's
        "UPDATE live_summaries SET session_id = 'm36-s-a3' WHERE id = 'm36-sum-draft'",  # one per session
        "UPDATE live_summaries SET summary = 'Plain fixture' WHERE id = 'm36-sum-draft'",
        "UPDATE live_joins SET profile_id = 'rp-rv-helen-staff' WHERE id = 'm36-j-host'",  # another tenant's
    ):
        with pytest.raises(IntegrityError), m36.begin() as conn:
            conn.execute(text(sql))

    app = create_engine(test_db.app_url)
    try:
        for sql in (
            "UPDATE live_summaries SET summary = 'Changed' WHERE id = 'm36-sum-draft'",
            "UPDATE live_sessions SET title = 'Changed' WHERE id = 'm36-s-a1'",
            "DELETE FROM live_recordings WHERE id = 'm36-r-proc'",
            "INSERT INTO live_joins (id, tenant_id, session_id, profile_id, role, joined_at, left_at, "
            "duration_seconds) VALUES ('m36-j-new', 'ten-ls', 'm36-s-a1', 'rp-ls-arjun-staff', 'host', now(), "
            "NULL, 0)",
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

    with m36.connect() as conn:
        for name in TABLES:
            privileges = conn.execute(
                text(
                    "SELECT has_table_privilege('nexus_app', :n, 'SELECT'), has_table_privilege('nexus_app', :n, "
                    "'INSERT'), has_table_privilege('nexus_app', :n, 'UPDATE'), "
                    "has_table_privilege('nexus_app', :n, 'DELETE')"
                ),
                {"n": name},
            ).one()
            assert tuple(privileges) == (True, name == "live_sessions", False, False), name
        columns = conn.execute(
            text(
                "SELECT column_name FROM information_schema.column_privileges WHERE grantee = 'nexus_app' "
                "AND table_name = 'live_summaries' AND privilege_type = 'UPDATE' ORDER BY column_name"
            )
        ).scalars()
        assert list(columns) == ["publish_key", "published_at", "published_by_staff_profile_id", "status"]
        names = conn.execute(
            text("SELECT column_name FROM information_schema.columns WHERE table_name = ANY(:t)"), {"t": list(TABLES)}
        ).scalars()
        for name in names:
            assert not any(word in name for word in ("url", "link", "password", "secret", "token", "storage")), name


def test_models_match_the_migration_with_forced_rls(test_db: DbUrls) -> None:
    engine = create_engine(test_db.owner_url)
    try:
        with engine.connect() as conn:
            inspector = inspect(conn)
            for model in (LiveSession, LiveJoin, LiveRecording, LiveSummary):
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
