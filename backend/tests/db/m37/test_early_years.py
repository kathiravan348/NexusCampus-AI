"""M37 on the real database: reads per role (staff, guardian of the learner, other guardian, learner self) with
unshared entries, unsent summaries and other children's ids hidden from families, pickup checks and ratios for staff
only, the offline diary-entry write with its order of checks, `clientId` replay and the institution's date (D103), the
module switch, tenant isolation, database checks, grants and no note text in logs or audit (NEX-288)."""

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
from nexus.modules.m37 import service as m37_service
from nexus.modules.m37.models import (
    DaySummary,
    DiaryEntry,
    MilestoneProgress,
    Observation,
    PickupCheck,
    RatioSnapshot,
)
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.fake_keycloak import FakeKeycloak

API = "/api/v1/"
# 01:30 on 3 December in Little Steps' zone (Asia/Kolkata), still 2 December in UTC (D103).
FROZEN = datetime(2026, 12, 2, 20, 0, tzinfo=UTC)
TEACHER = {"email": "arjun.mehta@littlesteps.example.edu", "sub": "kc-arjun"}
SUNITA = {"email": "sunita.rao@family.test", "sub": "kc-sunita"}  # guardian of Rohan and Ishaan
DEEPAK = {"email": "deepak.m37@family.test", "sub": "kc-deepak-m37"}  # guardian of Anaya (seed user is invited)
ROHAN = {"email": "rohan.m37@littlesteps.example.edu", "sub": "kc-rohan-m37"}  # the learner himself
NOSTAFF = {"email": "nostaff.m37@littlesteps.example.edu", "sub": "kc-nostaff-m37"}
NEWSTAFF = {"email": "new.m37@littlesteps.example.edu", "sub": "kc-new-m37"}
LATER = {"email": "later.m37@littlesteps.example.edu", "sub": "kc-later-m37"}
ROHAN_L, ISHAAN_L, ANAYA_L, KAVYA_L, OLIVER_L = (
    "m37-l-rohan",
    "m37-l-ishaan",
    "m37-l-anaya",
    "m37-l-kavya",
    "m37-l-oliver",
)
ARJUN_STAFF, NEW_STAFF, RV_STAFF = "rp-ls-arjun-staff", "rp-m37-new-staff", "rp-rv-helen-staff"
D1, D2, D3, D4, D_RV = "m37-d1", "m37-d2", "m37-d3", "m37-d4", "m37-d-rv"
O1, O2, O3, O_RV = "m37-o1", "m37-o2", "m37-o3", "m37-o-rv"
P1, P2, P_RV = "m37-p1", "m37-p2", "m37-p-rv"
S1, S2, S3, S_RV = "m37-s1", "m37-s2", "m37-s3", "m37-s-rv"
CG_A, CG_B, CG_RV = "m37-cg-a", "m37-cg-b", "m37-cg-rv"
OUT1, OUT2, OUT_RV = "m37-out-1", "m37-out-2", "m37-out-rv"
NOTE_TEXT = "PRIVATE_NOTE upset after lunch"
OBS_TEXT = "Built a tower together."
SUMMARY_TEXT = "A calm day with lunch and play."
REFUSED_TEXT = "Not on the list"
SEALED_COLS = (
    ("diary_entries", "note"),
    ("observations", "text"),
    ("day_summaries", "text"),
    ("pickup_checks", "refused_reason"),
)
NEW_CLIENT = "6f1c2b4a-8d3e-4f5a-9b6c-7d8e9f0a1b2c"
DIARY_KEYS = {
    "id",
    "tenantId",
    "clientId",
    "deviceId",
    "learnerId",
    "kind",
    "occurredAt",
    "amount",
    "napEndedAt",
    "nappyState",
    "note",
    "sharedWithFamily",
    "date",
    "recordedByStaffProfileId",
    "createdAt",
}
OBSERVATION_KEYS = {
    "id",
    "tenantId",
    "learnerIds",
    "observedAt",
    "text",
    "milestoneOutcomeIds",
    "aiSuggestedOutcomeIds",
    "mediaItemIds",
    "sharedWithFamily",
    "clientId",
    "deviceId",
    "recordedByStaffProfileId",
    "createdAt",
    "updatedAt",
}
MILESTONE_KEYS = {
    "tenantId",
    "learnerId",
    "outcomeId",
    "status",
    "achievedOn",
    "evidenceObservationIds",
    "assessedByStaffProfileId",
    "updatedAt",
}
PICKUP_KEYS = {
    "id",
    "tenantId",
    "learnerId",
    "date",
    "kind",
    "at",
    "collectorKind",
    "collectorRefId",
    "verification",
    "outcome",
    "refusedReason",
    "clientId",
    "deviceId",
    "recordedByStaffProfileId",
}
RATIO_KEYS = {"tenantId", "classGroupId", "at", "childrenPresent", "staffPresent", "maxChildrenPerStaff", "withinRatio"}
SUMMARY_KEYS = {
    "id",
    "tenantId",
    "learnerId",
    "date",
    "aiGenerated",
    "tier",
    "locale",
    "text",
    "sources",
    "status",
    "sentByStaffProfileId",
    "sentAt",
}
TABLES = ("diary_entries", "observations", "milestone_progress", "pickup_checks", "ratio_snapshots", "day_summaries")
VALID: dict[str, Any] = {
    "clientId": NEW_CLIENT,
    "deviceId": "dev-m37-phone",
    "learnerId": ROHAN_L,
    "kind": "nap",
    "occurredAt": "2026-12-02T18:45:00Z",  # 00:15 on 3 December in Kolkata
    "amount": None,
    "napEndedAt": "2026-12-02T19:30:00Z",
    "nappyState": None,
    "note": f"  {NOTE_TEXT}  ",
    "sharedWithFamily": True,
}


def uid(n: int) -> str:
    return f"00000000-0000-4000-8000-{n:012d}"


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


def record(client: TestClient, body: Any, key: str | None) -> Any:
    raw = body if isinstance(body, str) else json.dumps(body)
    return client.post(
        API + "diary-entries", content=raw, headers={**csrf(client, key), "Content-Type": "application/json"}
    )


def as_user(client: TestClient, kc: FakeKeycloak, who: dict[str, str] | None = None) -> None:
    client.cookies.clear()
    sign_in(client, kc, **(who or {}))


def run(conn: Any, sql: str, rows: list[dict[str, Any]]) -> None:
    for row in rows:
        conn.execute(text(sql), row)


def _seed_people(conn: Any) -> None:
    for pid, rpid, start in (
        ("per-m37-nostaff", None, None),
        ("per-m37-new", NEW_STAFF, "2026-12-03"),
        ("per-m37-later", "rp-m37-later-staff", "2026-12-04"),
    ):
        conn.execute(
            text(
                "INSERT INTO people (id, tenant_id, legal_name, is_minor, preferred_locale, retention_state) "
                "VALUES (:p, 'ten-ls', 'M37 Person', false, 'en-IN', 'active')"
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
        ("role-m37-recorder", ("m37.diary.read", "m37.diary.record")),
        ("role-m37-reader", ("m37.diary.read",)),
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
    run(
        conn,
        "INSERT INTO learners (id, tenant_id, institution_id, campus_id, person_id, role_profile_id, learner_number, "
        "status, admission_date, retention_state, custom_fields) SELECT :l, tenant_id, institution_id, campus_id, "
        "person_id, id, :l, 'enrolled', '2026-01-01', 'active', '{}' FROM role_profiles WHERE id = :p",
        [
            {"l": learner, "p": f"rp-{tenant}-{learner.removeprefix('m37-l-')}-learner"}
            for learner, tenant in (
                (ROHAN_L, "ls"),
                (ISHAAN_L, "ls"),
                (ANAYA_L, "ls"),
                (KAVYA_L, "ls"),
                (OLIVER_L, "rv"),
            )
        ],
    )
    for user, pid, who, role_id in (
        ("usr-m37-nostaff", "per-m37-nostaff", NOSTAFF, "role-m37-recorder"),
        ("usr-m37-new", "per-m37-new", NEWSTAFF, "role-m37-recorder"),
        ("usr-m37-later", "per-m37-later", LATER, "role-m37-recorder"),
        ("usr-m37-rohan", "per-ls-rohan", ROHAN, "role-m37-reader"),
        ("usr-m37-deepak", "per-ls-deepak", DEEPAK, "role-m37-reader"),
    ):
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
                "effective_from, effective_to, granted_by) VALUES (:ra, 'ten-ls', :u, :role, 'own', NULL, "
                "'2026-01-01', NULL, 'usr-ls-priya')"
            ),
            {"ra": f"ra-{user}", "u": user, "role": role_id},
        )


def _seed_records(conn: Any, vault: Vault) -> None:
    cipher = FieldCipher(vault)

    def seal(field: str, value: str | None, tenant: str = "ten-ls") -> str | None:
        if value is None:
            return None
        return asyncio.run(cipher.encrypt(key_name(tenant, "tenant_data"), field, value))

    for tenant, ins, year, groups in (
        ("ten-ls", "ins-ls", "cal-ls-2026", (CG_A, CG_B)),
        ("ten-rv", "ins-rv", "cal-rv-2026", (CG_RV,)),
    ):
        conn.execute(
            text(
                "INSERT INTO programs (id, tenant_id, institution_id, code, name, kind, active) "
                "VALUES (:p, :t, :i, 'M37P', 'Program', 'course', true)"
            ),
            {"p": f"m37-prog-{tenant}", "t": tenant, "i": ins},
        )
        run(
            conn,
            "INSERT INTO class_groups (id, tenant_id, institution_id, academic_year_id, program_id, kind, code, name) "
            "VALUES (:g, :t, :i, :y, :p, 'group', :g, 'Group')",
            [{"g": g, "t": tenant, "i": ins, "y": year, "p": f"m37-prog-{tenant}"} for g in groups],
        )
    for tenant, fw, outs in (("ten-ls", "m37-fw", (OUT1, OUT2)), ("ten-rv", "m37-fw-rv", (OUT_RV,))):
        conn.execute(
            text(
                "INSERT INTO outcome_frameworks (id, tenant_id, institution_id, code, name, kind, source, "
                "case_document_uri, version, active) VALUES (:fw, :t, NULL, 'M37F', 'FW', 'skills', 'local', "
                "NULL, '1', true)"
            ),
            {"fw": fw, "t": tenant},
        )
        run(
            conn,
            'INSERT INTO outcomes (id, tenant_id, framework_id, parent_id, code, statement, "order", case_item_id, '
            "subject_ids, year_level_ids) VALUES (:o, :t, :fw, NULL, :o, 'Milestone', 1, NULL, '{}', '{}')",
            [{"o": o, "t": tenant, "fw": fw} for o in outs],
        )
    run(
        conn,
        "INSERT INTO diary_entries (id, tenant_id, client_id, device_id, learner_id, kind, occurred_at, amount, "
        "nap_ended_at, nappy_state, note, shared_with_family, date, recorded_by_staff_profile_id, created_at, "
        "request_key) VALUES (:id, :t, :c, NULL, :l, :k, '2026-12-01T05:00:00Z', :a, NULL, NULL, :n, :sh, "
        "'2026-12-01', :by, '2026-12-01T05:01:00Z', NULL)",
        [
            {
                "id": i,
                "t": t,
                "c": uid(n),
                "l": lrn,
                "k": k,
                "a": a,
                "n": seal("diary_entries.note", note, t),
                "sh": sh,
                "by": by,
            }
            for n, (i, t, lrn, k, a, note, sh, by) in enumerate(
                (
                    (D1, "ten-ls", ROHAN_L, "meal", "most", None, True, ARJUN_STAFF),
                    (D2, "ten-ls", ROHAN_L, "note", None, NOTE_TEXT, False, ARJUN_STAFF),
                    (D3, "ten-ls", ISHAAN_L, "activity", None, "Painted", True, ARJUN_STAFF),
                    (D4, "ten-ls", ANAYA_L, "toilet", None, None, True, ARJUN_STAFF),
                    (D_RV, "ten-rv", OLIVER_L, "drink", "all", None, True, RV_STAFF),
                ),
                start=1,
            )
        ],
    )
    run(
        conn,
        "INSERT INTO observations (id, tenant_id, learner_ids, observed_at, text, milestone_outcome_ids, "
        "ai_suggested_outcome_ids, media_item_ids, shared_with_family, client_id, device_id, "
        "recorded_by_staff_profile_id, created_at, updated_at) VALUES (:id, :t, :l, '2026-12-01T06:00:00Z', "
        ":txt, :m, '{}', '{}', :sh, :c, NULL, :by, '2026-12-01T06:05:00Z', "
        "'2026-12-01T06:05:00Z')",
        [
            {
                "id": i,
                "t": t,
                "l": lrn,
                "txt": seal("observations.text", OBS_TEXT, t),
                "m": m,
                "sh": sh,
                "c": uid(n),
                "by": by,
            }
            for n, (i, t, lrn, m, sh, by) in enumerate(
                (
                    (O1, "ten-ls", [ROHAN_L, ANAYA_L], [OUT1], True, ARJUN_STAFF),
                    (O2, "ten-ls", [ANAYA_L], [], True, ARJUN_STAFF),
                    (O3, "ten-ls", [ROHAN_L], [], False, ARJUN_STAFF),
                    (O_RV, "ten-rv", [OLIVER_L], [], True, RV_STAFF),
                ),
                start=11,
            )
        ],
    )
    run(
        conn,
        "INSERT INTO milestone_progress (id, tenant_id, learner_id, outcome_id, status, achieved_on, "
        "evidence_observation_ids, assessed_by_staff_profile_id, updated_at) VALUES (:id, :t, :l, :o, :s, :on, :ev, "
        ":by, '2026-12-01T07:00:00Z')",
        [
            {"id": "m37-mp-1", "t": "ten-ls", "l": ROHAN_L, "o": OUT1, "s": "achieved", "on": "2026-12-01",
             "ev": [O1], "by": ARJUN_STAFF},
            {"id": "m37-mp-2", "t": "ten-ls", "l": ANAYA_L, "o": OUT2, "s": "emerging", "on": None, "ev": [],
             "by": ARJUN_STAFF},
            {"id": "m37-mp-rv", "t": "ten-rv", "l": OLIVER_L, "o": OUT_RV, "s": "not_yet", "on": None, "ev": [],
             "by": RV_STAFF},
        ],
    )  # fmt: skip
    run(
        conn,
        "INSERT INTO pickup_checks (id, tenant_id, learner_id, date, kind, at, collector_kind, collector_ref_id, "
        "verification, outcome, refused_reason, client_id, device_id, recorded_by_staff_profile_id) VALUES "
        "(:id, :t, :l, :d, 'pick_up', '2026-12-01T10:00:00Z', :ck, :ref, 'photo_id', :out, :why, :c, NULL, :by)",
        [
            {"id": P1, "t": "ten-ls", "l": ROHAN_L, "d": "2026-12-01", "ck": "guardian", "ref": "grl-ls-rohan",
             "out": "released", "why": None, "c": uid(21), "by": ARJUN_STAFF},
            {"id": P2, "t": "ten-ls", "l": ANAYA_L, "d": "2026-12-02", "ck": "transport", "ref": None,
             "out": "refused", "why": seal("pickup_checks.refused_reason", REFUSED_TEXT, "ten-ls"), "c": uid(22),
             "by": ARJUN_STAFF},
            {"id": P_RV, "t": "ten-rv", "l": OLIVER_L, "d": "2026-12-01", "ck": "staff", "ref": None,
             "out": "released", "why": None, "c": uid(23), "by": RV_STAFF},
        ],
    )  # fmt: skip
    run(
        conn,
        "INSERT INTO ratio_snapshots (id, tenant_id, class_group_id, at, children_present, staff_present, "
        "max_children_per_staff, within_ratio) VALUES (:id, :t, :g, :at, :ch, 2, 4, :w)",
        [
            {"id": "m37-r1", "t": "ten-ls", "g": CG_A, "at": "2026-12-01T05:00:00Z", "ch": 8, "w": True},
            {"id": "m37-r2", "t": "ten-ls", "g": CG_B, "at": "2026-12-01T04:00:00Z", "ch": 9, "w": False},
            {"id": "m37-r-rv", "t": "ten-rv", "g": CG_RV, "at": "2026-12-01T04:00:00Z", "ch": 1,
             "w": True},
        ],
    )  # fmt: skip
    source = json.dumps([{"moduleId": "M37", "recordType": "diaryEntry", "recordId": D1, "label": "Lunch"}])
    run(
        conn,
        "INSERT INTO day_summaries (id, tenant_id, learner_id, date, ai_generated, tier, locale, text, sources, "
        "status, sent_by_staff_profile_id, sent_at) VALUES (:id, :t, :l, '2026-12-01', true, 'fast', 'en-IN', "
        ":txt, CAST(:src AS jsonb), :st, :by, :at)",
        [
            {"id": i, "t": t, "l": lrn, "txt": seal("day_summaries.text", SUMMARY_TEXT, t), "src": source, "st": st,
             "by": by if st == "sent" else None, "at": "2026-12-01T12:00:00Z" if st == "sent" else None}
            for i, t, lrn, st, by in (
                (S1, "ten-ls", ROHAN_L, "sent", ARJUN_STAFF),
                (S2, "ten-ls", ROHAN_L, "draft", None),
                (S3, "ten-ls", ANAYA_L, "sent", ARJUN_STAFF),
                (S_RV, "ten-rv", OLIVER_L, "sent", RV_STAFF),
            )
        ],
    )  # fmt: skip


@pytest.fixture
def m37(test_db: DbUrls, client: TestClient, monkeypatch: pytest.MonkeyPatch) -> Iterator[Engine]:
    monkeypatch.setattr(m37_service, "_now", lambda: FROZEN)
    vault: Vault = cast(FastAPI, client.app).state.vault
    engine = create_engine(test_db.owner_url)
    with engine.begin() as conn:
        _seed_people(conn)
        _seed_records(conn, vault)
    try:
        yield engine
    finally:
        with engine.begin() as conn:
            conn.execute(text("ALTER TABLE pickup_checks DISABLE TRIGGER pickup_checks_append_only"))
            for table in TABLES:
                conn.execute(text(f"DELETE FROM {table} WHERE tenant_id LIKE 'ten-%'"))  # noqa: S608
            conn.execute(text("ALTER TABLE pickup_checks ENABLE TRIGGER pickup_checks_append_only"))
            for table, col, pat in (
                ("learners", "id", "m37-%"),
                ("class_groups", "id", "m37-%"),
                ("programs", "id", "m37-%"),
                ("outcomes", "id", "m37-%"),
                ("outcome_frameworks", "id", "m37-%"),
                ("idempotency_keys", "user_id", "usr-m37-%"),
                ("idempotency_keys", "user_id", "usr-ls-%"),
                ("sessions", "user_id", "usr-m37-%"),
                ("role_assignments", "user_id", "usr-m37-%"),
                ("role_permissions", "role_id", "role-m37-%"),
                ("roles", "id", "role-m37-%"),
                ("users", "id", "usr-m37-%"),
                ("role_profiles", "id", "rp-m37-%"),
                ("people", "id", "per-m37-%"),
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


def test_reads_unseal_columns_and_audit_sensitive_pages(
    client: TestClient, kc: FakeKeycloak, m37: Engine, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    for pair in SEALED_COLS:
        assert ENCRYPTED_COLUMNS[pair].purpose == "tenant_data"
        assert ENCRYPTED_COLUMNS[pair].field == ".".join(pair)
    with m37.connect() as conn:
        for table, column in SEALED_COLS:
            values = conn.scalars(text(f"SELECT {column} FROM {table} WHERE {column} IS NOT NULL")).all()  # noqa: S608
            assert values and all(v.startswith("v1:") for v in values), (table, column)
            for plain in (NOTE_TEXT, "Painted", OBS_TEXT, SUMMARY_TEXT, REFUSED_TEXT):
                assert all(plain not in v for v in values)

    as_user(client, kc)
    with m37.connect() as conn:
        before_obs = int(
            conn.scalar(text("SELECT count(*) FROM audit_events WHERE action = 'm37.observation.sensitiveRead'")) or 0
        )
        before_sum = int(
            conn.scalar(text("SELECT count(*) FROM audit_events WHERE action = 'm37.daySummary.sensitiveRead'")) or 0
        )
    assert items(get(client, "observations"))[0]["text"] == OBS_TEXT
    assert items(get(client, "observations", learnerId=ROHAN_L))[0]["text"] == OBS_TEXT
    assert items(get(client, "observations", page="3", pageSize="2")) == []
    assert items(get(client, "day-summaries"))[0]["text"] == SUMMARY_TEXT
    assert items(get(client, "day-summaries", learnerId=ROHAN_L))[0]["text"] == SUMMARY_TEXT
    assert items(get(client, "day-summaries", page="3", pageSize="2")) == []
    assert items(get(client, "pickup-checks"))[1]["refusedReason"] == REFUSED_TEXT
    with m37.connect() as conn:
        obs_events = conn.execute(
            text(
                "SELECT target_type, target_id, changes::text FROM audit_events "
                "WHERE action = 'm37.observation.sensitiveRead' ORDER BY seq"
            )
        ).all()[before_obs:]
        sum_events = conn.execute(
            text(
                "SELECT target_type, target_id, changes::text FROM audit_events "
                "WHERE action = 'm37.daySummary.sensitiveRead' ORDER BY seq"
            )
        ).all()[before_sum:]
    assert [tuple(r) for r in obs_events] == [
        ("observation", "observationList", "[]"),
        ("observation", ROHAN_L, "[]"),
    ]
    assert [tuple(r) for r in sum_events] == [
        ("daySummary", "daySummaryList", "[]"),
        ("daySummary", ROHAN_L, "[]"),
    ]
    for plain in (NOTE_TEXT, "Painted", OBS_TEXT, SUMMARY_TEXT, REFUSED_TEXT):
        assert plain not in caplog.text


@pytest.mark.usefixtures("m37")
def test_destroyed_key_blocks_sealed_reads(client: TestClient, kc: FakeKeycloak) -> None:
    as_user(client, kc)
    vault: FakeVault = cast(FastAPI, client.app).state.vault
    data_key = key_name("ten-ls", "tenant_data")
    asyncio.run(vault.destroy(data_key))
    cast(FastAPI, client.app).state.field_cipher.forget(data_key)
    for path in ("diary-entries", "observations", "day-summaries", "pickup-checks"):
        res = get(client, path)
        assert res.status_code == 500 and res.json()["error"]["code"] == "internal", path
        for plain in (NOTE_TEXT, OBS_TEXT, SUMMARY_TEXT, REFUSED_TEXT):
            assert plain not in res.text


def test_seal_migration_refuses_existing_plaintext(m37: Engine) -> None:
    migration = import_module("migrations.versions.0066_seal_early_years")
    with m37.connect() as conn, conn.begin() as txn, Operations.context(MigrationContext.configure(conn)):
        import_module("migrations.versions.0119_stage6_safety_hardening").downgrade()
        migration.downgrade()
        for table, column, row_id in (
            ("diary_entries", "note", D2),
            ("observations", "text", O1),
            ("day_summaries", "text", S1),
            ("pickup_checks", "refused_reason", P2),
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


@pytest.mark.usefixtures("m37")
def test_staff_read_every_learner_with_filters_and_paging(client: TestClient, kc: FakeKeycloak) -> None:
    as_user(client, kc)  # Priya: records diaries and checks pickups
    diary = get(client, "diary-entries")
    assert ids(diary) == [D1, D2, D3, D4] and all(set(row) == DIARY_KEYS for row in items(diary))
    unshared = next(row for row in items(diary) if row["id"] == D2)
    assert (unshared["note"], unshared["sharedWithFamily"], unshared["date"]) == (NOTE_TEXT, False, "2026-12-01")
    assert ids(get(client, "diary-entries", learnerId=ROHAN_L, date="2026-12-01")) == [D1, D2]
    assert ids(get(client, "diary-entries", date="2026-12-02")) == []
    for bad in ("not-a-date", "20261201", "2026-02-30"):
        res = get(client, "diary-entries", date=bad)
        assert res.status_code == 400 and res.json()["error"]["details"][0]["path"] == "date", bad
    for missing in ("missing", OLIVER_L):
        assert get(client, "diary-entries", learnerId=missing).status_code == 404
    paged = get(client, "diary-entries", page="2", pageSize="3").json()
    assert ([row["id"] for row in paged["items"]], paged["total"]) == ([D4], 4)

    obs = get(client, "observations")
    assert ids(obs) == [O1, O2, O3] and set(items(obs)[0]) == OBSERVATION_KEYS
    assert items(obs)[0]["learnerIds"] == [ROHAN_L, ANAYA_L]
    assert ids(get(client, "observations", learnerId=ROHAN_L)) == [O1, O3]
    milestones = items(get(client, "milestone-progress"))
    assert [(r["learnerId"], r["outcomeId"]) for r in milestones] == [(ANAYA_L, OUT2), (ROHAN_L, OUT1)]
    assert set(milestones[0]) == MILESTONE_KEYS and milestones[1]["achievedOn"] == "2026-12-01"
    summaries = get(client, "day-summaries")
    assert ids(summaries) == [S1, S2, S3] and set(items(summaries)[0]) == SUMMARY_KEYS
    assert items(summaries)[0]["aiGenerated"] is True and items(summaries)[0]["sources"][0]["recordId"] == D1
    pickups = get(client, "pickup-checks")
    assert ids(pickups) == [P1, P2] and set(items(pickups)[0]) == PICKUP_KEYS
    assert items(pickups)[1]["refusedReason"] == "Not on the list"
    assert ids(get(client, "pickup-checks", learnerId=ANAYA_L, date="2026-12-02")) == [P2]
    assert get(client, "pickup-checks", learnerId=OLIVER_L).status_code == 404
    assert get(client, "pickup-checks", date="2026-13-01").status_code == 400
    ratios = items(get(client, "ratio-snapshots"))
    assert [(r["classGroupId"], r["withinRatio"]) for r in ratios] == [
        (CG_B, False),
        (CG_A, True),
    ]
    assert set(ratios[0]) == RATIO_KEYS

    as_user(client, kc, TEACHER)  # a teacher who is also Kavya's guardian: staff view
    assert ids(get(client, "diary-entries")) == [D1, D2, D3, D4]
    assert ids(get(client, "day-summaries", learnerId=ROHAN_L)) == [S1, S2]


@pytest.mark.usefixtures("m37")
def test_families_see_only_their_own_children_and_what_is_shared(client: TestClient, kc: FakeKeycloak) -> None:
    as_user(client, kc, SUNITA)  # guardian of Rohan and Ishaan
    assert ids(get(client, "diary-entries")) == [D1, D3]  # Rohan's unshared note is hidden
    assert [row["note"] for row in items(get(client, "diary-entries"))] == [None, "Painted"]
    assert ids(get(client, "diary-entries", learnerId=ROHAN_L)) == [D1]
    for learner in (ANAYA_L, KAVYA_L, OLIVER_L, "missing"):
        for path in ("diary-entries", "observations", "milestone-progress", "day-summaries"):
            assert get(client, path, learnerId=learner).status_code == 404, (path, learner)
    obs = items(get(client, "observations"))
    assert [(row["id"], row["learnerIds"], row["text"]) for row in obs] == [
        (O1, [ROHAN_L], OBS_TEXT)
    ]  # Anaya's id removed, O3 unshared
    assert [r["learnerId"] for r in items(get(client, "milestone-progress"))] == [ROHAN_L]
    assert [(row["id"], row["text"]) for row in items(get(client, "day-summaries"))] == [
        (S1, SUMMARY_TEXT)
    ]  # the draft is not sent yet
    for path in ("pickup-checks", "ratio-snapshots"):
        res = get(client, path)
        assert res.status_code == 403 and res.json()["error"]["code"] == "forbidden", path

    as_user(client, kc, DEEPAK)  # guardian of Anaya
    assert ids(get(client, "diary-entries")) == [D4]
    assert [(row["id"], row["learnerIds"]) for row in items(get(client, "observations"))] == [
        (O1, [ANAYA_L]),
        (O2, [ANAYA_L]),
    ]
    assert ids(get(client, "day-summaries")) == [S3]
    assert get(client, "diary-entries", learnerId=ROHAN_L).status_code == 404

    as_user(client, kc, ROHAN)  # the learner reads his own shared records
    assert ids(get(client, "diary-entries")) == [D1]
    assert [row["learnerIds"] for row in items(get(client, "observations"))] == [[ROHAN_L]]
    assert get(client, "diary-entries", learnerId=ISHAAN_L).status_code == 404
    assert get(client, "pickup-checks").status_code == 403


@pytest.mark.usefixtures("m37")
def test_record_order_of_checks_replay_and_institution_date(
    client: TestClient, kc: FakeKeycloak, m37: Engine, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    as_user(client, kc, SUNITA)
    assert record(client, VALID, "k-x").status_code == 403  # no record permission
    as_user(client, kc, NOSTAFF)
    assert record(client, "not json", "k-ns").status_code == 403  # no staff profile at all
    as_user(client, kc, LATER)
    assert record(client, VALID, "k-later").status_code == 403  # staff only from 4 December (institution date)
    as_user(client, kc, NEWSTAFF)  # staff from 3 December: today in Kolkata, tomorrow in UTC (D103)
    assert record(client, VALID, None).status_code == 400
    cases: list[tuple[Any, list[str]]] = [
        ("not json", ["body"]),
        ([1], ["body"]),
        ({**VALID, "extra": NOTE_TEXT}, ["body"]),
        ({**VALID, "clientId": "not-a-uuid"}, ["clientId"]),
        ({**VALID, "kind": "medication"}, ["kind"]),
        ({**VALID, "occurredAt": "2026-12-03T00:15:00+05:30"}, ["occurredAt"]),
        ({**VALID, "napEndedAt": None}, ["napEndedAt"]),
        ({**VALID, "napEndedAt": "2026-12-02T18:45:00Z"}, ["napEndedAt"]),
        ({**VALID, "kind": "meal", "napEndedAt": None}, ["amount"]),
        ({**VALID, "kind": "nappy", "napEndedAt": None}, ["nappyState"]),
        ({**VALID, "note": "x" * 501}, ["note"]),
        ({**VALID, "sharedWithFamily": "yes"}, ["sharedWithFamily"]),
        ({k: v for k, v in VALID.items() if k != "learnerId"}, ["learnerId"]),
    ]
    for n, (body, paths) in enumerate(cases):
        res = record(client, body, f"k-bad-{n}")
        assert res.status_code == 422, (body, res.text)
        details = res.json()["error"]["details"]
        assert [d["path"] for d in details] == paths, body
        assert all(d["message"] == "Invalid diary entry field" for d in details)
        assert NOTE_TEXT not in res.text
    for n, learner in enumerate((OLIVER_L, "missing")):
        assert record(client, {**VALID, "learnerId": learner}, f"k-404-{n}").status_code == 404
    for n, (start, end) in enumerate((("2026-12-02T20:06:00Z", None), ("2026-11-25T19:59:00Z", None))):
        res = record(client, {**VALID, "kind": "activity", "occurredAt": start, "napEndedAt": end}, f"k-time-{n}")
        assert res.status_code == 422 and res.json()["error"]["details"][0]["path"] == "occurredAt"

    created = record(client, VALID, "k-new")
    assert created.status_code == 201, created.text
    entry = created.json()
    assert set(entry) == DIARY_KEYS
    assert (entry["date"], entry["recordedByStaffProfileId"], entry["note"]) == ("2026-12-03", NEW_STAFF, NOTE_TEXT)
    assert (entry["createdAt"], entry["clientId"]) == ("2026-12-02T20:00:00Z", NEW_CLIENT)
    again = record(client, VALID, "k-new")  # the guard's stored response inside the key window
    assert again.status_code == 201 and again.json()["id"] == entry["id"]
    replay = record(client, {"clientId": NEW_CLIENT}, "k-later-replay")  # the outbox after the key window
    assert replay.status_code == 200 and replay.json() == entry
    as_user(client, kc)  # another staff member replaying the same capture
    assert record(client, {**VALID, "note": None}, "k-priya").status_code == 200

    with m37.connect() as conn:
        stored = conn.execute(
            text("SELECT count(*), max(request_key), max(note) FROM diary_entries WHERE client_id = :c"),
            {"c": NEW_CLIENT},
        ).one()
    assert stored[0] == 1 and stored[1] == "k-new" and stored[2].startswith("v1:") and NOTE_TEXT not in stored[2]
    trail = audits(m37, entry["id"])
    assert len(trail) == 1 and trail[0][0] == "m37.diary.recorded"
    assert '"note"' in trail[0][1] and NOTE_TEXT not in trail[0][1] and '"amount"' not in trail[0][1]
    assert NOTE_TEXT not in caplog.text

    as_user(client, kc, SUNITA)  # Rohan's family reads the shared entry on the institution's date
    assert entry["id"] in ids(get(client, "diary-entries", learnerId=ROHAN_L, date="2026-12-03"))


@pytest.mark.usefixtures("m37")
def test_a_concurrent_capture_of_the_same_client_id_answers_as_a_replay(
    client: TestClient, kc: FakeKeycloak, m37: Engine, monkeypatch: pytest.MonkeyPatch
) -> None:
    as_user(client, kc, TEACHER)
    first = record(client, VALID, "k-first")
    assert first.status_code == 201, first.text
    lookups: list[str | None] = []
    stored = m37_service._stored

    async def missed_once(auth: Any, client_id: str | None) -> Any:
        # The second request's replay lookup runs before the first one committed: it sees nothing.
        lookups.append(client_id)
        return None if len(lookups) == 1 else await stored(auth, client_id)

    monkeypatch.setattr(m37_service, "_stored", missed_once)
    second = record(client, {**VALID, "note": None}, "k-second")
    assert second.status_code == 200 and second.json() == first.json()
    assert lookups == [NEW_CLIENT, NEW_CLIENT]  # the unique key refused the insert; the stored entry is returned
    assert len(audits(m37, first.json()["id"])) == 1


@pytest.mark.usefixtures("m37")
def test_module_switch_blocks_all_routes_before_the_body(client: TestClient, kc: FakeKeycloak, m37: Engine) -> None:
    as_user(client, kc)
    switch = text("UPDATE entitlements SET enabled = :on WHERE tenant_id = 'ten-ls' AND module_id = 'M37'")
    with m37.begin() as conn:
        conn.execute(switch, {"on": False})
    try:
        for path in (
            "diary-entries",
            "observations",
            "milestone-progress",
            "day-summaries",
            "pickup-checks",
            "ratio-snapshots",
        ):
            res = get(client, path)
            assert res.status_code == 403 and res.json()["error"]["code"] == "module_disabled", path
        res = record(client, "not json", "k-off")
        assert res.status_code == 403 and res.json()["error"]["code"] == "module_disabled"
    finally:
        with m37.begin() as conn:
            conn.execute(switch, {"on": True})


@pytest.mark.usefixtures("m37")
def test_db_checks_grants_and_isolation(m37: Engine, test_db: DbUrls) -> None:
    for sql in (
        "UPDATE diary_entries SET amount = NULL WHERE id = 'm37-d1'",  # a meal without an amount
        "UPDATE diary_entries SET kind = 'nap' WHERE id = 'm37-d4'",  # a nap without its end
        "UPDATE diary_entries SET nappy_state = 'wet' WHERE id = 'm37-d4'",  # not a nappy change
        "UPDATE diary_entries SET client_id = 'not-a-uuid' WHERE id = 'm37-d1'",
        "UPDATE diary_entries SET client_id = '00000000-0000-4000-8000-000000000002' WHERE id = 'm37-d1'",
        "UPDATE diary_entries SET note = 'Plain fixture' WHERE id = 'm37-d2'",
        "UPDATE diary_entries SET learner_id = 'm37-l-oliver' WHERE id = 'm37-d1'",  # another tenant's learner
        "UPDATE observations SET text = 'Plain fixture' WHERE id = 'm37-o1'",
        "UPDATE observations SET learner_ids = '{}' WHERE id = 'm37-o2'",
        "UPDATE observations SET learner_ids = ARRAY['m37-l-anaya', 'm37-l-anaya'] WHERE id = 'm37-o2'",
        "UPDATE milestone_progress SET achieved_on = NULL WHERE id = 'm37-mp-1'",
        "UPDATE milestone_progress SET outcome_id = 'm37-out-rv' WHERE id = 'm37-mp-1'",  # another tenant's outcome
        "UPDATE milestone_progress SET learner_id = 'm37-l-rohan', outcome_id = 'm37-out-1' WHERE id = 'm37-mp-2'",
        "UPDATE ratio_snapshots SET within_ratio = true WHERE id = 'm37-r2'",
        "UPDATE ratio_snapshots SET max_children_per_staff = 31 WHERE id = 'm37-r1'",
        "UPDATE day_summaries SET text = 'Plain fixture' WHERE id = 'm37-s1'",
        "UPDATE day_summaries SET ai_generated = false WHERE id = 'm37-s1'",
        "UPDATE day_summaries SET status = 'sent' WHERE id = 'm37-s2'",  # without a person and time
        "UPDATE day_summaries SET sources = '[]' WHERE id = 'm37-s1'",
    ):
        with pytest.raises(IntegrityError), m37.begin() as conn:
            conn.execute(text(sql))

    # Exercise the underlying constraints independently of the new append-only trigger.
    with m37.connect() as conn, conn.begin() as txn:
        conn.execute(text("ALTER TABLE pickup_checks DISABLE TRIGGER pickup_checks_append_only"))
        for sql in (
            "UPDATE pickup_checks SET collector_ref_id = NULL WHERE id = 'm37-p1'",
            "UPDATE pickup_checks SET refused_reason = NULL WHERE id = 'm37-p2'",
            "UPDATE pickup_checks SET refused_reason = 'Plain fixture' WHERE id = 'm37-p2'",
        ):
            with pytest.raises(IntegrityError), conn.begin_nested():
                conn.execute(text(sql))
        txn.rollback()

    for sql in (
        "UPDATE pickup_checks SET id = id WHERE id = 'm37-p1'",
        "DELETE FROM pickup_checks WHERE id = 'm37-p1'",
        "TRUNCATE pickup_checks",
    ):
        with pytest.raises(DBAPIError, match="append-only"), m37.begin() as conn:
            conn.execute(text(sql))

    app = create_engine(test_db.app_url)
    try:
        for sql in (
            "UPDATE diary_entries SET note = 'Changed' WHERE id = 'm37-d2'",
            "DELETE FROM diary_entries WHERE id = 'm37-d1'",
            "UPDATE day_summaries SET status = 'sent' WHERE id = 'm37-s2'",
            "INSERT INTO ratio_snapshots (id, tenant_id, class_group_id, at, children_present, staff_present, "
            "max_children_per_staff, within_ratio) VALUES ('m37-r-new', 'ten-ls', 'm37-cg-a', now(), 0, 0, "
            "1, true)",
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

    with m37.connect() as conn:
        for name in TABLES:
            privileges = conn.execute(
                text(
                    "SELECT has_table_privilege('nexus_app', :n, 'SELECT'), has_table_privilege('nexus_app', :n, "
                    "'INSERT'), has_table_privilege('nexus_app', :n, 'UPDATE'), "
                    "has_table_privilege('nexus_app', :n, 'DELETE')"
                ),
                {"n": name},
            ).one()
            assert tuple(privileges) == (True, name == "diary_entries", False, False), name
        names = conn.execute(
            text("SELECT column_name FROM information_schema.columns WHERE table_name = ANY(:t)"), {"t": list(TABLES)}
        ).scalars()
        for name in names:
            assert not any(word in name for word in ("medic", "health", "face", "biometric")), name


def test_models_match_the_migration_with_forced_rls(test_db: DbUrls) -> None:
    engine = create_engine(test_db.owner_url)
    try:
        with engine.connect() as conn:
            inspector = inspect(conn)
            for model in (DiaryEntry, Observation, MilestoneProgress, PickupCheck, RatioSnapshot, DaySummary):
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
