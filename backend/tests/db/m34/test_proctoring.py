"""M34 proctoring on the real database: settings, sessions, flags and recording reads, the two staff decisions with
replays and conflicts, access per role, module switch, tenant isolation, column grants and no biometric storage
(NEX-285)."""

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
from nexus.modules.m34.models import ProctoringFlag, ProctoringSession, ProctoringSettings, RecordingSegment
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.fake_keycloak import FakeKeycloak

API = "/api/v1/"
REVIEWER = {"email": "reviewer.m34@littlesteps.example.edu", "sub": "kc-reviewer-m34"}
NOSTAFF = {"email": "nostaff.m34@littlesteps.example.edu", "sub": "kc-nostaff-m34"}
LEARNER = {"email": "rohan.m34@littlesteps.example.edu", "sub": "kc-rohan-m34"}
TEACHER = {"email": "arjun.mehta@littlesteps.example.edu", "sub": "kc-arjun"}
GUARDIAN = {"email": "sunita.rao@family.test", "sub": "kc-sunita"}
T_MAIN, T_NOID, T_BARE, T_RV = "m34-t-main", "m34-t-noid", "m34-t-bare", "m34-t-rv"
S_ROHAN, S_KAVYA, S_DONE, S_NOID, S_RV = "m34-s-rohan", "m34-s-kavya", "m34-s-done", "m34-s-noid", "m34-s-rv"
F_TAB, F_AI, F_DONE, F_RV = "m34-f-tab", "m34-f-ai", "m34-f-done", "m34-f-rv"
REC_1, REC_2 = "m34-r-1", "m34-r-2"
REASON = "SECRET_REASON Left the test window"
NOTE = "SECRET_NOTE learner looked away"
DONE_NOTE = "SECRET_DONE confirmed false alarm"
VALID_CIPHER = "v1:1:YWJj:ZGVm"
SEALED_COLS = (("proctoring_flags", "reason"), ("proctoring_flags", "review_note"))
SETTINGS_KEYS = {
    "tenantId",
    "testId",
    "provider",
    "identityCheck",
    "browserLock",
    "recording",
    "retentionDays",
    "aiFlagging",
    "noticeVersion",
    "updatedByStaffProfileId",
    "updatedAt",
}
SESSION_KEYS = {
    "id",
    "tenantId",
    "testId",
    "attemptId",
    "learnerId",
    "status",
    "noticeVersion",
    "noticeAcceptedAt",
    "identityResult",
    "identityCheckedByStaffProfileId",
    "identityCheckedAt",
    "startedAt",
    "endedAt",
}
SEGMENT_KEYS = {"id", "tenantId", "sessionId", "kind", "startedAt", "endedAt", "sizeBytes", "deleteOn"}
FLAG_KEYS = {
    "id",
    "tenantId",
    "sessionId",
    "kind",
    "source",
    "aiGenerated",
    "confidenceBps",
    "reason",
    "occurredAt",
    "offsetSeconds",
    "review",
    "reviewedByStaffProfileId",
    "reviewedAt",
    "reviewNote",
}
BIOMETRIC = ("face", "biometric", "gaze", "emotion", "photo", "image", "template", "match", "score", "url", "storage")
TABLES = ("proctoring_settings", "proctoring_sessions", "recording_segments", "proctoring_flags")


def csrf(client: TestClient, key: str | None = None) -> dict[str, str]:
    headers = {CSRF_HEADER: client.cookies.get(CSRF_COOKIE) or ""}
    return headers if key is None else {**headers, "Idempotency-Key": key}


def ids(res: Any) -> list[str]:
    assert res.status_code == 200, res.text
    return [row["id"] for row in res.json()["items"]]


def patch(client: TestClient, path: str, body: Any, key: str | None) -> Any:
    raw = body if isinstance(body, str) else json.dumps(body)
    headers = {**csrf(client, key), "Content-Type": "application/json"}
    return client.patch(API + path, content=raw, headers=headers)


def audits(engine: Engine, target_id: str) -> list[Any]:
    with engine.connect() as conn:
        return list(
            conn.execute(
                text("SELECT action, changes::text FROM audit_events WHERE target_id = :id ORDER BY seq"),
                {"id": target_id},
            )
        )


def _seal(vault: Vault, tenant_id: str, field: str, value: str) -> str:
    return asyncio.run(FieldCipher(vault).encrypt(key_name(tenant_id, "tenant_data"), field, value))


def _seed(conn: Any, vault: Vault) -> list[str]:
    added = list(
        conn.execute(
            text(
                "INSERT INTO entitlements (tenant_id, module_id, enabled, source, expires_at) "
                "SELECT t, 'M34', true, 'plan', NULL FROM unnest(ARRAY['ten-ls', 'ten-rv']) AS t "
                "ON CONFLICT (tenant_id, module_id) DO NOTHING RETURNING tenant_id"
            )
        ).scalars()
    )
    for pid, rpid, kind in (("per-m34-reviewer", "rp-m34-reviewer-staff", "staff"), ("per-m34-nostaff", None, None)):
        conn.execute(
            text(
                "INSERT INTO people (id, tenant_id, legal_name, is_minor, preferred_locale, retention_state) "
                "VALUES (:p, 'ten-ls', 'M34 Person', false, 'en-IN', 'active')"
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
        ("role-m34-review", ("m34.flag.review",)),
        ("role-m34-manage", ("m34.flag.review", "m34.proctoring.manage")),
    ):
        conn.execute(
            text(
                "INSERT INTO roles (id, tenant_id, name, system, allowed_scope_kinds) "
                "VALUES (:r, 'ten-ls', :r, false, ARRAY['own']::varchar[])"
            ),
            {"r": role_id},
        )
        for perm in perms:
            conn.execute(
                text("INSERT INTO role_permissions (role_id, permission_code, tenant_id) VALUES (:r, :p, 'ten-ls')"),
                {"r": role_id, "p": perm},
            )
    for uid, pid, email, role_id in (
        ("usr-m34-reviewer", "per-m34-reviewer", REVIEWER["email"], "role-m34-review"),
        ("usr-m34-nostaff", "per-m34-nostaff", NOSTAFF["email"], "role-m34-manage"),
        ("usr-m34-rohan", "per-ls-rohan", LEARNER["email"], "role-ls-learner"),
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
    for lid, rpid, tenant, ins in (
        ("m34-l-rohan", "rp-ls-rohan-learner", "ten-ls", "ins-ls"),
        ("m34-l-kavya", "rp-ls-kavya-learner", "ten-ls", "ins-ls"),
        ("m34-l-ishaan", "rp-ls-ishaan-learner", "ten-ls", "ins-ls"),
        ("m34-l-anaya", "rp-ls-anaya-learner", "ten-ls", "ins-ls"),
        ("m34-l-rv", "rp-rv-oliver-learner", "ten-rv", "ins-rv"),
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
    now = datetime.now(UTC)
    for tid, tenant in ((T_MAIN, "ten-ls"), (T_NOID, "ten-ls"), (T_BARE, "ten-ls"), (T_RV, "ten-rv")):
        conn.execute(
            text(
                "INSERT INTO online_tests (id, tenant_id, course_space_id, assessment_id, title, mode, sections, "
                "time_limit_minutes, opens_at, closes_at, attempts_allowed, shuffle_options, show_results, "
                "pass_mark_bps, proctored, status) VALUES (:id, :t, NULL, NULL, 'Proctored', 'graded', "
                '\'[{"id": "s1", "title": "S", "itemIds": ["q"], "pool": null}]\'::jsonb, 30, :op, :cl, '
                "1, false, 'manual', NULL, true, 'open')"
            ),
            {"id": tid, "t": tenant, "op": now - timedelta(days=1), "cl": now + timedelta(days=1)},
        )
    settings_sql = text(
        "INSERT INTO proctoring_settings (id, tenant_id, test_id, provider, identity_check, browser_lock, recording, "
        "retention_days, ai_flagging, notice_version, updated_by_staff_profile_id, updated_at) VALUES "
        "(:id, :t, :test, 'demo', :idc, true, 'screen_and_camera', 30, true, 'v2', :by, :at)"
    )
    for sid, tenant, test, idc, editor in (
        ("m34-set-main", "ten-ls", T_MAIN, "staff_photo_match", "rp-ls-priya-staff"),
        ("m34-set-noid", "ten-ls", T_NOID, "none", "rp-ls-priya-staff"),
        ("m34-set-rv", "ten-rv", T_RV, "id_document_view", "rp-rv-helen-staff"),
    ):
        conn.execute(settings_sql, {"id": sid, "t": tenant, "test": test, "idc": idc, "by": editor, "at": now})
    started = now - timedelta(hours=2)
    for n, (sid, tenant, test, learner, idr, checker) in enumerate(
        (
            (S_ROHAN, "ten-ls", T_MAIN, "m34-l-rohan", "pending", None),
            (S_KAVYA, "ten-ls", T_MAIN, "m34-l-kavya", "pending", None),
            (S_DONE, "ten-ls", T_MAIN, "m34-l-ishaan", "verified", "rp-ls-priya-staff"),
            (S_NOID, "ten-ls", T_NOID, "m34-l-anaya", "pending", None),
            (S_RV, "ten-rv", T_RV, "m34-l-rv", "pending", None),
        ),
        start=1,
    ):
        conn.execute(
            text(
                "INSERT INTO test_attempts (id, tenant_id, test_id, learner_id, attempt_number, status, started_at, "
                "submitted_at, score_points, max_points, client_id, device_id) VALUES (:id, :t, :test, :l, 1, "
                "'submitted', :st, :sub, NULL, 5.0, :cid, NULL)"
            ),
            {
                "id": f"{sid}-att",
                "t": tenant,
                "test": test,
                "l": learner,
                "st": started,
                "sub": started + timedelta(minutes=30),
                "cid": f"{n:08x}-0285-4285-8285-{n:012x}",
            },
        )
        conn.execute(
            text(
                "INSERT INTO proctoring_sessions (id, tenant_id, test_id, attempt_id, learner_id, status, "
                "notice_version, notice_accepted_at, identity_result, identity_checked_by_staff_profile_id, "
                "identity_checked_at, started_at, ended_at, identity_key) VALUES (:id, :t, :test, :att, :l, 'ended', "
                "'v2', :st, :idr, :by, :at, :st, :end, NULL)"
            ),
            {
                "id": sid,
                "t": tenant,
                "test": test,
                "att": f"{sid}-att",
                "l": learner,
                "idr": idr,
                "by": checker,
                "at": started + timedelta(minutes=1) if checker else None,
                "st": started,
                "end": started + timedelta(minutes=30),
            },
        )
    flag_sql = text(
        "INSERT INTO proctoring_flags (id, tenant_id, session_id, kind, source, ai_generated, confidence_bps, reason, "
        "occurred_at, offset_seconds, review, reviewed_by_staff_profile_id, reviewed_at, review_note, decision_key) "
        "VALUES (:id, :t, :s, :k, :src, :ai, :conf, :reason, :at, 120, :rev, :by, :rat, :note, NULL)"
    )
    occurred = started + timedelta(minutes=2)
    for fid, tenant, sess, kind, src, conf, rev, reviewer, review_note in (
        (F_TAB, "ten-ls", S_ROHAN, "tab_switch", "browser", None, "pending", None, None),
        (F_AI, "ten-ls", S_ROHAN, "another_person_visible", "ai", 7200, "pending", None, None),
        (F_DONE, "ten-ls", S_KAVYA, "window_blur", "browser", None, "dismissed", "rp-ls-priya-staff", DONE_NOTE),
        (F_RV, "ten-rv", S_RV, "copy_paste", "staff", None, "pending", None, None),
    ):
        conn.execute(
            flag_sql,
            {
                "id": fid,
                "t": tenant,
                "s": sess,
                "k": kind,
                "src": src,
                "ai": src == "ai",
                "conf": conf,
                "reason": _seal(vault, tenant, "proctoring_flags.reason", REASON),
                "at": occurred,
                "rev": rev,
                "by": reviewer,
                "rat": occurred + timedelta(hours=1) if reviewer else None,
                "note": None
                if review_note is None
                else _seal(vault, tenant, "proctoring_flags.review_note", review_note),
            },
        )
    for rid, kind in ((REC_1, "screen"), (REC_2, "camera")):
        conn.execute(
            text(
                "INSERT INTO recording_segments (id, tenant_id, session_id, kind, started_at, ended_at, size_bytes, "
                "delete_on) VALUES (:id, 'ten-ls', :s, :k, :st, :end, 5000000, :del)"
            ),
            {
                "id": rid,
                "s": S_ROHAN,
                "k": kind,
                "st": started,
                "end": started + timedelta(minutes=30),
                "del": (started + timedelta(days=30)).date(),
            },
        )
    return added


@pytest.fixture
def m34(test_db: DbUrls, client: TestClient) -> Iterator[Engine]:
    vault: Vault = cast(FastAPI, client.app).state.vault
    engine = create_engine(test_db.owner_url)
    with engine.begin() as conn:
        added = _seed(conn, vault)
    try:
        yield engine
    finally:
        with engine.begin() as conn:
            for table, col, pat in (
                ("proctoring_flags", "id", "m34-%"),
                ("recording_segments", "id", "m34-%"),
                ("proctoring_sessions", "id", "m34-%"),
                ("proctoring_settings", "id", "m34-%"),
                ("test_attempts", "id", "m34-%"),
                ("online_tests", "id", "m34-%"),
                ("learners", "id", "m34-%"),
                ("idempotency_keys", "user_id", "usr-m34-%"),
                ("idempotency_keys", "user_id", "usr-ls-priya"),
                ("sessions", "user_id", "usr-m34-%"),
                ("role_assignments", "user_id", "usr-m34-%"),
                ("role_permissions", "role_id", "role-m34-%"),
                ("roles", "id", "role-m34-%"),
                ("users", "id", "usr-m34-%"),
                ("role_profiles", "id", "rp-m34-%"),
                ("people", "id", "per-m34-%"),
            ):
                conn.execute(text(f"DELETE FROM {table} WHERE {col} LIKE :p"), {"p": pat})  # noqa: S608
            conn.execute(text("DELETE FROM entitlements WHERE module_id = 'M34' AND tenant_id = ANY(:t)"), {"t": added})
        engine.dispose()


@pytest.mark.usefixtures("m34")
def test_reads_paging_shapes_and_access(client: TestClient, kc: FakeKeycloak) -> None:
    sign_in(client, kc)  # owner: both M34 permissions and an active staff profile
    res = client.get(API + f"online-tests/{T_MAIN}/proctoring")
    assert res.status_code == 200, res.text
    body = res.json()
    assert set(body) == SETTINGS_KEYS and (body["testId"], body["retentionDays"], body["provider"]) == (
        T_MAIN,
        30,
        "demo",
    )
    for missing in ("missing", T_RV, T_BARE):  # unknown, foreign (RLS) and unconfigured tests
        assert client.get(API + f"online-tests/{missing}/proctoring").status_code == 404

    assert ids(client.get(API + "proctoring-sessions")) == [S_DONE, S_KAVYA, S_NOID, S_ROHAN]
    assert ids(client.get(API + "proctoring-sessions", params={"testId": T_NOID})) == [S_NOID]
    for missing in ("missing", T_RV):
        assert client.get(API + "proctoring-sessions", params={"testId": missing}).status_code == 404
    paged = client.get(API + "proctoring-sessions", params={"page": 2, "pageSize": 1}).json()
    assert ([row["id"] for row in paged["items"]], paged["total"]) == ([S_KAVYA], 4)
    assert client.get(API + "proctoring-sessions", params={"pageSize": 0}).status_code == 400
    sessions = client.get(API + "proctoring-sessions").json()["items"]
    assert all(set(row) == SESSION_KEYS for row in sessions)

    flags = client.get(API + f"proctoring-sessions/{S_ROHAN}/flags")
    assert ids(flags) == [F_AI, F_TAB]
    ai = flags.json()["items"][0]
    assert set(ai) == FLAG_KEYS and (ai["aiGenerated"], ai["confidenceBps"], ai["review"]) == (True, 7200, "pending")
    recs = client.get(API + f"proctoring-sessions/{S_ROHAN}/recordings")
    assert ids(recs) == [REC_1, REC_2]
    assert all(set(row) == SEGMENT_KEYS for row in recs.json()["items"])
    assert recs.json()["items"][0]["deleteOn"].count("-") == 2
    for missing in ("missing", S_RV):
        assert client.get(API + f"proctoring-sessions/{missing}/flags").status_code == 404
        assert client.get(API + f"proctoring-sessions/{missing}/recordings").status_code == 404

    client.cookies.clear()
    sign_in(client, kc, **REVIEWER)  # review only: sessions, flags and recordings, never settings or identity
    assert ids(client.get(API + "proctoring-sessions")) == [S_DONE, S_KAVYA, S_NOID, S_ROHAN]
    assert ids(client.get(API + f"proctoring-sessions/{S_ROHAN}/flags")) == [F_AI, F_TAB]
    assert client.get(API + f"online-tests/{T_MAIN}/proctoring").status_code == 403
    res = patch(client, f"proctoring-sessions/{S_ROHAN}/identity", {"result": "verified"}, "k-rev-id")
    assert res.status_code == 403

    for who in (TEACHER, GUARDIAN, LEARNER):  # no M34 permission
        client.cookies.clear()
        sign_in(client, kc, **who)
        for path in (
            f"online-tests/{T_MAIN}/proctoring",
            "proctoring-sessions",
            f"proctoring-sessions/{S_ROHAN}/flags",
            f"proctoring-sessions/{S_ROHAN}/recordings",
        ):
            assert client.get(API + path).status_code == 403, (who, path)
        assert patch(client, f"proctoring-flags/{F_TAB}/review", "{", "k-x").status_code == 403
        assert patch(client, f"proctoring-sessions/{S_ROHAN}/identity", "{", "k-x").status_code == 403


@pytest.mark.usefixtures("m34")
def test_flag_review_decisions_replays_and_privacy(
    client: TestClient, kc: FakeKeycloak, m34: Engine, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    sign_in(client, kc, **NOSTAFF)  # manager without a staff profile: may read, may not decide
    assert ids(client.get(API + f"proctoring-sessions/{S_ROHAN}/flags")) == [F_AI, F_TAB]
    res = patch(client, f"proctoring-flags/{F_TAB}/review", {"review": "dismissed", "note": None}, "k-ns")
    assert res.status_code == 403

    client.cookies.clear()
    sign_in(client, kc, **REVIEWER)
    assert (
        patch(client, f"proctoring-flags/{F_TAB}/review", {"review": "dismissed", "note": None}, None).status_code
        == 400
    )
    for missing in ("missing", F_RV):
        assert patch(client, f"proctoring-flags/{missing}/review", "{", "k-404").status_code == 404
    assert patch(client, f"proctoring-flags/{F_DONE}/review", "not json", "k-done").status_code == 409
    for n, (bad, paths) in enumerate(
        (
            ("not json", ["body"]),
            ({"review": "upheld", "note": None}, ["note"]),
            ({"review": "upheld", "note": "   "}, ["note"]),
            ({"review": "pending", "note": NOTE}, ["review"]),
            ({"review": "dismissed", "note": NOTE * 40}, ["note"]),
            ({"review": "dismissed", "note": NOTE, "extra": 1}, ["body"]),
            ({"review": "dismissed"}, ["note"]),
        )
    ):
        res = patch(client, f"proctoring-flags/{F_TAB}/review", bad, f"k-bad-{n}")
        assert res.status_code == 422, (bad, res.text)
        assert [d["path"] for d in res.json()["error"]["details"]] == paths, bad
        assert "SECRET_NOTE" not in res.text

    res = patch(client, f"proctoring-flags/{F_TAB}/review", {"review": "upheld", "note": f"  {NOTE}  "}, "k-up")
    assert res.status_code == 200, res.text
    flag = res.json()
    assert set(flag) == FLAG_KEYS
    assert (flag["reason"], flag["review"], flag["reviewNote"], flag["reviewedByStaffProfileId"]) == (
        REASON,
        "upheld",
        NOTE,
        "rp-m34-reviewer-staff",
    )
    assert flag["reviewedAt"].endswith("Z")
    with m34.connect() as conn:
        stored_note = conn.scalar(text("SELECT review_note FROM proctoring_flags WHERE id = :id"), {"id": F_TAB})
        cached = conn.scalar(text("SELECT response::text FROM idempotency_keys WHERE key = 'k-up'"))
    assert isinstance(stored_note, str) and stored_note.startswith("v1:") and "SECRET_NOTE" not in stored_note
    assert isinstance(cached, str) and "SECRET_NOTE" not in cached and "SECRET_REASON" not in cached
    # Replay inside the key window (guard) and after it (stored `decision_key`): same row, no second audit.
    assert (
        patch(client, f"proctoring-flags/{F_TAB}/review", {"review": "upheld", "note": f"  {NOTE}  "}, "k-up").json()
        == flag
    )
    with m34.begin() as conn:
        conn.execute(text("DELETE FROM idempotency_keys WHERE user_id = 'usr-m34-reviewer'"))
    replay = patch(client, f"proctoring-flags/{F_TAB}/review", {"review": "dismissed", "note": None}, "k-up")
    assert replay.status_code == 200 and replay.json() == flag
    assert (
        patch(client, f"proctoring-flags/{F_TAB}/review", {"review": "dismissed", "note": None}, "k-2").status_code
        == 409
    )

    rows = audits(m34, F_TAB)
    assert [row[0] for row in rows] == ["m34.flag.reviewed"]
    assert "SECRET_NOTE" not in rows[0][1] and '"note"' in rows[0][1]

    client.cookies.clear()
    sign_in(client, kc)  # another staff member reusing the key after its 24 h window is a new decision: conflict
    with m34.begin() as conn:
        conn.execute(text("DELETE FROM idempotency_keys WHERE key = 'k-up'"))
    assert (
        patch(client, f"proctoring-flags/{F_TAB}/review", {"review": "dismissed", "note": None}, "k-up").status_code
        == 409
    )
    future = datetime.now(UTC) + timedelta(minutes=5)  # a device clock running ahead: review time never precedes it
    with m34.begin() as conn:
        conn.execute(text("UPDATE proctoring_flags SET occurred_at = :at WHERE id = :id"), {"at": future, "id": F_AI})
    res = patch(client, f"proctoring-flags/{F_AI}/review", {"review": "dismissed", "note": None}, "k-ai")
    assert res.status_code == 200 and (res.json()["review"], res.json()["reviewNote"]) == ("dismissed", None)
    assert res.json()["reviewedAt"] == res.json()["occurredAt"]

    with m34.connect() as conn:  # the attempt and its score never change
        attempt = conn.execute(
            text("SELECT status, score_points FROM test_attempts WHERE id = :id"), {"id": f"{S_ROHAN}-att"}
        ).one()
    assert tuple(attempt) == ("submitted", None)
    assert "SECRET_NOTE" not in caplog.text and "SECRET_REASON" not in caplog.text


def test_flags_sealed_at_rest_and_sensitive_read_audited(
    client: TestClient, kc: FakeKeycloak, m34: Engine, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    for pair in SEALED_COLS:
        assert ENCRYPTED_COLUMNS[pair].purpose == "tenant_data"
        assert ENCRYPTED_COLUMNS[pair].field == ".".join(pair)
    with m34.connect() as conn:
        for table, column in SEALED_COLS:
            values = conn.scalars(
                text(f"SELECT {column} FROM {table} WHERE id LIKE 'm34-%' AND {column} IS NOT NULL")  # noqa: S608
            ).all()
            assert values and all(v.startswith("v1:") for v in values), (table, column)
            for plain in (REASON, NOTE, DONE_NOTE):
                assert all(plain not in v for v in values)
        before = int(
            conn.scalar(text("SELECT count(*) FROM audit_events WHERE action = 'm34.flag.sensitiveRead'")) or 0
        )

    sign_in(client, kc)
    rohan_flags = client.get(API + f"proctoring-sessions/{S_ROHAN}/flags").json()["items"]
    assert [(f["id"], f["reason"], f["reviewNote"]) for f in rohan_flags] == [
        (F_AI, REASON, None),
        (F_TAB, REASON, None),
    ]
    kavya_flags = client.get(API + f"proctoring-sessions/{S_KAVYA}/flags").json()["items"]
    assert [(f["id"], f["reason"], f["reviewNote"]) for f in kavya_flags] == [(F_DONE, REASON, DONE_NOTE)]
    assert client.get(API + f"proctoring-sessions/{S_DONE}/flags").json()["items"] == []
    assert (
        client.get(API + f"proctoring-sessions/{S_ROHAN}/flags", params={"page": 2, "pageSize": 10}).json()["items"]
        == []
    )
    with m34.connect() as conn:
        events = conn.execute(
            text(
                "SELECT target_type, target_id, changes::text FROM audit_events "
                "WHERE action = 'm34.flag.sensitiveRead' ORDER BY seq"
            )
        ).all()[before:]
        leaked = conn.scalar(
            text(
                "SELECT count(*) FROM audit_events WHERE changes::text LIKE '%SECRET_REASON%' "
                "OR changes::text LIKE '%SECRET_DONE%'"
            )
        )
    assert [tuple(r) for r in events] == [("proctoringSession", S_ROHAN, "[]"), ("proctoringSession", S_KAVYA, "[]")]
    assert leaked == 0
    for plain in (REASON, DONE_NOTE):
        assert plain not in caplog.text


def test_destroyed_key_blocks_sealed_flag_reads_and_writes(client: TestClient, kc: FakeKeycloak, m34: Engine) -> None:
    sign_in(client, kc, **REVIEWER)
    res = patch(client, f"proctoring-flags/{F_TAB}/review", {"review": "upheld", "note": NOTE}, "k-destroy")
    assert res.status_code == 200
    with m34.begin() as conn:
        conn.execute(text("DELETE FROM idempotency_keys WHERE key = 'k-destroy'"))

    vault: FakeVault = cast(FastAPI, client.app).state.vault
    data_key = key_name("ten-ls", "tenant_data")
    asyncio.run(vault.destroy(data_key))
    cast(FastAPI, client.app).state.field_cipher.forget(data_key)

    for res in (
        client.get(API + f"proctoring-sessions/{S_ROHAN}/flags"),
        patch(client, f"proctoring-flags/{F_TAB}/review", {"review": "upheld", "note": NOTE}, "k-destroy"),
        patch(client, f"proctoring-flags/{F_AI}/review", {"review": "upheld", "note": NOTE}, "k-destroy-write"),
    ):
        assert res.status_code == 500 and res.json()["error"]["code"] == "internal"
        assert "SECRET_REASON" not in res.text and "SECRET_NOTE" not in res.text


def test_seal_migration_refuses_proctoring_plaintext(m34: Engine) -> None:
    migration = import_module("migrations.versions.0067_seal_tutor_proctoring")
    with m34.connect() as conn, conn.begin() as txn, Operations.context(MigrationContext.configure(conn)):
        migration.downgrade()
        col_type = conn.scalar(
            text(
                "SELECT data_type FROM information_schema.columns "
                "WHERE table_name = 'proctoring_flags' AND column_name = 'reason'"
            )
        )
        assert col_type == "text"
        for table, column, row_id in (
            ("proctoring_flags", "reason", F_TAB),
            ("proctoring_flags", "review_note", F_DONE),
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


@pytest.mark.usefixtures("m34")
def test_identity_decisions(client: TestClient, kc: FakeKeycloak, m34: Engine) -> None:
    sign_in(client, kc, **NOSTAFF)
    assert patch(client, f"proctoring-sessions/{S_ROHAN}/identity", {"result": "verified"}, "k-ns").status_code == 403

    client.cookies.clear()
    sign_in(client, kc)
    assert patch(client, f"proctoring-sessions/{S_ROHAN}/identity", {"result": "verified"}, None).status_code == 400
    for missing in ("missing", S_RV):
        assert patch(client, f"proctoring-sessions/{missing}/identity", "{", "k-404").status_code == 404
    for decided in (S_DONE, S_NOID):  # already decided; test without an identity check
        assert patch(client, f"proctoring-sessions/{decided}/identity", "{", f"k-{decided}").status_code == 409
    for n, (bad, paths) in enumerate((("{", ["body"]), ({"result": "pending"}, ["result"]), ({}, ["result"]))):
        res = patch(client, f"proctoring-sessions/{S_ROHAN}/identity", bad, f"k-bad-{n}")
        assert res.status_code == 422 and [d["path"] for d in res.json()["error"]["details"]] == paths, res.text

    res = patch(client, f"proctoring-sessions/{S_ROHAN}/identity", {"result": "not_verified"}, "k-id")
    assert res.status_code == 200, res.text
    session = res.json()
    assert set(session) == SESSION_KEYS
    assert (session["identityResult"], session["identityCheckedByStaffProfileId"]) == (
        "not_verified",
        "rp-ls-priya-staff",
    )
    with m34.begin() as conn:
        conn.execute(text("DELETE FROM idempotency_keys WHERE user_id = 'usr-ls-priya'"))
    replay = patch(client, f"proctoring-sessions/{S_ROHAN}/identity", {"result": "verified"}, "k-id")
    assert replay.status_code == 200 and replay.json() == session
    assert patch(client, f"proctoring-sessions/{S_ROHAN}/identity", {"result": "verified"}, "k-2").status_code == 409
    rows = [row for row in audits(m34, S_ROHAN) if row[0] != "m34.flag.sensitiveRead"]
    assert [row[0] for row in rows] == ["m34.identity.decided"] and '"result"' in rows[0][1]


@pytest.mark.usefixtures("m34")
def test_module_switch_blocks_all_routes_before_the_body(client: TestClient, kc: FakeKeycloak, m34: Engine) -> None:
    sign_in(client, kc)
    switch = text("UPDATE entitlements SET enabled = :on WHERE tenant_id = 'ten-ls' AND module_id = 'M34'")
    with m34.begin() as conn:
        conn.execute(switch, {"on": False})
    try:
        for path in (
            f"online-tests/{T_MAIN}/proctoring",
            "proctoring-sessions",
            f"proctoring-sessions/{S_ROHAN}/flags",
        ):
            res = client.get(API + path)
            assert res.status_code == 403 and res.json()["error"]["code"] == "module_disabled"
        for path in (f"proctoring-flags/{F_TAB}/review", f"proctoring-sessions/{S_ROHAN}/identity"):
            res = patch(client, path, "not json", "k-off")
            assert res.status_code == 403 and res.json()["error"]["code"] == "module_disabled"
    finally:
        with m34.begin() as conn:
            conn.execute(switch, {"on": True})


@pytest.mark.usefixtures("m34")
def test_db_checks_grants_and_no_biometric_columns(m34: Engine, test_db: DbUrls) -> None:
    flag_sql = (
        "INSERT INTO proctoring_flags (id, tenant_id, session_id, kind, source, ai_generated, confidence_bps, reason, "
        "occurred_at, offset_seconds, review, reviewed_by_staff_profile_id, reviewed_at, review_note) VALUES "
        "('m34-f-bad', 'ten-ls', :s, 'other', :src, :ai, :conf, :reason, now(), 0, :rev, :by, :at, :note)"
    )
    later = datetime.now(UTC) + timedelta(days=1)
    priya = "rp-ls-priya-staff"
    for bad in (
        {
            "src": "ai",
            "ai": True,
            "conf": None,
            "rev": "pending",
            "by": None,
            "at": None,
            "note": None,
        },  # no confidence
        {"src": "browser", "ai": True, "conf": None, "rev": "pending", "by": None, "at": None, "note": None},
        {
            "src": "browser",
            "ai": False,
            "conf": None,
            "rev": "upheld",
            "by": priya,
            "at": None,
            "note": VALID_CIPHER,
        },  # no time
        {"src": "browser", "ai": False, "conf": None, "rev": "upheld", "by": priya, "at": later, "note": None},
    ):
        with pytest.raises(IntegrityError), m34.begin() as conn:
            conn.execute(text(flag_sql), {"s": S_ROHAN, "reason": VALID_CIPHER, **bad})
    for sql in (
        "UPDATE proctoring_settings SET retention_days = NULL WHERE id = 'm34-set-main'",
        "UPDATE proctoring_flags SET reason = 'Plain fixture' WHERE id = 'm34-f-tab'",
        "UPDATE proctoring_flags SET review_note = 'Plain fixture' WHERE id = 'm34-f-done'",
    ):
        with pytest.raises(IntegrityError), m34.begin() as conn:
            conn.execute(text(sql))

    app = create_engine(test_db.app_url)
    try:
        with pytest.raises(DBAPIError, match="permission denied"), app.begin() as conn:
            conn.execute(text("SELECT set_config('app.tenant_id', 'ten-ls', true)"))
            conn.execute(text("UPDATE proctoring_flags SET reason = 'Changed' WHERE id = :id"), {"id": F_TAB})
        with pytest.raises(DBAPIError, match="permission denied"), app.begin() as conn:
            conn.execute(text("SELECT set_config('app.tenant_id', 'ten-ls', true)"))
            conn.execute(text("DELETE FROM recording_segments WHERE id = :id"), {"id": REC_1})
        with app.begin() as conn:  # RLS: another tenant's rows are invisible to the app role
            conn.execute(text("SELECT set_config('app.tenant_id', 'ten-ls', true)"))
            assert conn.scalar(text("SELECT count(*) FROM proctoring_flags WHERE id = :id"), {"id": F_RV}) == 0
    finally:
        app.dispose()

    with m34.connect() as conn:
        inspector = inspect(conn)
        for name in TABLES:
            columns = [c["name"] for c in inspector.get_columns(name)]
            assert not [c for c in columns if any(word in c for word in BIOMETRIC)], name
            privileges = conn.execute(
                text(
                    "SELECT has_table_privilege('nexus_app', :n, 'SELECT'), has_table_privilege('nexus_app', :n, "
                    "'INSERT'), has_table_privilege('nexus_app', :n, 'UPDATE'), "
                    "has_table_privilege('nexus_app', :n, 'DELETE')"
                ),
                {"n": name},
            ).one()
            assert tuple(privileges) == (True, False, False, False), name
        updatable = {
            (table, column)
            for table in TABLES
            for column in (c["name"] for c in inspector.get_columns(table))
            if conn.scalar(
                text("SELECT has_column_privilege('nexus_app', :t, :c, 'UPDATE')"), {"t": table, "c": column}
            )
        }
        assert updatable == {
            ("proctoring_flags", "review"),
            ("proctoring_flags", "reviewed_by_staff_profile_id"),
            ("proctoring_flags", "reviewed_at"),
            ("proctoring_flags", "review_note"),
            ("proctoring_flags", "decision_key"),
            ("proctoring_sessions", "identity_result"),
            ("proctoring_sessions", "identity_checked_by_staff_profile_id"),
            ("proctoring_sessions", "identity_checked_at"),
            ("proctoring_sessions", "identity_key"),
        }


def test_models_match_the_migration_with_forced_rls(test_db: DbUrls) -> None:
    engine = create_engine(test_db.owner_url)
    try:
        with engine.connect() as conn:
            inspector = inspect(conn)
            for model in (ProctoringSettings, ProctoringSession, RecordingSegment, ProctoringFlag):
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
                rls = conn.execute(
                    text("SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE oid = to_regclass(:n)"),
                    {"n": name},
                ).one()
                assert tuple(rls) == (True, True)
                policy = conn.scalar(text("SELECT policyname FROM pg_policies WHERE tablename = :n"), {"n": name})
                assert policy == "tenant_isolation"
    finally:
        engine.dispose()
