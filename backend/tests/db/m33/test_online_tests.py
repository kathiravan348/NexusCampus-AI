"""M33 API reads: paging, visibility per role, answer-key secrecy, results masking, negative scores, module switch,
tenant isolation, DB checks, forced RLS, SELECT-only grants and schema agreement (NEX-284)."""

import asyncio
import json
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

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.models import Base
from nexus.core.vault import key_name
from nexus.modules.m33.models import (
    ItemStatistic,
    OnlineTest,
    QuestionBank,
    QuestionItem,
)
from nexus.modules.m33.models import TestAttempt as AttemptModel
from nexus.modules.m33.models import TestResponse as ResponseModel
from nexus.modules.m33.service import learner_attempt
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.fake_keycloak import FakeKeycloak

API = "/api/v1/"
YEAR = "cal-ls-2026"
TEACHER = {"email": "arjun.mehta@littlesteps.example.edu", "sub": "kc-arjun"}
EDITOR = {"email": "editor.m33@littlesteps.example.edu", "sub": "kc-editor-m33"}
TEACHER_READ = {"email": "teacher.m33@littlesteps.example.edu", "sub": "kc-teacher-m33"}
LEARNER_BANK = {"email": "learnerbank.m33@littlesteps.example.edu", "sub": "kc-lbank-m33"}
ROHAN = {"email": "rohan.m33@littlesteps.example.edu", "sub": "kc-rohan-m33"}
PEER = {"email": "peer.m33@littlesteps.example.edu", "sub": "kc-peer-m33"}
OUTSIDER = {"email": "outsider.m33@littlesteps.example.edu", "sub": "kc-outsider-m33"}
GUARDIAN = {"email": "sunita.rao@family.test", "sub": "kc-sunita"}

SP_CLASS, SP_DRAFT, SP_OTHER, SP_RV = "m33-sp-class", "m33-sp-draft", "m33-sp-other", "m33-sp-rv"
B_INST, B_GRP, B_RV = "m33-bank-inst", "m33-bank-grp", "m33-bank-rv"
Q_SC, Q_MC, Q_ST, Q_NUM, Q_ESSAY, Q_ORD, Q_RV = (
    "m33-q-sc",
    "m33-q-mc",
    "m33-q-st",
    "m33-q-num",
    "m33-q-essay",
    "m33-q-ord",
    "m33-q-rv",
)
T_IMM, T_AO, T_AC, T_MAN, T_ARCH = "m33-t-imm", "m33-t-ao", "m33-t-ac", "m33-t-man", "m33-t-arch"
T_DRAFT, T_NOSPACE, T_INDRAFT, T_OTHER, T_RV = (
    "m33-t-draft",
    "m33-t-nospace",
    "m33-t-indraft",
    "m33-t-other",
    "m33-t-rv",
)
ATT_IMM_ROHAN, ATT_IMM_PEER = "m33-att-imm-rohan", "m33-att-imm-peer"
ATT_AO_ROHAN, ATT_AO_MARKED = "m33-att-ao-rohan", "m33-att-ao-marked"
ATT_AC_ROHAN = "m33-att-ac-rohan"
ATT_MAN_ROHAN, ATT_MAN_MARKED, ATT_MAN_RELEASED = (
    "m33-att-man-rohan",
    "m33-att-man-marked",
    "m33-att-man-released",
)
ATT_NOSPACE, ATT_RV = "m33-att-nospace", "m33-att-rv"

U1 = "11111111-1111-4111-8111-111111111133"
U2 = "22222222-2222-4222-8222-222222222233"
U3 = "33333333-3333-4333-8333-333333333333"
U4 = "44444444-4444-4444-8444-444444444433"
U5 = "55555555-5555-4555-8555-555555555533"
U6 = "66666666-6666-4666-8666-666666666633"
U7 = "77777777-7777-4777-8777-777777777733"
U8 = "88888888-8888-4888-8888-888888888834"
U9 = "99999999-9999-4999-8999-999999999934"
U10 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa34"

BANK_KEYS = {
    "id",
    "tenantId",
    "institutionId",
    "code",
    "name",
    "subjectIds",
    "editorStaffProfileIds",
    "createdAt",
    "updatedAt",
}
ITEM_KEYS = {
    "id",
    "tenantId",
    "bankId",
    "kind",
    "stem",
    "language",
    "options",
    "acceptedAnswers",
    "numericAnswer",
    "maxPoints",
    "negativePoints",
    "difficulty",
    "outcomeIds",
    "qtiIdentifier",
    "explanation",
    "source",
    "status",
    "version",
    "createdByProfileId",
    "createdAt",
    "updatedAt",
}
TEST_KEYS = {
    "id",
    "tenantId",
    "courseSpaceId",
    "assessmentId",
    "title",
    "mode",
    "sections",
    "timeLimitMinutes",
    "opensAt",
    "closesAt",
    "attemptsAllowed",
    "shuffleOptions",
    "showResults",
    "passMarkBps",
    "proctored",
    "status",
    "createdAt",
    "updatedAt",
}
ATTEMPT_KEYS = {
    "id",
    "tenantId",
    "testId",
    "learnerId",
    "attemptNumber",
    "status",
    "startedAt",
    "submittedAt",
    "scorePoints",
    "maxPoints",
    "clientId",
    "deviceId",
}
RESPONSE_KEYS = {
    "id",
    "tenantId",
    "attemptId",
    "itemId",
    "selectedOptionIds",
    "textAnswer",
    "numericAnswer",
    "flagged",
    "autoScore",
    "manualScore",
    "markedByStaffProfileId",
    "answeredAt",
}
STAT_KEYS = {"tenantId", "itemId", "testId", "responses", "facilityBps", "discrimination", "optionCounts", "computedAt"}


def ids(res: Any) -> list[str]:
    assert res.status_code == 200, res.text
    return [row["id"] for row in res.json()["items"]]


def _seed_people_and_spaces(conn: Any) -> None:
    conn.execute(
        text(
            "INSERT INTO programs (id, tenant_id, institution_id, code, name, kind, active) "
            "VALUES ('m33-prog', 'ten-ls', 'ins-ls', 'M33P', 'Program', 'course', true)"
        )
    )
    conn.execute(
        text(
            "INSERT INTO subjects (id, tenant_id, institution_id, code, name, kind, credits, active) "
            "VALUES ('m33-sub', 'ten-ls', 'ins-ls', 'M33S', 'Physics', 'core', NULL, true)"
        )
    )
    for cg in ("m33-cg", "m33-cg-2"):
        conn.execute(
            text(
                "INSERT INTO class_groups (id, tenant_id, institution_id, academic_year_id, program_id, kind, "
                "code, name) VALUES (:g, 'ten-ls', 'ins-ls', :y, 'm33-prog', 'batch', :g, 'Group')"
            ),
            {"g": cg, "y": YEAR},
        )
    conn.execute(
        text(
            "INSERT INTO subject_offerings (id, tenant_id, academic_year_id, class_group_id, subject_id, "
            "staff_profile_ids) VALUES ('m33-off', 'ten-ls', :y, 'm33-cg', 'm33-sub', '{rp-ls-arjun-staff}')"
        ),
        {"y": YEAR},
    )
    for pid, rpid, name, kind in (
        ("per-m33-editor", "rp-m33-editor-staff", "Bank Editor", "staff"),
        ("per-m33-teacher", "rp-m33-teacher-staff", "Class Teacher", "staff"),
        ("per-m33-lbank", "rp-m33-lbank-learner", "Learner With Bank Perm", "learner"),
        ("per-m33-peer", "rp-m33-peer-learner", "Peer Learner", "learner"),
        ("per-m33-outsider", "rp-m33-outsider-learner", "Outsider Learner", "learner"),
    ):
        conn.execute(
            text(
                "INSERT INTO people (id, tenant_id, legal_name, is_minor, preferred_locale, retention_state) "
                "VALUES (:p, 'ten-ls', :n, :minor, 'en-IN', 'active')"
            ),
            {"p": pid, "n": name, "minor": kind == "learner"},
        )
        conn.execute(
            text(
                "INSERT INTO role_profiles (id, tenant_id, person_id, institution_id, campus_id, kind, status, "
                "effective_from) SELECT :rp, tenant_id, :p, institution_id, campus_id, :k, 'active', "
                "'2026-01-01' FROM role_profiles WHERE id = 'rp-ls-rohan-learner'"
            ),
            {"rp": rpid, "p": pid, "k": kind},
        )
    for role_id, rname, perms in (
        ("role-m33-editor", "M33 Bank Editor", ("m33.test.read", "m33.bank.manage")),
        ("role-m33-teacher", "M33 Class Teacher", ("m33.test.read",)),
    ):
        conn.execute(
            text(
                "INSERT INTO roles (id, tenant_id, name, system, allowed_scope_kinds) "
                "VALUES (:r, 'ten-ls', :n, false, ARRAY['own']::varchar[])"
            ),
            {"r": role_id, "n": rname},
        )
        for perm in perms:
            conn.execute(
                text("INSERT INTO role_permissions (role_id, permission_code, tenant_id) VALUES (:r, :p, 'ten-ls')"),
                {"r": role_id, "p": perm},
            )
    learners: tuple[tuple[str, str, str, str, str | None], ...] = (
        ("m33-l-rohan", "rp-ls-rohan-learner", "ten-ls", "ins-ls", "m33-cg"),
        ("m33-l-lbank", "rp-m33-lbank-learner", "ten-ls", "ins-ls", "m33-cg"),
        ("m33-l-peer", "rp-m33-peer-learner", "ten-ls", "ins-ls", "m33-cg"),
        ("m33-l-outsider", "rp-m33-outsider-learner", "ten-ls", "ins-ls", "m33-cg-2"),
        ("m33-l-rv", "rp-rv-oliver-learner", "ten-rv", "ins-rv", None),
    )
    for lid, rpid, ten, ins, group in learners:
        conn.execute(
            text(
                "INSERT INTO learners (id, tenant_id, institution_id, campus_id, person_id, role_profile_id, "
                "learner_number, status, admission_date, retention_state, custom_fields) SELECT :id, :t, :i, "
                "campus_id, person_id, id, :id, 'enrolled', '2026-01-01', 'active', '{}' "
                "FROM role_profiles WHERE id = :p"
            ),
            {"id": lid, "t": ten, "i": ins, "p": rpid},
        )
        if group is not None:
            conn.execute(
                text(
                    "INSERT INTO enrolments (id, tenant_id, learner_id, academic_year_id, program_id, class_group_id, "
                    "roll_number, status, effective_from) VALUES (:id, 'ten-ls', :l, :y, 'm33-prog', :g, '1', "
                    "'active', '2026-01-01')"
                ),
                {"id": f"{lid}-en", "l": lid, "y": YEAR, "g": group},
            )
    for uid, pid, email, role_id in (
        ("usr-m33-editor", "per-m33-editor", EDITOR["email"], "role-m33-editor"),
        ("usr-m33-teacher", "per-m33-teacher", TEACHER_READ["email"], "role-m33-teacher"),
        ("usr-m33-lbank", "per-m33-lbank", LEARNER_BANK["email"], "role-m33-editor"),
        ("usr-m33-rohan", "per-ls-rohan", ROHAN["email"], "role-ls-learner"),
        ("usr-m33-peer", "per-m33-peer", PEER["email"], "role-ls-learner"),
        ("usr-m33-outsider", "per-m33-outsider", OUTSIDER["email"], "role-ls-learner"),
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
                "effective_from, effective_to, granted_by) VALUES (:ra, 'ten-ls', :u, :role, 'own', "
                "NULL, '2026-01-01', NULL, 'usr-ls-priya')"
            ),
            {"ra": f"ra-{uid}", "u": uid, "role": role_id},
        )
    sp_sql = text(
        "INSERT INTO course_spaces (id, tenant_id, institution_id, kind, subject_offering_id, code, title, summary, "
        "academic_year_id, staff_profile_ids, class_group_ids, status, starts_on, ends_on, self_enrol) VALUES "
        "(:id, :t, :i, :kind, :off, 'M33C', 'Space', NULL, :y, :staff, :groups, :st, NULL, NULL, false)"
    )
    for row in (
        {
            "id": SP_CLASS,
            "t": "ten-ls",
            "i": "ins-ls",
            "kind": "class",
            "off": "m33-off",
            "y": YEAR,
            "staff": ["rp-ls-arjun-staff", "rp-m33-teacher-staff"],
            "groups": ["m33-cg"],
            "st": "published",
        },
        {
            "id": SP_DRAFT,
            "t": "ten-ls",
            "i": "ins-ls",
            "kind": "course",
            "off": None,
            "y": None,
            "staff": ["rp-ls-arjun-staff", "rp-m33-teacher-staff"],
            "groups": ["m33-cg"],
            "st": "draft",
        },
        {
            "id": SP_OTHER,
            "t": "ten-ls",
            "i": "ins-ls",
            "kind": "community",
            "off": None,
            "y": None,
            "staff": ["rp-ls-priya-staff"],
            "groups": [],
            "st": "published",
        },
        {
            "id": SP_RV,
            "t": "ten-rv",
            "i": "ins-rv",
            "kind": "community",
            "off": None,
            "y": None,
            "staff": ["rp-rv-helen-staff"],
            "groups": [],
            "st": "published",
        },
    ):
        conn.execute(sp_sql, row)


def _seed_m33(conn: Any, cipher: FieldCipher) -> None:
    now = datetime.now(UTC)
    past, soon = now - timedelta(days=2), now + timedelta(days=2)
    bank_sql = text(
        "INSERT INTO question_banks (id, tenant_id, institution_id, code, name, subject_ids, editor_staff_profile_ids) "
        "VALUES (:id, :t, :i, :code, :name, :subs, :eds)"
    )
    for brow in (
        {
            "id": B_INST,
            "t": "ten-ls",
            "i": "ins-ls",
            "code": "PHY-10",
            "name": "Physics Bank",
            "subs": ["m33-sub"],
            "eds": ["rp-m33-editor-staff"],
        },
        {
            "id": B_GRP,
            "t": "ten-ls",
            "i": None,
            "code": "GRP-CORE",
            "name": "Group Shared Bank",
            "subs": [],
            "eds": ["rp-ls-arjun-staff"],
        },
        {
            "id": B_RV,
            "t": "ten-rv",
            "i": "ins-rv",
            "code": "RV-1",
            "name": "Foreign Bank",
            "subs": [],
            "eds": ["rp-rv-helen-staff"],
        },
    ):
        conn.execute(bank_sql, brow)

    item_sql = text(
        "INSERT INTO question_items (id, tenant_id, bank_id, kind, stem, language, options, accepted_answers, "
        "numeric_answer, max_points, negative_points, difficulty, outcome_ids, qti_identifier, explanation, source, "
        "status, version, created_by_profile_id) VALUES (:id, :t, :b, :k, :stem, 'en-IN', CAST(:opts AS jsonb), "
        "CAST(:acc AS jsonb), CAST(:num AS jsonb), :mp, :np, :diff, '{}', :qti, :exp, :src, :st, 1, :by)"
    )
    items: list[dict[str, Any]] = [
        {
            "id": Q_SC,
            "t": "ten-ls",
            "b": B_INST,
            "k": "single_choice",
            "stem": "SI unit of force?",
            "opts": json.dumps(
                [{"id": "A", "text": "Newton", "correct": True}, {"id": "B", "text": "Joule", "correct": False}]
            ),
            "acc": "[]",
            "num": None,
            "mp": 4.0,
            "np": 1.25,
            "diff": "easy",
            "qti": "qti-sc-1",
            "exp": "SECRET_EXPLANATION_SC",
            "src": "manual",
            "st": "approved",
            "by": "rp-m33-editor-staff",
        },
        {
            "id": Q_MC,
            "t": "ten-ls",
            "b": B_INST,
            "k": "multiple_choice",
            "stem": "Select prime numbers",
            "opts": json.dumps(
                [
                    {"id": "A", "text": "2", "correct": True},
                    {"id": "B", "text": "3", "correct": True},
                    {"id": "C", "text": "4", "correct": False},
                ]
            ),
            "acc": "[]",
            "num": None,
            "mp": 3.0,
            "np": 0.75,
            "diff": "medium",
            "qti": None,
            "exp": "SECRET_EXPLANATION_MC",
            "src": "ai_generated",
            "st": "approved",
            "by": "rp-m33-editor-staff",
        },
        {
            "id": Q_ST,
            "t": "ten-ls",
            "b": B_INST,
            "k": "short_text",
            "stem": "Plant food process?",
            "opts": "[]",
            "acc": json.dumps(["SECRET_SHORT_ANS", "photosynthesis"]),
            "num": None,
            "mp": 2.0,
            "np": 0.25,
            "diff": "easy",
            "qti": None,
            "exp": None,
            "src": "manual",
            "st": "approved",
            "by": "rp-m33-editor-staff",
        },
        {
            "id": Q_NUM,
            "t": "ten-ls",
            "b": B_GRP,
            "k": "numeric",
            "stem": "Gravity g in m/s^2?",
            "opts": "[]",
            "acc": "[]",
            "num": json.dumps({"value": 9.81, "tolerance": 0.05}),
            "mp": 2.5,
            "np": 0.50,
            "diff": "medium",
            "qti": None,
            "exp": "SECRET_EXPLANATION_NUM",
            "src": "manual",
            "st": "approved",
            "by": "rp-ls-arjun-staff",
        },
        {
            "id": Q_ESSAY,
            "t": "ten-ls",
            "b": B_GRP,
            "k": "essay",
            "stem": "Explain Newton's laws",
            "opts": "[]",
            "acc": "[]",
            "num": None,
            "mp": 5.0,
            "np": 0.00,
            "diff": "hard",
            "qti": None,
            "exp": None,
            "src": "manual",
            "st": "in_review",
            "by": "rp-ls-arjun-staff",
        },
        {
            "id": Q_ORD,
            "t": "ten-ls",
            "b": B_GRP,
            "k": "order",
            "stem": "Order planets from sun",
            "opts": json.dumps(
                [
                    {"id": "m1", "text": "Mercury", "correct": False},
                    {"id": "m2", "text": "Venus", "correct": False},
                    {"id": "m3", "text": "Earth", "correct": False},
                ]
            ),
            "acc": "[]",
            "num": None,
            "mp": 3.0,
            "np": 0.00,
            "diff": None,
            "qti": None,
            "exp": None,
            "src": "manual",
            "st": "approved",
            "by": "rp-ls-arjun-staff",
        },
        {
            "id": Q_RV,
            "t": "ten-rv",
            "b": B_RV,
            "k": "true_false",
            "stem": "Sky is blue?",
            "opts": json.dumps(
                [{"id": "T", "text": "True", "correct": True}, {"id": "F", "text": "False", "correct": False}]
            ),
            "acc": "[]",
            "num": None,
            "mp": 2.0,
            "np": 0.00,
            "diff": "easy",
            "qti": None,
            "exp": "Foreign",
            "src": "manual",
            "st": "approved",
            "by": "rp-rv-helen-staff",
        },
    ]
    for irow in items:
        conn.execute(item_sql, irow)

    def fixed_sec(sec_id: str, item_ids: list[str]) -> str:
        return json.dumps([{"id": sec_id, "title": "Section 1", "itemIds": item_ids, "pool": None}])

    pool_sec = json.dumps(
        [
            {
                "id": "sec-pool",
                "title": "Adaptive Pool",
                "itemIds": [],
                "pool": {"bankIds": [B_INST], "outcomeIds": [], "itemCount": 2},
            }
        ]
    )
    test_sql = text(
        "INSERT INTO online_tests (id, tenant_id, course_space_id, assessment_id, title, mode, sections, "
        "time_limit_minutes, opens_at, closes_at, attempts_allowed, shuffle_options, show_results, pass_mark_bps, "
        "proctored, status) VALUES (:id, :t, :sp, NULL, :ti, :mode, CAST(:sec AS jsonb), :tl, :op, :cl, :att, "
        "true, :sr, 4000, :proc, :st)"
    )
    tests: list[dict[str, Any]] = [
        {
            "id": T_IMM,
            "t": "ten-ls",
            "sp": SP_CLASS,
            "ti": "Practice Immediate",
            "mode": "practice",
            "sec": fixed_sec("s1", [Q_SC, Q_NUM]),
            "tl": 30,
            "op": past,
            "cl": soon,
            "att": None,
            "sr": "immediately",
            "proc": False,
            "st": "open",
        },
        {
            "id": T_AO,
            "t": "ten-ls",
            "sp": SP_CLASS,
            "ti": "After Close Open",
            "mode": "graded",
            "sec": fixed_sec("s2", [Q_SC, Q_MC]),
            "tl": 45,
            "op": past,
            "cl": soon,
            "att": 2,
            "sr": "after_close",
            "proc": True,
            "st": "open",
        },
        {
            "id": T_AC,
            "t": "ten-ls",
            "sp": SP_CLASS,
            "ti": "After Close Closed",
            "mode": "graded",
            "sec": fixed_sec("s3", [Q_SC, Q_ST]),
            "tl": 45,
            "op": past,
            "cl": soon,
            "att": 1,
            "sr": "after_close",
            "proc": False,
            "st": "closed",
        },
        {
            "id": T_MAN,
            "t": "ten-ls",
            "sp": SP_CLASS,
            "ti": "Manual Release",
            "mode": "graded",
            "sec": fixed_sec("s4", [Q_SC, Q_ESSAY]),
            "tl": 60,
            "op": past,
            "cl": soon,
            "att": 3,
            "sr": "manual",
            "proc": False,
            "st": "closed",
        },
        {
            "id": T_ARCH,
            "t": "ten-ls",
            "sp": SP_CLASS,
            "ti": "Archived Adaptive",
            "mode": "adaptive",
            "sec": pool_sec,
            "tl": None,
            "op": past,
            "cl": soon,
            "att": 1,
            "sr": "after_close",
            "proc": False,
            "st": "archived",
        },
        {
            "id": T_DRAFT,
            "t": "ten-ls",
            "sp": SP_CLASS,
            "ti": "Draft Test",
            "mode": "graded",
            "sec": fixed_sec("s6", [Q_SC]),
            "tl": 20,
            "op": past,
            "cl": soon,
            "att": 1,
            "sr": "manual",
            "proc": False,
            "st": "draft",
        },
        {
            "id": T_NOSPACE,
            "t": "ten-ls",
            "sp": None,
            "ti": "Space-less Placement",
            "mode": "graded",
            "sec": fixed_sec("s7", [Q_SC]),
            "tl": 20,
            "op": past,
            "cl": soon,
            "att": 1,
            "sr": "immediately",
            "proc": False,
            "st": "open",
        },
        {
            "id": T_INDRAFT,
            "t": "ten-ls",
            "sp": SP_DRAFT,
            "ti": "In Draft Space",
            "mode": "graded",
            "sec": fixed_sec("s8", [Q_SC]),
            "tl": 20,
            "op": past,
            "cl": soon,
            "att": 1,
            "sr": "immediately",
            "proc": False,
            "st": "open",
        },
        {
            "id": T_OTHER,
            "t": "ten-ls",
            "sp": SP_OTHER,
            "ti": "Other Space Test",
            "mode": "graded",
            "sec": fixed_sec("s9", [Q_SC]),
            "tl": 20,
            "op": past,
            "cl": soon,
            "att": 1,
            "sr": "immediately",
            "proc": False,
            "st": "open",
        },
        {
            "id": T_RV,
            "t": "ten-rv",
            "sp": SP_RV,
            "ti": "Foreign Test",
            "mode": "graded",
            "sec": fixed_sec("srv", [Q_RV]),
            "tl": 20,
            "op": past,
            "cl": soon,
            "att": 1,
            "sr": "immediately",
            "proc": False,
            "st": "open",
        },
    ]
    for trow in tests:
        conn.execute(test_sql, trow)

    att_sql = text(
        "INSERT INTO test_attempts (id, tenant_id, test_id, learner_id, attempt_number, status, started_at, "
        "submitted_at, score_points, max_points, client_id, device_id) VALUES (:id, :t, :tid, :lid, :num, :st, "
        ":sat, :sub, :sc, :mp, :cid, NULL)"
    )
    for arow in (
        {
            "id": ATT_IMM_ROHAN,
            "t": "ten-ls",
            "tid": T_IMM,
            "lid": "m33-l-rohan",
            "num": 1,
            "st": "marked",
            "sat": past,
            "sub": past + timedelta(minutes=10),
            "sc": -0.75,
            "mp": 6.5,
            "cid": U1,
        },
        {
            "id": ATT_IMM_PEER,
            "t": "ten-ls",
            "tid": T_IMM,
            "lid": "m33-l-peer",
            "num": 1,
            "st": "released",
            "sat": past,
            "sub": past + timedelta(minutes=12),
            "sc": 6.50,
            "mp": 6.5,
            "cid": U2,
        },
        {
            "id": ATT_AO_ROHAN,
            "t": "ten-ls",
            "tid": T_AO,
            "lid": "m33-l-rohan",
            "num": 1,
            "st": "submitted",
            "sat": past,
            "sub": past + timedelta(minutes=15),
            "sc": 2.25,
            "mp": 7.0,
            "cid": U3,
        },
        {
            "id": ATT_AO_MARKED,
            "t": "ten-ls",
            "tid": T_AO,
            "lid": "m33-l-rohan",
            "num": 2,
            "st": "marked",
            "sat": past + timedelta(minutes=30),
            "sub": past + timedelta(minutes=45),
            "sc": 3.50,
            "mp": 7.0,
            "cid": U8,
        },
        {
            "id": ATT_AC_ROHAN,
            "t": "ten-ls",
            "tid": T_AC,
            "lid": "m33-l-rohan",
            "num": 1,
            "st": "marked",
            "sat": past,
            "sub": past + timedelta(minutes=15),
            "sc": -1.50,
            "mp": 6.0,
            "cid": U4,
        },
        {
            "id": ATT_MAN_ROHAN,
            "t": "ten-ls",
            "tid": T_MAN,
            "lid": "m33-l-rohan",
            "num": 1,
            "st": "submitted",
            "sat": past,
            "sub": past + timedelta(minutes=20),
            "sc": 4.00,
            "mp": 9.0,
            "cid": U5,
        },
        {
            "id": ATT_MAN_MARKED,
            "t": "ten-ls",
            "tid": T_MAN,
            "lid": "m33-l-rohan",
            "num": 2,
            "st": "marked",
            "sat": past + timedelta(minutes=30),
            "sub": past + timedelta(minutes=50),
            "sc": 7.50,
            "mp": 9.0,
            "cid": U9,
        },
        {
            "id": ATT_MAN_RELEASED,
            "t": "ten-ls",
            "tid": T_MAN,
            "lid": "m33-l-rohan",
            "num": 3,
            "st": "released",
            "sat": past + timedelta(hours=1),
            "sub": past + timedelta(hours=1, minutes=20),
            "sc": 8.25,
            "mp": 9.0,
            "cid": U10,
        },
        {
            "id": ATT_NOSPACE,
            "t": "ten-ls",
            "tid": T_NOSPACE,
            "lid": "m33-l-rohan",
            "num": 1,
            "st": "released",
            "sat": past,
            "sub": past + timedelta(minutes=5),
            "sc": 4.00,
            "mp": 4.0,
            "cid": U6,
        },
        {
            "id": ATT_RV,
            "t": "ten-rv",
            "tid": T_RV,
            "lid": "m33-l-rv",
            "num": 1,
            "st": "marked",
            "sat": past,
            "sub": past + timedelta(minutes=5),
            "sc": 2.00,
            "mp": 2.0,
            "cid": U7,
        },
    ):
        conn.execute(att_sql, arow)

    res_sql = text(
        "INSERT INTO test_responses (id, tenant_id, attempt_id, item_id, selected_option_ids, text_answer, "
        "numeric_answer, flagged, auto_score, manual_score, marked_by_staff_profile_id, answered_at) VALUES "
        "(:id, :t, :aid, :iid, :sel, :txt, :num, :flg, :auto, :man, :by, :at)"
    )
    res_rows: tuple[dict[str, Any], ...] = (
        {
            "id": "m33-res-imm-1",
            "t": "ten-ls",
            "aid": ATT_IMM_ROHAN,
            "iid": Q_SC,
            "sel": ["B"],
            "txt": None,
            "num": None,
            "flg": True,
            "auto": -1.25,
            "man": -0.25,
            "by": "rp-ls-arjun-staff",
            "at": past + timedelta(minutes=2),
        },
        {
            "id": "m33-res-imm-2",
            "t": "ten-ls",
            "aid": ATT_IMM_ROHAN,
            "iid": Q_NUM,
            "sel": [],
            "txt": None,
            "num": 9.82,
            "flg": False,
            "auto": 0.50,
            "man": None,
            "by": None,
            "at": past + timedelta(minutes=4),
        },
        {
            "id": "m33-res-peer-1",
            "t": "ten-ls",
            "aid": ATT_IMM_PEER,
            "iid": Q_SC,
            "sel": ["A"],
            "txt": None,
            "num": None,
            "flg": False,
            "auto": 4.00,
            "man": None,
            "by": None,
            "at": past + timedelta(minutes=3),
        },
        {
            "id": "m33-res-ao-1",
            "t": "ten-ls",
            "aid": ATT_AO_ROHAN,
            "iid": Q_SC,
            "sel": ["B"],
            "txt": None,
            "num": None,
            "flg": False,
            "auto": -1.25,
            "man": 3.50,
            "by": "rp-ls-arjun-staff",
            "at": past + timedelta(minutes=5),
        },
        {
            "id": "m33-res-ao-marked",
            "t": "ten-ls",
            "aid": ATT_AO_MARKED,
            "iid": Q_SC,
            "sel": ["A"],
            "txt": None,
            "num": None,
            "flg": False,
            "auto": 4.00,
            "man": 3.50,
            "by": "rp-ls-arjun-staff",
            "at": past + timedelta(minutes=35),
        },
        {
            "id": "m33-res-ac-1",
            "t": "ten-ls",
            "aid": ATT_AC_ROHAN,
            "iid": Q_SC,
            "sel": ["B"],
            "txt": None,
            "num": None,
            "flg": False,
            "auto": -1.25,
            "man": None,
            "by": None,
            "at": past + timedelta(minutes=5),
        },
        {
            "id": "m33-res-ac-2",
            "t": "ten-ls",
            "aid": ATT_AC_ROHAN,
            "iid": Q_ST,
            "sel": [],
            "txt": asyncio.run(
                cipher.encrypt(key_name("ten-ls", "tenant_data"), "test_responses.text_answer", "respiration")
            ),
            "num": None,
            "flg": False,
            "auto": -0.25,
            "man": None,
            "by": None,
            "at": past + timedelta(minutes=6),
        },
        {
            "id": "m33-res-man-1",
            "t": "ten-ls",
            "aid": ATT_MAN_ROHAN,
            "iid": Q_SC,
            "sel": ["A"],
            "txt": None,
            "num": None,
            "flg": False,
            "auto": 4.00,
            "man": 3.75,
            "by": "rp-ls-arjun-staff",
            "at": past + timedelta(minutes=7),
        },
        {
            "id": "m33-res-man-marked",
            "t": "ten-ls",
            "aid": ATT_MAN_MARKED,
            "iid": Q_SC,
            "sel": ["A"],
            "txt": None,
            "num": None,
            "flg": False,
            "auto": 4.00,
            "man": 3.50,
            "by": "rp-ls-arjun-staff",
            "at": past + timedelta(minutes=37),
        },
        {
            "id": "m33-res-man-released",
            "t": "ten-ls",
            "aid": ATT_MAN_RELEASED,
            "iid": Q_SC,
            "sel": ["A"],
            "txt": None,
            "num": None,
            "flg": False,
            "auto": 4.00,
            "man": 3.75,
            "by": "rp-ls-arjun-staff",
            "at": past + timedelta(hours=1, minutes=7),
        },
        {
            "id": "m33-res-rv-1",
            "t": "ten-rv",
            "aid": ATT_RV,
            "iid": Q_RV,
            "sel": ["T"],
            "txt": None,
            "num": None,
            "flg": False,
            "auto": 2.00,
            "man": None,
            "by": None,
            "at": past + timedelta(minutes=2),
        },
    )
    for rrow in res_rows:
        conn.execute(res_sql, rrow)

    stat_sql = text(
        "INSERT INTO item_statistics (id, tenant_id, item_id, test_id, responses, facility_bps, discrimination, "
        "option_counts, computed_at) VALUES (:id, :t, :iid, :tid, :resp, :fac, :disc, CAST(:oc AS jsonb), :at)"
    )
    for strow in (
        {
            "id": "m33-st-imm-sc",
            "t": "ten-ls",
            "iid": Q_SC,
            "tid": T_IMM,
            "resp": 10,
            "fac": 6000,
            "disc": 0.42,
            "oc": json.dumps({"A": 6, "B": 4}),
            "at": past + timedelta(hours=1),
        },
        {
            "id": "m33-st-imm-num",
            "t": "ten-ls",
            "iid": Q_NUM,
            "tid": T_IMM,
            "resp": 10,
            "fac": 8000,
            "disc": -0.15,
            "oc": "{}",
            "at": past + timedelta(hours=1),
        },
        {
            "id": "m33-st-global-sc",
            "t": "ten-ls",
            "iid": Q_SC,
            "tid": None,
            "resp": 25,
            "fac": 7200,
            "disc": 0.51,
            "oc": json.dumps({"A": 18, "B": 7}),
            "at": past + timedelta(hours=1),
        },
        {
            "id": "m33-st-rv",
            "t": "ten-rv",
            "iid": Q_RV,
            "tid": T_RV,
            "resp": 5,
            "fac": 8000,
            "disc": 0.30,
            "oc": json.dumps({"T": 4, "F": 1}),
            "at": past + timedelta(hours=1),
        },
    ):
        conn.execute(stat_sql, strow)


@pytest.fixture
def m33_data(test_db: DbUrls, client: TestClient) -> Iterator[Engine]:
    engine = create_engine(test_db.owner_url)
    cipher: FieldCipher = cast(FastAPI, client.app).state.field_cipher
    with engine.begin() as conn:
        _seed_people_and_spaces(conn)
        _seed_m33(conn, cipher)
    try:
        yield engine
    finally:
        with engine.begin() as conn:
            for table, col, pat in (
                ("item_statistics", "id", "m33-%"),
                ("test_responses", "id", "m33-%"),
                ("test_attempts", "id", "m33-%"),
                ("online_tests", "id", "m33-%"),
                ("question_items", "id", "m33-%"),
                ("question_banks", "id", "m33-%"),
                ("course_spaces", "id", "m33-%"),
                ("enrolments", "id", "m33-%"),
                ("learners", "id", "m33-%"),
                ("subject_offerings", "id", "m33-%"),
                ("class_groups", "id", "m33-%"),
                ("subjects", "id", "m33-%"),
                ("programs", "id", "m33-%"),
                ("sessions", "user_id", "usr-m33-%"),
                ("role_assignments", "user_id", "usr-m33-%"),
                ("role_permissions", "role_id", "role-m33-%"),
                ("roles", "id", "role-m33-%"),
                ("users", "id", "usr-m33-%"),
                ("role_profiles", "id", "rp-m33-%"),
                ("people", "id", "per-m33-%"),
            ):
                conn.execute(text(f"DELETE FROM {table} WHERE {col} LIKE :p"), {"p": pat})  # noqa: S608
        engine.dispose()


def test_seal_migration_refuses_plaintext_answers(m33_data: Engine) -> None:
    migration = import_module("migrations.versions.0070_seal_tests_prep_practice")
    with m33_data.connect() as conn, conn.begin() as txn, Operations.context(MigrationContext.configure(conn)):
        migration.downgrade()
        conn.execute(text("UPDATE test_responses SET text_answer = 'Plain fixture' WHERE id = 'm33-res-ac-2'"))
        with (
            pytest.raises(DBAPIError, match=r"Plaintext in test_responses\.text_answer.*nexus-seed --clear"),
            conn.begin_nested(),
        ):
            migration.upgrade()
        txn.rollback()


@pytest.mark.usefixtures("m33_data")
def test_reads_paging_visibility_masking_and_answer_key_secrecy(client: TestClient, kc: FakeKeycloak) -> None:
    # 1. Manager (Priya): sees all ten-ls banks, items, tests (incl. draft & space-less), attempts, responses, stats.
    sign_in(client, kc)
    banks = client.get(API + "question-banks")
    assert ids(banks) == [B_GRP, B_INST] and set(banks.json()["items"][0].keys()) == BANK_KEYS
    all_items = client.get(API + "question-items")
    assert ids(all_items) == [Q_ESSAY, Q_MC, Q_NUM, Q_ORD, Q_SC, Q_ST]
    assert set(all_items.json()["items"][0].keys()) == ITEM_KEYS
    by_bank = client.get(API + "question-items", params={"bankId": B_INST, "page": 2, "pageSize": 2}).json()
    assert (by_bank["total"], by_bank["page"], by_bank["pageSize"], [i["id"] for i in by_bank["items"]]) == (
        3,
        2,
        2,
        [Q_ST],
    )
    assert client.get(API + "question-items", params={"bankId": B_RV}).status_code == 404
    assert client.get(API + "question-items", params={"bankId": "missing"}).status_code == 404

    all_tests = client.get(API + "online-tests")
    test_ids = ids(all_tests)
    assert len(test_ids) == 9 and T_NOSPACE in test_ids and T_DRAFT in test_ids and T_RV not in test_ids
    assert set(all_tests.json()["items"][0].keys()) == TEST_KEYS
    paged_tests = client.get(API + "online-tests", params={"courseSpaceId": SP_CLASS, "page": 2, "pageSize": 3}).json()
    assert (paged_tests["total"], paged_tests["page"], paged_tests["pageSize"], len(paged_tests["items"])) == (
        6,
        2,
        3,
        3,
    )
    assert client.get(API + "online-tests", params={"courseSpaceId": SP_RV}).status_code == 404
    assert client.get(API + f"online-tests/{T_RV}").status_code == 404
    assert client.get(API + f"online-tests/{T_NOSPACE}").json()["courseSpaceId"] is None
    arch_test = client.get(API + f"online-tests/{T_ARCH}").json()
    assert arch_test["sections"][0]["pool"] == {"bankIds": [B_INST], "outcomeIds": [], "itemCount": 2}
    assert arch_test["opensAt"].endswith("Z") and arch_test["closesAt"].endswith("Z")
    num_item = next(i for i in all_items.json()["items"] if i["id"] == Q_NUM)
    assert num_item["numericAnswer"] == {"value": 9.81, "tolerance": 0.05} and num_item["negativePoints"] == 0.5

    # Manager sees all attempts (with clientId and exact negative scores), unmasked responses, and item statistics.
    imm_atts = client.get(API + f"online-tests/{T_IMM}/attempts")
    assert ids(imm_atts) == [ATT_IMM_PEER, ATT_IMM_ROHAN]
    assert set(imm_atts.json()["items"][0].keys()) == ATTEMPT_KEYS
    rohan_att = imm_atts.json()["items"][1]
    assert rohan_att["clientId"] == U1 and rohan_att["scorePoints"] == -0.75 and rohan_att["maxPoints"] == 6.5
    assert ids(client.get(API + f"online-tests/{T_NOSPACE}/attempts")) == [ATT_NOSPACE]
    assert [
        (a["id"], a["status"], a["scorePoints"])
        for a in client.get(API + f"online-tests/{T_AO}/attempts").json()["items"]
    ] == [(ATT_AO_MARKED, "marked", 3.5), (ATT_AO_ROHAN, "submitted", 2.25)]
    assert [
        (a["id"], a["status"], a["scorePoints"])
        for a in client.get(API + f"online-tests/{T_MAN}/attempts").json()["items"]
    ] == [(ATT_MAN_MARKED, "marked", 7.5), (ATT_MAN_RELEASED, "released", 8.25), (ATT_MAN_ROHAN, "submitted", 4.0)]
    ao_res = client.get(API + f"attempts/{ATT_AO_ROHAN}/responses")
    assert set(ao_res.json()["items"][0].keys()) == RESPONSE_KEYS
    assert ao_res.json()["items"][0]["autoScore"] == -1.25 and ao_res.json()["items"][0]["manualScore"] == 3.5
    assert ao_res.json()["items"][0]["markedByStaffProfileId"] == "rp-ls-arjun-staff"
    man_res = client.get(API + f"attempts/{ATT_MAN_ROHAN}/responses").json()["items"][0]
    assert man_res["autoScore"] == 4.0 and man_res["manualScore"] == 3.75
    stats = client.get(API + f"online-tests/{T_IMM}/item-statistics")
    assert stats.status_code == 200
    stat_items = stats.json()["items"]
    assert [s["itemId"] for s in stat_items] == [Q_NUM, Q_SC]
    assert all(set(s.keys()) == STAT_KEYS for s in stat_items)
    assert stat_items[0]["discrimination"] == -0.15 and stat_items[1]["optionCounts"] == {"A": 6, "B": 4}
    for foreign in (
        f"online-tests/{T_RV}/attempts",
        f"attempts/{ATT_RV}/responses",
        f"online-tests/{T_RV}/item-statistics",
    ):
        assert client.get(API + foreign).status_code == 404

    # 2. Bank editor (m33.bank.manage without m33.test.manage): reads banks/items, 403 on stats, no untaught tests.
    sign_in(client, kc, **EDITOR)
    assert ids(client.get(API + "question-banks")) == [B_GRP, B_INST]
    assert ids(client.get(API + "question-items", params={"bankId": B_GRP})) == [Q_ESSAY, Q_NUM, Q_ORD]
    assert ids(client.get(API + "online-tests")) == []
    assert client.get(API + f"online-tests/{T_IMM}/item-statistics").status_code == 403

    # Learner granted m33.bank.manage is still 403 on both bank routes (even with unknown bankId).
    sign_in(client, kc, **LEARNER_BANK)
    assert client.get(API + "question-banks").status_code == 403
    assert client.get(API + "question-items").status_code == 403
    assert client.get(API + "question-items", params={"bankId": "missing"}).status_code == 403

    # 3. Non-managing class teacher: 403 on banks/items/stats; sees non-draft tests in SP_CLASS (incl. archived);
    # reads all class attempts and unmasked responses.
    visible_class = sorted([T_IMM, T_AO, T_AC, T_MAN, T_ARCH])
    sign_in(client, kc, **TEACHER_READ)
    assert client.get(API + "question-banks").status_code == 403
    assert client.get(API + "question-items").status_code == 403
    assert client.get(API + f"online-tests/{T_IMM}/item-statistics").status_code == 403
    assert client.get(API + "online-tests/missing/item-statistics").status_code == 403
    assert ids(client.get(API + "online-tests")) == visible_class
    for hidden_space in (SP_DRAFT, SP_OTHER, SP_RV, "missing"):
        assert client.get(API + "online-tests", params={"courseSpaceId": hidden_space}).status_code == 404
    for hidden_test in (T_DRAFT, T_NOSPACE, T_INDRAFT, T_OTHER, T_RV):
        assert client.get(API + f"online-tests/{hidden_test}").status_code == 404
    assert ids(client.get(API + f"online-tests/{T_IMM}/attempts")) == [ATT_IMM_PEER, ATT_IMM_ROHAN]
    assert client.get(API + f"online-tests/{T_NOSPACE}/attempts").status_code == 404
    assert client.get(API + f"attempts/{ATT_NOSPACE}/responses").status_code == 404
    assert [
        (a["id"], a["status"], a["scorePoints"])
        for a in client.get(API + f"online-tests/{T_AO}/attempts").json()["items"]
    ] == [(ATT_AO_MARKED, "marked", 3.5), (ATT_AO_ROHAN, "submitted", 2.25)]
    assert [
        (a["id"], a["status"], a["scorePoints"])
        for a in client.get(API + f"online-tests/{T_MAN}/attempts").json()["items"]
    ] == [(ATT_MAN_MARKED, "marked", 7.5), (ATT_MAN_RELEASED, "released", 8.25), (ATT_MAN_ROHAN, "submitted", 4.0)]
    assert client.get(API + f"attempts/{ATT_MAN_ROHAN}/responses").json()["items"][0]["manualScore"] == 3.75
    assert client.get(API + f"attempts/{ATT_MAN_MARKED}/responses").json()["items"][0]["manualScore"] == 3.5
    assert client.get(API + f"attempts/{ATT_MAN_RELEASED}/responses").json()["items"][0]["manualScore"] == 3.75

    # Seeded teacher (Arjun) has m33.test.manage + m33.bank.manage for the campus -> reads banks, stats and the
    # tests of the spaces they teach, drafts too; not those of the whole institution.
    sign_in(client, kc, **TEACHER)
    taught = ids(client.get(API + "online-tests"))
    assert len(taught) == 7 and T_DRAFT in taught and T_NOSPACE not in taught and T_OTHER not in taught
    assert len(client.get(API + f"online-tests/{T_IMM}/item-statistics").json()["items"]) == 2

    # 4. Enrolled learner (Rohan): 403 on banks/items/stats; own attempts; masking for immediately/after_close/manual;
    # negative scores exact; answer key never present in any response.
    sign_in(client, kc, **ROHAN)
    for forbidden in ("question-banks", "question-items", f"online-tests/{T_IMM}/item-statistics"):
        assert client.get(API + forbidden).status_code == 403
    learner_payloads: list[str] = []
    tests_res = client.get(API + "online-tests")
    assert ids(tests_res) == visible_class
    learner_payloads.append(tests_res.text)
    for tid in visible_class:
        r = client.get(API + f"online-tests/{tid}")
        assert r.status_code == 200
        learner_payloads.append(r.text)
    for hidden_test in (T_DRAFT, T_NOSPACE, T_INDRAFT, T_OTHER, T_RV):
        assert client.get(API + f"online-tests/{hidden_test}").status_code == 404
    assert client.get(API + f"online-tests/{T_NOSPACE}/attempts").status_code == 404
    assert client.get(API + f"attempts/{ATT_NOSPACE}/responses").status_code == 404

    rohan_imm_atts = client.get(API + f"online-tests/{T_IMM}/attempts")
    assert ids(rohan_imm_atts) == [ATT_IMM_ROHAN]
    assert rohan_imm_atts.json()["items"][0]["clientId"] == U1
    assert rohan_imm_atts.json()["items"][0]["status"] == "marked"
    assert rohan_imm_atts.json()["items"][0]["scorePoints"] == -0.75
    learner_payloads.append(rohan_imm_atts.text)

    # showResults=immediately -> scores and marker visible (exact negative scores).
    imm_res = client.get(API + f"attempts/{ATT_IMM_ROHAN}/responses")
    assert imm_res.status_code == 200
    imm_rows = imm_res.json()["items"]
    assert [(r["autoScore"], r["manualScore"], r["markedByStaffProfileId"]) for r in imm_rows] == [
        (-1.25, -0.25, "rp-ls-arjun-staff"),
        (0.5, None, None),
    ]
    assert imm_rows[1]["numericAnswer"] == 9.82
    learner_payloads.append(imm_res.text)

    # showResults=after_close while status=open -> attempts hide scores (marked -> submitted) and responses masked.
    ao_atts = client.get(API + f"online-tests/{T_AO}/attempts")
    assert ao_atts.status_code == 200
    assert [(a["id"], a["status"], a["scorePoints"]) for a in ao_atts.json()["items"]] == [
        (ATT_AO_MARKED, "submitted", None),
        (ATT_AO_ROHAN, "submitted", None),
    ]
    learner_payloads.append(ao_atts.text)
    for aid in (ATT_AO_ROHAN, ATT_AO_MARKED):
        ao_learner = client.get(API + f"attempts/{aid}/responses")
        assert ao_learner.status_code == 200
        assert ao_learner.json()["items"][0]["autoScore"] is None
        assert ao_learner.json()["items"][0]["manualScore"] is None
        assert ao_learner.json()["items"][0]["markedByStaffProfileId"] is None
        learner_payloads.append(ao_learner.text)

    # showResults=after_close while status=closed -> attempt and response scores visible (exact negative scores).
    ac_atts = client.get(API + f"online-tests/{T_AC}/attempts")
    assert ac_atts.status_code == 200
    assert [(a["id"], a["status"], a["scorePoints"]) for a in ac_atts.json()["items"]] == [
        (ATT_AC_ROHAN, "marked", -1.5),
    ]
    learner_payloads.append(ac_atts.text)
    ac_learner = client.get(API + f"attempts/{ATT_AC_ROHAN}/responses")
    assert ac_learner.status_code == 200
    assert [r["autoScore"] for r in ac_learner.json()["items"]] == [-1.25, -0.25]
    learner_payloads.append(ac_learner.text)

    # showResults=manual -> submitted and marked attempts hidden (marked -> submitted), released shown (D100).
    man_atts = client.get(API + f"online-tests/{T_MAN}/attempts")
    assert man_atts.status_code == 200
    assert [(a["id"], a["status"], a["scorePoints"]) for a in man_atts.json()["items"]] == [
        (ATT_MAN_MARKED, "submitted", None),
        (ATT_MAN_RELEASED, "released", 8.25),
        (ATT_MAN_ROHAN, "submitted", None),
    ]
    learner_payloads.append(man_atts.text)
    for aid in (ATT_MAN_ROHAN, ATT_MAN_MARKED):
        man_learner = client.get(API + f"attempts/{aid}/responses")
        assert man_learner.status_code == 200
        assert man_learner.json()["items"][0]["autoScore"] is None
        assert man_learner.json()["items"][0]["manualScore"] is None
        assert man_learner.json()["items"][0]["markedByStaffProfileId"] is None
        learner_payloads.append(man_learner.text)
    man_rel_res = client.get(API + f"attempts/{ATT_MAN_RELEASED}/responses")
    assert man_rel_res.status_code == 200
    man_rel_row = man_rel_res.json()["items"][0]
    assert (man_rel_row["autoScore"], man_rel_row["manualScore"], man_rel_row["markedByStaffProfileId"]) == (
        4.0,
        3.75,
        "rp-ls-arjun-staff",
    )
    learner_payloads.append(man_rel_res.text)

    # Peer's attempt is hidden from Rohan.
    assert client.get(API + f"attempts/{ATT_IMM_PEER}/responses").status_code == 404

    # Answer-key fields and secret values never appear in any learner response.
    joined = "\n".join(learner_payloads)
    for forbidden_token in (
        '"correct"',
        '"acceptedAnswers"',
        '"explanation"',
        '"tolerance"',
        "SECRET_EXPLANATION_SC",
        "SECRET_EXPLANATION_MC",
        "SECRET_EXPLANATION_NUM",
        "SECRET_SHORT_ANS",
    ):
        assert forbidden_token not in joined

    # 5. Other learner in class (Peer) sees only own attempt (never Rohan's marked or released attempts); Outsider none.
    sign_in(client, kc, **PEER)
    assert ids(client.get(API + f"online-tests/{T_IMM}/attempts")) == [ATT_IMM_PEER]
    assert ids(client.get(API + f"online-tests/{T_AO}/attempts")) == []
    assert ids(client.get(API + f"online-tests/{T_MAN}/attempts")) == []
    for foreign_att in (ATT_IMM_ROHAN, ATT_AO_MARKED, ATT_MAN_MARKED, ATT_MAN_RELEASED):
        assert client.get(API + f"attempts/{foreign_att}/responses").status_code == 404
    assert ids(client.get(API + f"attempts/{ATT_IMM_PEER}/responses")) == ["m33-res-peer-1"]

    sign_in(client, kc, **OUTSIDER)
    assert ids(client.get(API + "online-tests")) == []
    assert client.get(API + f"online-tests/{T_IMM}").status_code == 404
    assert client.get(API + f"online-tests/{T_IMM}/attempts").status_code == 404
    assert client.get(API + f"attempts/{ATT_IMM_ROHAN}/responses").status_code == 404

    # 6. Guardian (Sunita): no m33.test.read -> 403 on all seven routes.
    sign_in(client, kc, **GUARDIAN)
    for path in (
        "question-banks",
        "question-items",
        "online-tests",
        f"online-tests/{T_IMM}",
        f"online-tests/{T_IMM}/attempts",
        f"attempts/{ATT_IMM_ROHAN}/responses",
        f"online-tests/{T_IMM}/item-statistics",
    ):
        assert client.get(API + path).status_code == 403


def test_module_switch_blocks_all_routes(client: TestClient, kc: FakeKeycloak, test_db: DbUrls) -> None:
    sign_in(client, kc)
    engine = create_engine(test_db.owner_url)
    switch = text("UPDATE entitlements SET enabled = :on WHERE tenant_id = 'ten-ls' AND module_id = 'M33'")
    with engine.begin() as conn:
        conn.execute(switch, {"on": False})
    try:
        for path in (
            "question-banks",
            "question-items",
            "online-tests",
            "online-tests/any",
            "online-tests/any/attempts",
            "attempts/any/responses",
            "online-tests/any/item-statistics",
        ):
            res = client.get(API + path)
            assert res.status_code == 403 and res.json()["error"]["code"] == "module_disabled"
    finally:
        with engine.begin() as conn:
            conn.execute(switch, {"on": True})
        engine.dispose()


@pytest.mark.usefixtures("m33_data")
def test_db_checks_enforce_contract_rules(m33_data: Engine) -> None:
    # Essay with negative penalty is rejected by DB check.
    with pytest.raises(IntegrityError), m33_data.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO question_items (id, tenant_id, bank_id, kind, stem, language, options, accepted_answers, "
                "numeric_answer, max_points, negative_points, difficulty, outcome_ids, qti_identifier, explanation, "
                "source, status, version, created_by_profile_id) VALUES ('m33-bad-q', 'ten-ls', :b, 'essay', 'Stem', "
                "'en-IN', '[]'::jsonb, '[]'::jsonb, NULL, 5.0, 0.50, NULL, '{}', NULL, NULL, 'manual', 'draft', 1, "
                "'rp-ls-arjun-staff')"
            ),
            {"b": B_INST},
        )
    # Attempt score below -max_points is rejected by DB check.
    with pytest.raises(IntegrityError), m33_data.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO test_attempts (id, tenant_id, test_id, learner_id, attempt_number, status, started_at, "
                "submitted_at, score_points, max_points, client_id, device_id) VALUES ('m33-bad-att', 'ten-ls', :t, "
                "'m33-l-rohan', 2, 'marked', now(), now(), -7.00, 6.5, '88888888-8888-4888-8888-888888888833', NULL)"
            ),
            {"t": T_IMM},
        )


def test_models_forced_rls_and_grants(test_db: DbUrls) -> None:
    engine = create_engine(test_db.owner_url)
    models = (QuestionBank, QuestionItem, OnlineTest, AttemptModel, ResponseModel, ItemStatistic)
    with engine.connect() as conn:
        inspector = inspect(conn)
        for model in models:
            name = str(model.__tablename__)
            table = Base.metadata.tables[name]
            cols = {
                c["name"]: (c["type"].compile(dialect=conn.dialect), c["nullable"]) for c in inspector.get_columns(name)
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
            assert (
                conn.scalar(text("SELECT policyname FROM pg_policies WHERE tablename = :n"), {"n": name})
                == "tenant_isolation"
            )
            privs = conn.execute(
                text(
                    "SELECT has_table_privilege('nexus_app', :n, 'SELECT'), "
                    "has_table_privilege('nexus_app', :n, 'INSERT'), "
                    "has_table_privilege('nexus_app', :n, 'UPDATE'), "
                    "has_table_privilege('nexus_app', :n, 'DELETE')"
                ),
                {"n": name},
            ).one()
            writes = name in ("test_attempts", "test_responses")  # learner attempt writes (NEX-303)
            assert tuple(privs) == (True, writes, writes, False)
    engine.dispose()


def test_learner_attempt_masks_orm_rows() -> None:
    now = datetime.now(UTC)
    manual = OnlineTest(
        id=T_MAN,
        tenant_id="ten-ls",
        course_space_id=SP_CLASS,
        assessment_id=None,
        title="Manual",
        mode="graded",
        sections=[{"id": "s1", "title": "S1", "itemIds": [Q_SC], "pool": None}],
        time_limit_minutes=30,
        opens_at=now - timedelta(hours=2),
        closes_at=now - timedelta(hours=1),
        attempts_allowed=3,
        shuffle_options=False,
        show_results="manual",
        pass_mark_bps=None,
        proctored=False,
        status="closed",
        created_at=now - timedelta(days=1),
        updated_at=now - timedelta(days=1),
    )

    def row(status: str, score: Any) -> AttemptModel:
        return AttemptModel(
            id="att-1",
            tenant_id="ten-ls",
            test_id=T_MAN,
            learner_id="m33-l-rohan",
            attempt_number=1,
            status=status,
            started_at=now - timedelta(minutes=20),
            submitted_at=now - timedelta(minutes=5),
            score_points=score,
            max_points=10.0,
            client_id=U1,
            device_id=None,
        )

    marked = learner_attempt(row("marked", 7.5), manual)
    assert (marked.status, marked.score_points) == ("submitted", None)
    auto_sub = learner_attempt(row("auto_submitted", -1.25), manual)
    assert (auto_sub.status, auto_sub.score_points) == ("auto_submitted", None)
    released = learner_attempt(row("released", 8.25), manual)
    assert (released.status, released.score_points) == ("released", 8.25)
