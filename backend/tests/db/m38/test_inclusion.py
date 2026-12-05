"""M38 on the real database: reads per role (manager, coordinator, team member, other staff, a team member whose staff
profile ended, a guardian) with need-to-know visibility, the two staff writes with their order of checks, replays and
the institution's date (D103), the module switch, tenant isolation, database checks, grants and no plan text or note
in logs or audit (NEX-305)."""

import asyncio
import json
import logging
from collections.abc import Iterator
from datetime import UTC, datetime
from importlib import import_module
from typing import Any, cast
from unittest.mock import AsyncMock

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
from nexus.core.vault import FakeVault, KeyDestroyed, Vault, key_name
from nexus.modules.m38 import service as m38_service
from nexus.modules.m38 import writes as m38_writes
from nexus.modules.m38.models import (
    SupportAccommodation,
    SupportGoal,
    SupportGoalProgress,
    SupportPlan,
    SupportSession,
)
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.db.m13 import test_learner_records as m13
from tests.fake_keycloak import FakeKeycloak

API = "/api/v1/"
# 01:30 on 3 December in Little Steps' zone (Asia/Kolkata), still 2 December in UTC (D103).
FROZEN = datetime(2026, 12, 2, 20, 0, tzinfo=UTC)
ARJUN = {"email": "arjun.mehta@littlesteps.example.edu", "sub": "kc-arjun"}  # teacher: m38.plan.read
SUNITA = {"email": "sunita.rao@family.test", "sub": "kc-sunita"}  # guardian of Rohan: no M38 permission
TEAM = {"email": "team.m38@littlesteps.example.edu", "sub": "kc-team-m38"}
OTHER = {"email": "other.m38@littlesteps.example.edu", "sub": "kc-other-m38"}
ENDED = {"email": "ended.m38@littlesteps.example.edu", "sub": "kc-ended-m38"}
NOSTAFF = {"email": "nostaff.m38@littlesteps.example.edu", "sub": "kc-nostaff-m38"}
NEWSTAFF = {"email": "new.m38@littlesteps.example.edu", "sub": "kc-new-m38"}
LATER = {"email": "later.m38@littlesteps.example.edu", "sub": "kc-later-m38"}
ROHAN_L, ISHAAN_L, ANAYA_L, KAVYA_L, OLIVER_L = (
    "m38-l-rohan",
    "m38-l-ishaan",
    "m38-l-anaya",
    "m38-l-kavya",
    "m38-l-oliver",
)
PRIYA_STAFF, ARJUN_STAFF, RV_STAFF = "rp-ls-priya-staff", "rp-ls-arjun-staff", "rp-rv-helen-staff"
TEAM_STAFF, NEW_STAFF, LATER_STAFF, ENDED_STAFF = (
    "rp-m38-team-staff",
    "rp-m38-new-staff",
    "rp-m38-later-staff",
    "rp-m38-ended-staff",
)
PL1, PL2, PL3, PL4, PL_RV = "m38-pl1", "m38-pl2", "m38-pl3", "m38-pl4", "m38-pl-rv"
G1, G2, G3, G5, G_RV = "m38-g1", "m38-g2", "m38-g3", "m38-g5", "m38-g-rv"
A1, A2 = "m38-a1", "m38-a2"
SS1, SS2, SS_RV = "m38-ss1", "m38-ss2", "m38-ss-rv"
GP1, GP2, GP5 = "m38-gp1", "m38-gp2", "m38-gp5"
NEEDS = "PRIVATE_NEEDS autism diagnosis"
NOTE_TEXT = "PRIVATE_NOTE anxious at drop-off"
m13_vault = m13.m13_vault
PLAN_KEYS = {
    "id",
    "tenantId",
    "learnerId",
    "kind",
    "status",
    "startOn",
    "reviewOn",
    "endOn",
    "coordinatorStaffProfileId",
    "teamStaffProfileIds",
    "guardian",
    "guardianRespondedOn",
    "strengths",
    "needsSummary",
    "createdAt",
    "updatedAt",
}
GOAL_KEYS = {
    "id",
    "tenantId",
    "planId",
    "area",
    "statement",
    "measure",
    "targetDate",
    "outcomeIds",
    "source",
    "aiDraftStatement",
    "status",
    "approvedByStaffProfileId",
    "approvedAt",
}
ACCOMMODATION_KEYS = {
    "id",
    "tenantId",
    "planId",
    "category",
    "details",
    "appliesTo",
    "extraTimePercent",
    "active",
    "startOn",
    "endOn",
}
SESSION_KEYS = {"id", "tenantId", "planId", "goalId", "date", "minutes", "deliveredByStaffProfileId", "note"}
PROGRESS_KEYS = {"id", "tenantId", "goalId", "recordedOn", "rating", "note", "recordedByStaffProfileId"}
TABLES = ("support_goal_progress", "support_sessions", "support_accommodations", "support_goals", "support_plans")
SESSION: dict[str, Any] = {"goalId": G1, "date": "2026-12-03", "minutes": 30, "note": f"  {NOTE_TEXT}  "}
PROGRESS: dict[str, Any] = {"recordedOn": "2026-12-03", "rating": "progressing", "note": NOTE_TEXT}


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


def post(client: TestClient, path: str, body: Any, key: str | None) -> Any:
    raw = body if isinstance(body, str) else json.dumps(body)
    return client.post(API + path, content=raw, headers={**csrf(client, key), "Content-Type": "application/json"})


def session(client: TestClient, plan: str, body: Any, key: str | None) -> Any:
    return post(client, f"support-plans/{plan}/sessions", body, key)


def rate(client: TestClient, plan: str, goal: str, body: Any, key: str | None) -> Any:
    return post(client, f"support-plans/{plan}/goals/{goal}/progress", body, key)


def as_user(client: TestClient, kc: FakeKeycloak, who: dict[str, str] | None = None) -> None:
    client.cookies.clear()
    sign_in(client, kc, **(who or {}))


def run(conn: Any, sql: str, rows: list[dict[str, Any]]) -> None:
    for row in rows:
        conn.execute(text(sql), row)


def _seed_people(conn: Any) -> None:
    people = (
        ("per-m38-team", TEAM_STAFF, "2025-04-01", None),
        ("per-m38-other", "rp-m38-other-staff", "2025-04-01", None),
        ("per-m38-ended", ENDED_STAFF, "2025-04-01", "2026-11-30"),
        ("per-m38-nostaff", None, None, None),
        ("per-m38-new", NEW_STAFF, "2026-12-03", None),
        ("per-m38-later", LATER_STAFF, "2026-12-04", None),
    )
    for pid, rpid, start, end in people:
        conn.execute(
            text(
                "INSERT INTO people (id, tenant_id, legal_name, is_minor, preferred_locale, retention_state) "
                "VALUES (:p, 'ten-ls', 'M38 Person', false, 'en-IN', 'active')"
            ),
            {"p": pid},
        )
        if rpid is not None:
            conn.execute(
                text(
                    "INSERT INTO role_profiles (id, tenant_id, person_id, institution_id, campus_id, kind, status, "
                    "effective_from, effective_to) SELECT :rp, tenant_id, :p, institution_id, campus_id, 'staff', "
                    "'active', CAST(:start AS date), CAST(:end AS date) FROM role_profiles "
                    "WHERE id = 'rp-ls-arjun-staff'"
                ),
                {"rp": rpid, "p": pid, "start": start, "end": end},
            )
    conn.execute(
        text(
            "INSERT INTO roles (id, tenant_id, name, system, allowed_scope_kinds) "
            "VALUES ('role-m38-reader', 'ten-ls', 'role-m38-reader', false, ARRAY['own']::varchar[])"
        )
    )
    conn.execute(
        text(
            "INSERT INTO role_permissions (role_id, permission_code, tenant_id) "
            "VALUES ('role-m38-reader', 'm38.plan.read', 'ten-ls')"
        )
    )
    run(
        conn,
        "INSERT INTO learners (id, tenant_id, institution_id, campus_id, person_id, role_profile_id, learner_number, "
        "status, admission_date, retention_state, custom_fields) SELECT :l, tenant_id, institution_id, campus_id, "
        "person_id, id, :l, 'enrolled', '2026-01-01', 'active', '{}' FROM role_profiles WHERE id = :p",
        [
            {"l": learner, "p": f"rp-{tenant}-{learner.removeprefix('m38-l-')}-learner"}
            for learner, tenant in (
                (ROHAN_L, "ls"),
                (ISHAAN_L, "ls"),
                (ANAYA_L, "ls"),
                (KAVYA_L, "ls"),
                (OLIVER_L, "rv"),
            )
        ],
    )
    for user, who in (
        ("usr-m38-team", TEAM),
        ("usr-m38-other", OTHER),
        ("usr-m38-ended", ENDED),
        ("usr-m38-nostaff", NOSTAFF),
        ("usr-m38-new", NEWSTAFF),
        ("usr-m38-later", LATER),
    ):
        pid = "per-" + user.removeprefix("usr-")
        conn.execute(
            text(
                "INSERT INTO users (id, tenant_id, person_id, email, status, mfa_enabled, passkey_count, sso_only) "
                "VALUES (:u, 'ten-ls', :p, :e, 'active', false, 0, false)"
            ),
            {"u": user, "p": pid, "e": who["email"]},
        )
        conn.execute(
            text(
                "INSERT INTO role_assignments (id, tenant_id, user_id, role_id, scope_kind, scope_target_id, "
                "effective_from, effective_to, granted_by) VALUES (:ra, 'ten-ls', :u, 'role-m38-reader', 'own', NULL, "
                "'2026-01-01', NULL, 'usr-ls-priya')"
            ),
            {"ra": f"ra-{user}", "u": user},
        )


def _seed_records(conn: Any, vault: Vault) -> None:
    cipher = FieldCipher(vault)

    def seal(field: str, value: str, tenant: str = "ten-ls") -> str:
        return asyncio.run(cipher.encrypt(key_name(tenant, "field_health"), field, value))

    team = [ARJUN_STAFF, TEAM_STAFF, NEW_STAFF, LATER_STAFF, ENDED_STAFF]
    run(
        conn,
        "INSERT INTO support_plans (id, tenant_id, learner_id, kind, status, start_on, review_on, end_on, "
        "coordinator_staff_profile_id, team_staff_profile_ids, guardian, guardian_responded_on, strengths, "
        "needs_summary, created_at, updated_at) VALUES (:id, :t, :l, :k, :s, '2026-09-01', '2027-03-01', :end, :c, "
        ":team, :g, :resp, 'Loves building blocks.', :needs, '2026-08-20T05:00:00Z', '2026-09-01T05:00:00Z')",
        [
            {"id": PL1, "t": "ten-ls", "l": ROHAN_L, "k": "iep", "s": "active", "end": None, "c": ARJUN_STAFF,
             "team": team, "g": "agreed", "resp": "2026-09-05", "needs": NEEDS},
            {"id": PL2, "t": "ten-ls", "l": ANAYA_L, "k": "ilp", "s": "active", "end": None, "c": PRIYA_STAFF,
             "team": [PRIYA_STAFF], "g": "invited", "resp": None, "needs": ""},
            {"id": PL3, "t": "ten-ls", "l": ISHAAN_L, "k": "other", "s": "draft", "end": None, "c": PRIYA_STAFF,
             "team": [PRIYA_STAFF], "g": "not_applicable", "resp": None, "needs": ""},
            {"id": PL4, "t": "ten-ls", "l": ANAYA_L, "k": "accommodation_plan", "s": "closed", "end": "2026-11-01",
             "c": ARJUN_STAFF, "team": [ARJUN_STAFF], "g": "declined", "resp": "2026-09-10", "needs": ""},
            {"id": PL_RV, "t": "ten-rv", "l": OLIVER_L, "k": "iep", "s": "active", "end": None, "c": RV_STAFF,
             "team": [RV_STAFF], "g": "invited", "resp": None, "needs": ""},
        ],
    )  # fmt: skip
    run(
        conn,
        "INSERT INTO support_goals (id, tenant_id, plan_id, area, statement, measure, target_date, outcome_ids, "
        "source, ai_draft_statement, status, approved_by_staff_profile_id, approved_at) VALUES (:id, :t, :p, "
        "'communication', :statement, 'Three times a day', '2027-02-01', '{}', :src, :ai, :s, :by, "
        ":at)",
        [
            {"id": i, "t": t, "p": p, "src": src, "s": s,
             "statement": seal("support_goals.statement", "Asks for help with words.", t),
             "ai": seal("support_goals.ai_draft_statement", "AI wording", t) if src == "ai_draft" else None,
             "by": by if s != "draft" else None, "at": "2026-09-02T05:00:00Z" if s != "draft" else None}
            for i, t, p, src, s, by in (
                (G1, "ten-ls", PL1, "manual", "active", ARJUN_STAFF),
                (G2, "ten-ls", PL1, "ai_draft", "draft", None),
                (G3, "ten-ls", PL1, "ai_draft", "achieved", ARJUN_STAFF),
                (G5, "ten-ls", PL2, "manual", "active", PRIYA_STAFF),
                (G_RV, "ten-rv", PL_RV, "manual", "active", RV_STAFF),
            )
        ],
    )  # fmt: skip
    run(
        conn,
        "INSERT INTO support_accommodations (id, tenant_id, plan_id, category, details, applies_to, "
        "extra_time_percent, active, start_on, end_on) VALUES (:id, 'ten-ls', :p, :c, :details, 'all', :x, "
        "true, '2026-09-01', NULL)",
        [
            {
                "id": A1,
                "p": PL1,
                "c": "extra_time",
                "x": 25,
                "details": seal("support_accommodations.details", "Quiet corner"),
            },
            {
                "id": A2,
                "p": PL1,
                "c": "separate_room",
                "x": None,
                "details": seal("support_accommodations.details", ""),
            },
        ],
    )
    run(
        conn,
        "INSERT INTO support_sessions (id, tenant_id, plan_id, goal_id, date, minutes, delivered_by_staff_profile_id, "
        "note, request_key) VALUES (:id, :t, :p, :g, '2026-11-20', 30, :by, :n, NULL)",
        [
            {
                "id": SS1,
                "t": "ten-ls",
                "p": PL1,
                "g": G1,
                "by": ARJUN_STAFF,
                "n": seal("support_sessions.note", NOTE_TEXT),
            },
            {"id": SS2, "t": "ten-ls", "p": PL1, "g": None, "by": TEAM_STAFF, "n": None},
            {"id": SS_RV, "t": "ten-rv", "p": PL_RV, "g": G_RV, "by": RV_STAFF, "n": None},
        ],
    )
    run(
        conn,
        "INSERT INTO support_goal_progress (id, tenant_id, goal_id, recorded_on, rating, note, "
        "recorded_by_staff_profile_id, request_key) VALUES (:id, 'ten-ls', :g, '2026-11-21', :r, :n, :by, NULL)",
        [
            {
                "id": GP1,
                "g": G1,
                "r": "emerging",
                "by": ARJUN_STAFF,
                "n": seal("support_goal_progress.note", NOTE_TEXT),
            },
            {"id": GP2, "g": G3, "r": "achieved", "by": ARJUN_STAFF, "n": None},
            {"id": GP5, "g": G5, "r": "not_started", "by": PRIYA_STAFF, "n": None},
        ],
    )


@pytest.fixture
def m38(test_db: DbUrls, m13_vault: Vault, monkeypatch: pytest.MonkeyPatch) -> Iterator[Engine]:
    monkeypatch.setattr(m38_service, "_now", lambda: FROZEN)
    engine = create_engine(test_db.owner_url)
    with engine.begin() as conn:
        _seed_people(conn)
        _seed_records(conn, m13_vault)
    try:
        yield engine
    finally:
        with engine.begin() as conn:
            for table in TABLES:
                conn.execute(text(f"DELETE FROM {table} WHERE tenant_id LIKE 'ten-%'"))  # noqa: S608
            for table, col, pat in (
                ("learners", "id", "m38-%"),
                ("idempotency_keys", "user_id", "usr-m38-%"),
                ("idempotency_keys", "user_id", "usr-ls-%"),
                ("sessions", "user_id", "usr-m38-%"),
                ("role_assignments", "user_id", "usr-m38-%"),
                ("role_permissions", "role_id", "role-m38-%"),
                ("roles", "id", "role-m38-%"),
                ("users", "id", "usr-m38-%"),
                ("role_profiles", "id", "rp-m38-%"),
                ("people", "id", "per-m38-%"),
            ):
                conn.execute(text(f"DELETE FROM {table} WHERE {col} LIKE :p"), {"p": pat})  # noqa: S608
            conn.execute(text("DELETE FROM vault_keys WHERE tenant_id = 'ten-ls' AND purpose = 'field_health'"))
        engine.dispose()


def audits(engine: Engine, target_id: str) -> list[Any]:
    with engine.connect() as conn:
        return list(
            conn.execute(
                text("SELECT action, changes::text FROM audit_events WHERE target_id = :id ORDER BY seq"),
                {"id": target_id},
            )
        )


PLAN_PATHS = ("", "/goals", "/accommodations", "/sessions", "/progress")


def test_reads_unseal_each_column_and_audit_one_event_per_page(
    client: TestClient, kc: FakeKeycloak, m38: Engine, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    with m38.connect() as conn:
        for table, column in ENCRYPTED_COLUMNS:
            if table in TABLES:
                values = conn.scalars(text(f"SELECT {column} FROM {table} WHERE {column} IS NOT NULL")).all()  # noqa: S608
                assert values and all(value.startswith("v1:") for value in values)

    as_user(client, kc, TEAM)
    before = len(audits(m38, PL1))
    goals = items(get(client, f"support-plans/{PL1}/goals", pageSize="2"))
    assert (goals[0]["statement"], goals[1]["aiDraftStatement"]) == ("Asks for help with words.", "AI wording")
    details = items(get(client, f"support-plans/{PL1}/accommodations"))
    assert [row["details"] for row in details] == ["Quiet corner", ""]
    assert items(get(client, f"support-plans/{PL1}/sessions"))[0]["note"] == NOTE_TEXT
    assert items(get(client, f"support-plans/{PL1}/progress"))[0]["note"] == NOTE_TEXT
    assert items(get(client, f"support-plans/{PL1}/sessions", page="2", pageSize="1"))[0]["note"] is None
    assert items(get(client, f"support-plans/{PL1}/goals", page="3", pageSize="2")) == []
    trail = audits(m38, PL1)[before:]
    assert trail == [(f"m38.{thing}.sensitiveRead", "[]") for thing in ("goal", "accommodation", "session", "progress")]
    for value in ("Asks for help with words.", "AI wording", "Quiet corner", NOTE_TEXT):
        assert value not in caplog.text


@pytest.mark.usefixtures("m38")
def test_destroyed_health_key_blocks_page_reads_and_cached_replay(
    client: TestClient, kc: FakeKeycloak, m13_vault: Vault, monkeypatch: pytest.MonkeyPatch
) -> None:
    as_user(client, kc, TEAM)
    assert session(client, PL1, SESSION, "key-destroyed").status_code == 201
    monkeypatch.setattr(m13_vault, "unwrap", AsyncMock(side_effect=KeyDestroyed))
    cast(FastAPI, client.app).state.field_cipher.forget(key_name("ten-ls", "field_health"))
    for path in PLAN_PATHS[1:]:
        res = get(client, f"support-plans/{PL1}{path}")
        assert res.status_code == 500 and res.json()["error"]["code"] == "internal"
        assert NOTE_TEXT not in res.text
    replay = session(client, PL1, SESSION, "key-destroyed")
    assert replay.status_code == 500 and NOTE_TEXT not in replay.text


def test_missing_health_key_is_provisioned_on_first_note_write(
    client: TestClient, kc: FakeKeycloak, m38: Engine
) -> None:
    vault: FakeVault = cast(FastAPI, client.app).state.vault
    health_key = key_name("ten-ls", "field_health")
    asyncio.run(vault.destroy(health_key))
    cast(FastAPI, client.app).state.field_cipher = FieldCipher(vault)
    with m38.begin() as conn:
        conn.execute(text("DELETE FROM vault_keys WHERE tenant_id = 'ten-ls' AND purpose = 'field_health'"))
        before_audits = int(
            conn.scalar(text("SELECT count(*) FROM audit_events WHERE action = 'm83.key.created'")) or 0
        )

    as_user(client, kc)
    created = session(client, PL2, {**SESSION, "goalId": G5}, "k-prov-session")
    assert created.status_code == 201, created.text
    row = created.json()
    assert row["note"] == NOTE_TEXT

    with m38.connect() as conn:
        key_row = conn.execute(
            text(
                "SELECT id, custody, status, vault_key_name FROM vault_keys "
                "WHERE tenant_id = 'ten-ls' AND purpose = 'field_health'"
            )
        ).one()
        after_audits = list(
            conn.execute(
                text(
                    "SELECT target_id FROM audit_events "
                    "WHERE action = 'm83.key.created' AND target_id = :id ORDER BY seq"
                ),
                {"id": key_row.id},
            ).scalars()
        )
        total_created = int(
            conn.scalar(text("SELECT count(*) FROM audit_events WHERE action = 'm83.key.created'")) or 0
        )
        stored_note = conn.scalar(text("SELECT note FROM support_sessions WHERE id = :id"), {"id": row["id"]})
    assert (key_row.custody, key_row.status, key_row.vault_key_name) == ("platform", "active", health_key)
    assert health_key in vault.keys
    assert after_audits == [key_row.id] and total_created == before_audits + 1
    assert isinstance(stored_note, str) and stored_note.startswith("v1:") and NOTE_TEXT not in stored_note
    assert [s["note"] for s in items(get(client, f"support-plans/{PL2}/sessions"))] == [NOTE_TEXT]

    # A second note write reuses the provisioned key without adding a second creation audit.
    progress = rate(client, PL2, G5, PROGRESS, "k-prov-progress")
    assert progress.status_code == 201 and progress.json()["note"] == NOTE_TEXT
    with m38.connect() as conn:
        assert int(conn.scalar(text("SELECT count(*) FROM audit_events WHERE action = 'm83.key.created'")) or 0) == (
            before_audits + 1
        )


def test_destroyed_health_key_blocks_note_writes_but_allows_null_note(
    client: TestClient, kc: FakeKeycloak, m38: Engine
) -> None:
    vault: FakeVault = cast(FastAPI, client.app).state.vault
    health_key = key_name("ten-ls", "field_health")
    asyncio.run(vault.destroy(health_key))
    cast(FastAPI, client.app).state.field_cipher = FieldCipher(vault)
    with m38.begin() as conn:
        conn.execute(text("DELETE FROM vault_keys WHERE tenant_id = 'ten-ls' AND purpose = 'field_health'"))
        conn.execute(
            text(
                "INSERT INTO vault_keys (id, tenant_id, purpose, custody, status, vault_key_name) "
                "VALUES ('key-ls-health-destroyed', 'ten-ls', 'field_health', 'platform', 'destroyed', :name)"
            ),
            {"name": health_key},
        )

    as_user(client, kc)
    blocked_session = session(client, PL2, {**SESSION, "goalId": G5}, "k-shred-session")
    assert blocked_session.status_code == 409 and blocked_session.json()["error"]["code"] == "conflict"
    assert "destroyed" in blocked_session.json()["error"]["message"].lower()
    assert NOTE_TEXT not in blocked_session.text

    blocked_progress = rate(client, PL2, G5, PROGRESS, "k-shred-progress")
    assert blocked_progress.status_code == 409 and blocked_progress.json()["error"]["code"] == "conflict"
    assert NOTE_TEXT not in blocked_progress.text

    with m38.connect() as conn:
        assert conn.scalar(text("SELECT count(*) FROM support_sessions WHERE plan_id = :p"), {"p": PL2}) == 0
        assert (
            conn.scalar(
                text("SELECT count(*) FROM support_goal_progress WHERE goal_id = :g AND note IS NOT NULL"), {"g": G5}
            )
            == 0
        )
        assert (
            conn.scalar(text("SELECT status FROM vault_keys WHERE tenant_id = 'ten-ls' AND purpose = 'field_health'"))
            == "destroyed"
        )
    assert health_key not in vault.keys

    # Writes without a note do not need the health key and still succeed.
    no_note_session = session(client, PL2, {**SESSION, "goalId": G5, "note": None}, "k-shred-null-s")
    assert no_note_session.status_code == 201 and no_note_session.json()["note"] is None
    no_note_progress = rate(client, PL2, G5, {**PROGRESS, "note": None}, "k-shred-null-p")
    assert no_note_progress.status_code == 201 and no_note_progress.json()["note"] is None
    assert health_key not in vault.keys


def test_seal_migration_refuses_existing_plaintext(m38: Engine) -> None:
    migration = import_module("migrations.versions.0064_seal_inclusion")
    with m38.connect() as conn, conn.begin() as txn, Operations.context(MigrationContext.configure(conn)):
        migration.downgrade()
        conn.execute(text("UPDATE support_goals SET statement = 'Plain fixture' WHERE id = :id"), {"id": G1})
        with (
            pytest.raises(DBAPIError, match=r"Plaintext in support_goals\.statement.*nexus-seed --clear"),
            conn.begin_nested(),
        ):
            migration.upgrade()
        txn.rollback()


@pytest.mark.usefixtures("m38")
def test_a_manager_reads_every_plan_with_filters_and_paging(
    client: TestClient, kc: FakeKeycloak, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    as_user(client, kc)  # Priya: m38.plan.manage
    plans = get(client, "support-plans")
    assert ids(plans) == [PL1, PL2, PL3, PL4] and all(set(row) == PLAN_KEYS for row in items(plans))
    first = items(plans)[0]
    assert (first["needsSummary"], first["teamStaffProfileIds"], first["guardianRespondedOn"]) == (
        NEEDS,
        [ARJUN_STAFF, TEAM_STAFF, NEW_STAFF, LATER_STAFF, ENDED_STAFF],
        "2026-09-05",
    )
    assert items(plans)[3]["endOn"] == "2026-11-01"
    assert ids(get(client, "support-plans", learnerId=ANAYA_L)) == [PL2, PL4]
    assert ids(get(client, "support-plans", learnerId=KAVYA_L)) == []  # a learner without a plan
    for missing in ("missing", OLIVER_L):
        assert get(client, "support-plans", learnerId=missing).status_code == 404
    paged = get(client, "support-plans", page="2", pageSize="3").json()
    assert ([row["id"] for row in paged["items"]], paged["total"]) == ([PL4], 4)
    assert get(client, "support-plans", page="0").status_code == 400

    assert get(client, f"support-plans/{PL1}").json() == first
    goals = items(get(client, f"support-plans/{PL1}/goals"))
    assert [g["id"] for g in goals] == [G1, G2, G3] and set(goals[0]) == GOAL_KEYS
    draft = goals[1]
    assert (draft["source"], draft["aiDraftStatement"], draft["status"], draft["approvedByStaffProfileId"]) == (
        "ai_draft",
        "AI wording",
        "draft",
        None,
    )
    accommodations = items(get(client, f"support-plans/{PL1}/accommodations"))
    assert [(a["id"], a["extraTimePercent"]) for a in accommodations] == [(A1, 25), (A2, None)]
    assert set(accommodations[0]) == ACCOMMODATION_KEYS
    sessions = items(get(client, f"support-plans/{PL1}/sessions"))
    assert [s["id"] for s in sessions] == [SS1, SS2] and set(sessions[0]) == SESSION_KEYS
    assert (sessions[0]["note"], sessions[1]["goalId"]) == (NOTE_TEXT, None)
    progress = items(get(client, f"support-plans/{PL1}/progress"))
    assert [p["id"] for p in progress] == [GP1, GP2] and set(progress[0]) == PROGRESS_KEYS  # not PL2's rating
    assert ids(get(client, f"support-plans/{PL2}/progress")) == [GP5]
    for path in PLAN_PATHS:
        for plan in ("missing", PL_RV):
            assert get(client, f"support-plans/{plan}{path}").status_code == 404, (plan, path)
    assert NEEDS not in caplog.text and NOTE_TEXT not in caplog.text  # plan texts are read, never logged


@pytest.mark.usefixtures("m38")
def test_staff_see_only_plans_they_coordinate_or_are_on_the_team_of(client: TestClient, kc: FakeKeycloak) -> None:
    as_user(client, kc, ARJUN)  # coordinator of PL1 and PL4
    assert ids(get(client, "support-plans")) == [PL1, PL4]
    assert ids(get(client, "support-plans", learnerId=ANAYA_L)) == [PL4]
    for learner in (ISHAAN_L, KAVYA_L, OLIVER_L):
        assert get(client, "support-plans", learnerId=learner).status_code == 404, learner
    for path in PLAN_PATHS:
        assert get(client, f"support-plans/{PL2}{path}").status_code == 404, path

    as_user(client, kc, TEAM)  # a team member of PL1
    assert ids(get(client, "support-plans")) == [PL1]
    assert ids(get(client, f"support-plans/{PL1}/sessions")) == [SS1, SS2]
    assert get(client, f"support-plans/{PL4}").status_code == 404

    for who in (OTHER, ENDED, NOSTAFF):  # on no team; listed on PL1 with a profile that ended; no staff profile
        as_user(client, kc, who)
        assert ids(get(client, "support-plans")) == [], who
        assert get(client, "support-plans", learnerId=ROHAN_L).status_code == 404
        for path in PLAN_PATHS:
            assert get(client, f"support-plans/{PL1}{path}").status_code == 404, (who, path)

    as_user(client, kc, SUNITA)  # a guardian holds no M38 permission
    for path in ("support-plans", f"support-plans/{PL1}", f"support-plans/{PL1}/goals"):
        res = get(client, path)
        assert res.status_code == 403 and res.json()["error"]["code"] == "forbidden", path


@pytest.mark.usefixtures("m38")
def test_record_a_session_order_of_checks_replay_and_institution_date(
    client: TestClient, kc: FakeKeycloak, m38: Engine, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    as_user(client, kc, SUNITA)
    assert session(client, PL1, SESSION, "k-x").status_code == 403  # no M38 permission
    as_user(client, kc, NOSTAFF)
    assert session(client, PL1, "not json", "k-ns").status_code == 403  # no staff profile at all
    as_user(client, kc, LATER)
    assert session(client, PL1, SESSION, "k-later").status_code == 403  # staff only from 4 December (institution)
    as_user(client, kc, ENDED)
    assert session(client, PL1, SESSION, "k-ended").status_code == 403  # profile ended on 30 November
    as_user(client, kc)  # Priya manages every plan: a plan that is not active is a conflict
    for n, plan in enumerate((PL3, PL4)):
        res = session(client, plan, "not json", f"k-409-{n}")
        assert res.status_code == 409 and res.json()["error"]["code"] == "conflict", plan
    as_user(client, kc, NEWSTAFF)  # staff from 3 December: today in Kolkata, tomorrow in UTC (D103)
    for plan in ("missing", PL2, PL_RV):
        assert session(client, plan, "not json", None).status_code == 404, plan
    assert session(client, PL1, "not json", None).status_code == 400
    cases: list[tuple[Any, list[str]]] = [
        ("not json", ["body"]),
        ([1], ["body"]),
        ({**SESSION, "extra": NOTE_TEXT}, ["body"]),
        ({k: v for k, v in SESSION.items() if k != "goalId"}, ["goalId"]),
        ({**SESSION, "goalId": ""}, ["goalId"]),
        ({**SESSION, "minutes": 0}, ["minutes"]),
        ({**SESSION, "minutes": 601}, ["minutes"]),
        ({**SESSION, "minutes": "30"}, ["minutes"]),
        ({**SESSION, "date": "2026/12/03"}, ["date"]),
        ({**SESSION, "date": 20261203}, ["date"]),
        ({**SESSION, "date": "2026-02-30"}, ["date"]),
        ({**SESSION, "note": "x" * 2001}, ["note"]),
        ({**SESSION, "goalId": G2}, ["goalId"]),  # a draft goal
        ({**SESSION, "goalId": G5}, ["goalId"]),  # another plan's goal
        ({**SESSION, "goalId": "missing"}, ["goalId"]),
        ({**SESSION, "date": "2026-08-31"}, ["date"]),  # before the plan's start
        ({**SESSION, "date": "2026-12-04"}, ["date"]),  # after the institution's today
    ]
    for n, (body, paths) in enumerate(cases):
        res = session(client, PL1, body, f"k-bad-{n}")
        assert res.status_code == 422, (body, res.text)
        details = res.json()["error"]["details"]
        assert [d["path"] for d in details] == paths, body
        assert all(d["message"] == "Invalid support record field" for d in details)
        assert NOTE_TEXT not in res.text and NEEDS not in res.text

    created = session(client, PL1, SESSION, "k-new")
    assert created.status_code == 201, created.text
    row = created.json()
    assert set(row) == SESSION_KEYS
    assert (row["planId"], row["goalId"], row["date"], row["minutes"]) == (PL1, G1, "2026-12-03", 30)
    assert (row["deliveredByStaffProfileId"], row["note"]) == (NEW_STAFF, NOTE_TEXT)
    immediate = session(client, PL1, SESSION, "k-new")
    assert immediate.status_code == 201 and immediate.headers["Idempotent-Replay"] == "true" and immediate.json() == row
    assert session(client, PL1, {**SESSION, "minutes": 45}, "k-new").status_code == 409
    with m38.begin() as conn:
        assert conn.scalar(
            text("SELECT response IS NULL OR response = 'null'::jsonb FROM idempotency_keys WHERE key = 'k-new'")
        )
        conn.execute(text("DELETE FROM idempotency_keys WHERE user_id = 'usr-m38-new'"))
    replay = session(client, PL1, {**SESSION, "minutes": 45, "note": None}, "k-new")  # after the key window
    assert replay.status_code == 200 and replay.json() == row
    assert session(client, PL1, {**SESSION, "goalId": None, "note": None}, "k-free").json()["goalId"] is None

    with m38.connect() as conn:
        stored = conn.execute(
            text("SELECT count(*), max(note) FROM support_sessions WHERE plan_id = :p AND request_key = :k"),
            {"p": PL1, "k": "k-new"},
        ).one()
    assert stored[0] == 1 and stored[1].startswith("v1:") and NOTE_TEXT not in stored[1]
    trail = audits(m38, row["id"])
    assert len(trail) == 1 and trail[0][0] == "m38.session.recorded"
    assert '"note"' in trail[0][1] and NOTE_TEXT not in trail[0][1] and NEEDS not in trail[0][1]
    assert NOTE_TEXT not in caplog.text and NEEDS not in caplog.text

    as_user(client, kc, TEAM)  # the team reads the new session
    assert row["id"] in ids(get(client, f"support-plans/{PL1}/sessions"))


@pytest.mark.usefixtures("m38")
def test_record_goal_progress_order_of_checks_and_replay(
    client: TestClient, kc: FakeKeycloak, m38: Engine, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    as_user(client, kc, NOSTAFF)
    assert rate(client, PL1, G1, "not json", "k-ns").status_code == 403
    as_user(client, kc)  # Priya: a draft plan is a conflict before the goal is looked up
    assert rate(client, PL3, "missing", "not json", "k-draft").status_code == 409
    as_user(client, kc, TEAM)
    assert rate(client, PL2, G5, PROGRESS, "k-hidden").status_code == 404  # not on PL2's team
    assert rate(client, PL1, "missing", "not json", None).status_code == 400  # the key before the goal
    for goal in ("missing", G5, G_RV):
        assert rate(client, PL1, goal, "not json", f"k-404-{goal}").status_code == 404, goal
    for goal in (G2, G3):  # draft and achieved goals
        res = rate(client, PL1, goal, "not json", f"k-409-{goal}")
        assert res.status_code == 409 and res.json()["error"]["code"] == "conflict", goal
    cases: list[tuple[Any, list[str]]] = [
        ("not json", ["body"]),
        ({**PROGRESS, "goalId": G1}, ["body"]),
        ({k: v for k, v in PROGRESS.items() if k != "rating"}, ["rating"]),
        ({**PROGRESS, "rating": "great"}, ["rating"]),
        ({**PROGRESS, "recordedOn": None}, ["recordedOn"]),
        ({**PROGRESS, "note": 5}, ["note"]),
        ({**PROGRESS, "recordedOn": "2026-08-31"}, ["recordedOn"]),
        ({**PROGRESS, "recordedOn": "2026-12-04"}, ["recordedOn"]),
    ]
    for n, (body, paths) in enumerate(cases):
        res = rate(client, PL1, G1, body, f"k-bad-{n}")
        assert res.status_code == 422, (body, res.text)
        assert [d["path"] for d in res.json()["error"]["details"]] == paths, body
        assert NOTE_TEXT not in res.text

    created = rate(client, PL1, G1, PROGRESS, "k-rate")
    assert created.status_code == 201, created.text
    row = created.json()
    assert set(row) == PROGRESS_KEYS
    assert (row["goalId"], row["recordedOn"], row["rating"], row["recordedByStaffProfileId"]) == (
        G1,
        "2026-12-03",
        "progressing",
        TEAM_STAFF,
    )
    assert row["note"] == NOTE_TEXT
    immediate = rate(client, PL1, G1, PROGRESS, "k-rate")
    assert immediate.status_code == 201 and immediate.json() == row
    with m38.begin() as conn:
        stored = conn.scalar(text("SELECT note FROM support_goal_progress WHERE id = :id"), {"id": row["id"]})
        assert stored.startswith("v1:") and NOTE_TEXT not in stored
        conn.execute(text("DELETE FROM idempotency_keys WHERE user_id = 'usr-m38-team'"))
    replay = rate(client, PL1, G1, {**PROGRESS, "rating": "achieved"}, "k-rate")
    assert replay.status_code == 200 and replay.json() == row
    assert ids(get(client, f"support-plans/{PL1}/progress")) == sorted([GP1, GP2, row["id"]])
    trail = audits(m38, row["id"])
    assert [t[0] for t in trail] == ["m38.progress.recorded"]
    assert '"rating"' in trail[0][1] and NOTE_TEXT not in trail[0][1]
    assert NOTE_TEXT not in caplog.text


@pytest.mark.usefixtures("m38")
def test_a_concurrent_session_with_the_same_key_answers_as_a_replay(
    client: TestClient, kc: FakeKeycloak, m38: Engine, monkeypatch: pytest.MonkeyPatch
) -> None:
    as_user(client, kc, ARJUN)
    first = session(client, PL1, SESSION, "k-first")
    assert first.status_code == 201, first.text
    with monkeypatch.context() as patch:
        patch.setattr(m38_writes, "_stored_session", AsyncMock(return_value=None))
        unavailable = session(client, PL1, SESSION, "k-first")
        assert unavailable.status_code == 409 and NOTE_TEXT not in unavailable.text
    with m38.begin() as conn:
        conn.execute(text("DELETE FROM idempotency_keys WHERE user_id = 'usr-ls-arjun'"))
    lookups: list[str] = []
    stored = m38_writes._stored_session

    async def missed_once(auth: Any, w: Any) -> Any:
        # The second request's replay lookup runs before the first one committed: it sees nothing.
        lookups.append(w.key)
        return None if len(lookups) == 1 else await stored(auth, w)

    monkeypatch.setattr(m38_writes, "_stored_session", missed_once)
    second = session(client, PL1, {**SESSION, "note": None}, "k-first")
    assert second.status_code == 200 and second.json() == first.json()
    assert lookups == ["k-first", "k-first"]  # the unique key refused the insert; the stored session is returned
    assert len(audits(m38, first.json()["id"])) == 1


@pytest.mark.usefixtures("m38")
def test_module_switch_blocks_all_routes_before_the_body(client: TestClient, kc: FakeKeycloak, m38: Engine) -> None:
    as_user(client, kc)
    switch = text("UPDATE entitlements SET enabled = :on WHERE tenant_id = 'ten-ls' AND module_id = 'M38'")
    with m38.begin() as conn:
        conn.execute(switch, {"on": False})
    try:
        for path in ("support-plans", *(f"support-plans/{PL1}{p}" for p in PLAN_PATHS)):
            res = get(client, path)
            assert res.status_code == 403 and res.json()["error"]["code"] == "module_disabled", path
        for res in (session(client, PL1, "not json", "k-off"), rate(client, PL1, G1, "not json", "k-off2")):
            assert res.status_code == 403 and res.json()["error"]["code"] == "module_disabled"
    finally:
        with m38.begin() as conn:
            conn.execute(switch, {"on": True})


@pytest.mark.usefixtures("m38")
def test_db_checks_grants_and_isolation(m38: Engine, test_db: DbUrls) -> None:
    for sql in (
        "UPDATE support_plans SET team_staff_profile_ids = ARRAY['rp-m38-team-staff'] WHERE id = 'm38-pl1'",
        "UPDATE support_plans SET team_staff_profile_ids = '{}' WHERE id = 'm38-pl2'",
        "UPDATE support_plans SET status = 'closed' WHERE id = 'm38-pl1'",  # closed without an end date
        "UPDATE support_plans SET end_on = '2026-08-01' WHERE id = 'm38-pl4'",  # ends before it starts
        "UPDATE support_plans SET review_on = '2026-08-01' WHERE id = 'm38-pl1'",
        "UPDATE support_plans SET guardian_responded_on = NULL WHERE id = 'm38-pl1'",  # agreed without a date
        "UPDATE support_plans SET needs_summary = ' padded ' WHERE id = 'm38-pl1'",
        "UPDATE support_plans SET learner_id = 'm38-l-oliver' WHERE id = 'm38-pl1'",  # another tenant's learner
        "UPDATE support_goals SET status = 'active' WHERE id = 'm38-g2'",  # leaves draft without approval
        "UPDATE support_goals SET ai_draft_statement = NULL WHERE id = 'm38-g2'",
        "UPDATE support_goals SET statement = 'Plain fixture' WHERE id = 'm38-g1'",
        "UPDATE support_goals SET ai_draft_statement = 'Plain fixture' WHERE id = 'm38-g2'",
        "UPDATE support_goals SET outcome_ids = ARRAY['o', 'o'] WHERE id = 'm38-g1'",
        "UPDATE support_accommodations SET extra_time_percent = NULL WHERE id = 'm38-a1'",
        "UPDATE support_accommodations SET extra_time_percent = 10 WHERE id = 'm38-a2'",
        "UPDATE support_accommodations SET details = 'Plain fixture' WHERE id = 'm38-a1'",
        "UPDATE support_sessions SET minutes = 0 WHERE id = 'm38-ss1'",
        "UPDATE support_sessions SET note = 'Plain fixture' WHERE id = 'm38-ss1'",
        "UPDATE support_sessions SET goal_id = 'm38-g5' WHERE id = 'm38-ss1'",  # another plan's goal
        "UPDATE support_goal_progress SET rating = 'great' WHERE id = 'm38-gp1'",
        "UPDATE support_goal_progress SET note = 'Plain fixture' WHERE id = 'm38-gp1'",
    ):
        with pytest.raises(IntegrityError), m38.begin() as conn:
            conn.execute(text(sql))

    app = create_engine(test_db.app_url)
    try:
        for sql in (
            "UPDATE support_sessions SET note = 'Changed' WHERE id = 'm38-ss1'",
            "UPDATE support_goals SET status = 'active' WHERE id = 'm38-g2'",
            "DELETE FROM support_plans WHERE id = 'm38-pl1'",
            "DELETE FROM support_goal_progress WHERE id = 'm38-gp1'",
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

    with m38.connect() as conn:
        for name in TABLES:
            privileges = conn.execute(
                text(
                    "SELECT has_table_privilege('nexus_app', :n, 'SELECT'), has_table_privilege('nexus_app', :n, "
                    "'INSERT'), has_table_privilege('nexus_app', :n, 'UPDATE'), "
                    "has_table_privilege('nexus_app', :n, 'DELETE')"
                ),
                {"n": name},
            ).one()
            writable = name in ("support_sessions", "support_goal_progress")
            assert tuple(privileges) == (True, writable, False, False), name


def test_models_match_the_migration_with_forced_rls(test_db: DbUrls) -> None:
    engine = create_engine(test_db.owner_url)
    try:
        with engine.connect() as conn:
            inspector = inspect(conn)
            for model in (SupportPlan, SupportGoal, SupportAccommodation, SupportSession, SupportGoalProgress):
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
