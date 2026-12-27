"""M32 API: reads, paging, visibility per role, mark-only routes, anonymous peer-review redaction, submission writes,
check order, conflicts, replay, module switch, tenant isolation, audit and schema (NEX-283)."""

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
from nexus.modules.m32.models import (
    AiMarkingSuggestion,
    Assignment,
    AssignmentSubmission,
    OriginalitySignal,
    PeerReview,
    SubmissionFeedback,
)
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.fake_keycloak import FakeKeycloak

API = "/api/v1/"
YEAR = "cal-ls-2026"
TEACHER = {"email": "arjun.mehta@littlesteps.example.edu", "sub": "kc-arjun"}
MARKER = {"email": "marker.m32@littlesteps.example.edu", "sub": "kc-marker-m32"}
ROHAN = {"email": "rohan.m32@littlesteps.example.edu", "sub": "kc-rohan-m32"}
ANAYA = {"email": "anaya.m32@littlesteps.example.edu", "sub": "kc-anaya-m32"}
PEER = {"email": "peer.m32@littlesteps.example.edu", "sub": "kc-peer-m32"}
OUTSIDER = {"email": "outsider.m32@littlesteps.example.edu", "sub": "kc-outsider-m32"}
GUARDIAN = {"email": "sunita.rao@family.test", "sub": "kc-sunita"}

SP_CLASS, SP_DRAFT, SP_OTHER, SP_RV = "m32-sp-class", "m32-sp-draft", "m32-sp-other", "m32-sp-rv"
A_PUB, A_CLOSED, A_DRAFT, A_ARCH = "m32-asg-pub", "m32-asg-closed", "m32-asg-draft", "m32-asg-arch"
A_FUTURE, A_EXPIRED, A_LATE = "m32-asg-future", "m32-asg-expired", "m32-asg-late"
A_LINK, A_TEXT, A_OTHER = "m32-asg-link", "m32-asg-text", "m32-asg-other"
A_IN_DRAFT_SP, A_RV = "m32-asg-indraft", "m32-asg-rv"

U1 = "11111111-1111-4111-8111-111111111111"
U2 = "22222222-2222-4222-8222-222222222222"
U3 = "33333333-3333-4333-8333-333333333333"
U4 = "44444444-4444-4444-8444-444444444444"
U5 = "55555555-5555-4555-8555-555555555555"
U6 = "66666666-6666-4666-8666-666666666666"
U7 = "77777777-7777-4777-8777-777777777777"
U8 = "88888888-8888-4888-8888-888888888888"
U9 = "99999999-9999-4999-8999-999999999999"
ROHAN_TEXT = "SECRET_SUB_ROHAN Rohan group answer"
PEER_TEXT = "SECRET_SUB_PEER Peer answer"
FB_REL_TEXT = "SECRET_FB_REL Well argued"
FB_DRAFT_TEXT = "SECRET_FB_DRAFT Internal note"
PR_ANON_TEXT = "SECRET_PR_ANON Strong thesis"
SEALED_COLS = (
    ("assignment_submissions", "text"),
    ("submission_feedback", "comment"),
    ("peer_reviews", "comment"),
)

ASSIGNMENT_KEYS = {
    "id",
    "tenantId",
    "courseSpaceId",
    "title",
    "instructions",
    "outcomeIds",
    "assessmentId",
    "rubricId",
    "maxMarks",
    "submissionKinds",
    "openAt",
    "dueAt",
    "lateUntil",
    "groupWork",
    "peerReview",
    "originalityCheck",
    "status",
    "createdByStaffProfileId",
    "createdAt",
    "updatedAt",
}
SUBMISSION_KEYS = {
    "id",
    "tenantId",
    "assignmentId",
    "learnerId",
    "groupLearnerIds",
    "attempt",
    "status",
    "text",
    "files",
    "linkUrl",
    "submittedAt",
    "clientId",
    "deviceId",
    "createdAt",
    "updatedAt",
}
FEEDBACK_KEYS = {
    "id",
    "tenantId",
    "submissionId",
    "marks",
    "rubricScores",
    "comment",
    "markedByStaffProfileId",
    "markedAt",
    "releasedAt",
}
SUGGESTION_KEYS = {
    "id",
    "tenantId",
    "submissionId",
    "aiGenerated",
    "tier",
    "suggestedMarks",
    "suggestedRubricScores",
    "reasons",
    "createdAt",
    "decision",
    "decidedByStaffProfileId",
    "decidedAt",
}
PEER_REVIEW_KEYS = {
    "id",
    "tenantId",
    "assignmentId",
    "submissionId",
    "reviewerLearnerId",
    "anonymous",
    "status",
    "rubricScores",
    "comment",
    "submittedAt",
}
ORIGINALITY_KEYS = {
    "id",
    "tenantId",
    "submissionId",
    "provider",
    "status",
    "similarityBps",
    "externalId",
    "checkedAt",
}


def csrf(client: TestClient, key: str | None = None) -> dict[str, str]:
    headers = {CSRF_HEADER: client.cookies.get(CSRF_COOKIE) or ""}
    return headers if key is None else {**headers, "Idempotency-Key": key}


def ids(res: Any) -> list[str]:
    assert res.status_code == 200, res.text
    return [row["id"] for row in res.json()["items"]]


def _seed_people_and_spaces(conn: Any) -> None:
    conn.execute(
        text(
            "INSERT INTO programs (id, tenant_id, institution_id, code, name, kind, active) "
            "VALUES ('m32-prog', 'ten-ls', 'ins-ls', 'M32P', 'Program', 'course', true)"
        )
    )
    conn.execute(
        text(
            "INSERT INTO subjects (id, tenant_id, institution_id, code, name, kind, credits, active) "
            "VALUES ('m32-sub', 'ten-ls', 'ins-ls', 'M32S', 'English', 'core', NULL, true)"
        )
    )
    for cg in ("m32-cg", "m32-cg-2"):
        conn.execute(
            text(
                "INSERT INTO class_groups (id, tenant_id, institution_id, academic_year_id, program_id, kind, "
                "code, name) VALUES (:g, 'ten-ls', 'ins-ls', :y, 'm32-prog', 'batch', :g, 'Group')"
            ),
            {"g": cg, "y": YEAR},
        )
    conn.execute(
        text(
            "INSERT INTO subject_offerings (id, tenant_id, academic_year_id, class_group_id, subject_id, "
            "staff_profile_ids) VALUES ('m32-off', 'ten-ls', :y, 'm32-cg', 'm32-sub', '{rp-ls-arjun-staff}')"
        ),
        {"y": YEAR},
    )
    # Extra people/profiles: non-managing teacher (marker), classmate (peer), unenrolled learner (outsider).
    for pid, rpid, name, kind in (
        ("per-m32-marker", "rp-m32-marker-staff", "Marker Teacher", "staff"),
        ("per-m32-peer", "rp-m32-peer-learner", "Peer Learner", "learner"),
        ("per-m32-outsider", "rp-m32-outsider-learner", "Outsider Learner", "learner"),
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
    conn.execute(
        text(
            "INSERT INTO roles (id, tenant_id, name, system, allowed_scope_kinds) "
            "VALUES ('role-m32-marker', 'ten-ls', 'M32 Marker', false, ARRAY['own']::varchar[])"
        )
    )
    for perm in ("m32.assignment.read", "m32.submission.mark"):
        conn.execute(
            text(
                "INSERT INTO role_permissions (role_id, permission_code, tenant_id) "
                "VALUES ('role-m32-marker', :perm, 'ten-ls')"
            ),
            {"perm": perm},
        )
    learners: tuple[tuple[str, str, str, str, str | None], ...] = (
        ("m32-l-rohan", "rp-ls-rohan-learner", "ten-ls", "ins-ls", "m32-cg"),
        ("m32-l-anaya", "rp-ls-anaya-learner", "ten-ls", "ins-ls", "m32-cg"),
        ("m32-l-peer", "rp-m32-peer-learner", "ten-ls", "ins-ls", "m32-cg"),
        ("m32-l-outsider", "rp-m32-outsider-learner", "ten-ls", "ins-ls", "m32-cg-2"),
        ("m32-l-rv", "rp-rv-oliver-learner", "ten-rv", "ins-rv", None),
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
                    "roll_number, status, effective_from) VALUES (:id, 'ten-ls', :l, :y, 'm32-prog', :g, '1', "
                    "'active', '2026-01-01')"
                ),
                {"id": f"{lid}-en", "l": lid, "y": YEAR, "g": group},
            )
    for uid, pid, email, role_id in (
        ("usr-m32-marker", "per-m32-marker", MARKER["email"], "role-m32-marker"),
        ("usr-m32-rohan", "per-ls-rohan", ROHAN["email"], "role-ls-learner"),
        ("usr-m32-anaya", "per-ls-anaya", ANAYA["email"], "role-ls-learner"),
        ("usr-m32-peer", "per-m32-peer", PEER["email"], "role-ls-learner"),
        ("usr-m32-outsider", "per-m32-outsider", OUTSIDER["email"], "role-ls-learner"),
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
        "(:id, :t, :i, :kind, :off, 'M32C', 'Space', NULL, :y, :staff, :groups, :st, NULL, NULL, false)"
    )
    for row in (
        {
            "id": SP_CLASS,
            "t": "ten-ls",
            "i": "ins-ls",
            "kind": "class",
            "off": "m32-off",
            "y": YEAR,
            "staff": ["rp-ls-arjun-staff", "rp-m32-marker-staff"],
            "groups": ["m32-cg"],
            "st": "published",
        },
        {
            "id": SP_DRAFT,
            "t": "ten-ls",
            "i": "ins-ls",
            "kind": "course",
            "off": None,
            "y": None,
            "staff": ["rp-ls-arjun-staff", "rp-m32-marker-staff"],
            "groups": ["m32-cg"],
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


def _seal(vault: Vault, tenant_id: str, field: str, value: str) -> str:
    return asyncio.run(FieldCipher(vault).encrypt(key_name(tenant_id, "tenant_data"), field, value))


def _seed_assignments(conn: Any, vault: Vault) -> None:
    now = datetime.now(UTC)
    past, soon, later, very_late = (
        now - timedelta(days=5),
        now + timedelta(days=2),
        now + timedelta(days=5),
        now + timedelta(days=8),
    )
    pr_due = very_late.strftime("%Y-%m-%dT%H:%M:%SZ")
    pr_json = json.dumps({"reviewsPerSubmission": 2, "anonymous": True, "dueAt": pr_due})
    asg_sql = text(
        "INSERT INTO assignments (id, tenant_id, course_space_id, title, instructions, outcome_ids, assessment_id, "
        "rubric_id, max_marks, submission_kinds, open_at, due_at, late_until, group_work, peer_review, "
        "originality_check, status, created_by_staff_profile_id) VALUES (:id, :t, :sp, :ti, 'Write clearly', '{}', "
        "NULL, NULL, :mm, :sk, :op, :du, :lu, :gw, CAST(:pr AS jsonb), true, :st, :by)"
    )
    rows: list[dict[str, Any]] = [
        {
            "id": A_PUB,
            "t": "ten-ls",
            "sp": SP_CLASS,
            "ti": "Essay",
            "mm": 20.5,
            "sk": ["text", "link"],
            "op": past,
            "du": soon,
            "lu": later,
            "gw": True,
            "pr": pr_json,
            "st": "published",
            "by": "rp-ls-arjun-staff",
        },
        {
            "id": A_CLOSED,
            "t": "ten-ls",
            "sp": SP_CLASS,
            "ti": "Closed",
            "mm": 10.0,
            "sk": ["text"],
            "op": past,
            "du": soon,
            "lu": later,
            "gw": False,
            "pr": None,
            "st": "closed",
            "by": "rp-ls-arjun-staff",
        },
        {
            "id": A_DRAFT,
            "t": "ten-ls",
            "sp": SP_CLASS,
            "ti": "Draft",
            "mm": None,
            "sk": ["text"],
            "op": past,
            "du": soon,
            "lu": None,
            "gw": False,
            "pr": None,
            "st": "draft",
            "by": "rp-ls-arjun-staff",
        },
        {
            "id": A_ARCH,
            "t": "ten-ls",
            "sp": SP_CLASS,
            "ti": "Archived",
            "mm": 15.0,
            "sk": ["text"],
            "op": past,
            "du": soon,
            "lu": None,
            "gw": False,
            "pr": None,
            "st": "archived",
            "by": "rp-ls-arjun-staff",
        },
        {
            "id": A_FUTURE,
            "t": "ten-ls",
            "sp": SP_CLASS,
            "ti": "Future",
            "mm": 10.0,
            "sk": ["text"],
            "op": soon,
            "du": later,
            "lu": None,
            "gw": False,
            "pr": None,
            "st": "published",
            "by": "rp-ls-arjun-staff",
        },
        {
            "id": A_EXPIRED,
            "t": "ten-ls",
            "sp": SP_CLASS,
            "ti": "Expired",
            "mm": 10.0,
            "sk": ["text"],
            "op": past - timedelta(days=3),
            "du": past,
            "lu": now - timedelta(hours=1),
            "gw": False,
            "pr": None,
            "st": "published",
            "by": "rp-ls-arjun-staff",
        },
        {
            "id": A_LATE,
            "t": "ten-ls",
            "sp": SP_CLASS,
            "ti": "Late window",
            "mm": 10.0,
            "sk": ["text", "link"],
            "op": past - timedelta(days=2),
            "du": now - timedelta(hours=2),
            "lu": later,
            "gw": False,
            "pr": None,
            "st": "published",
            "by": "rp-ls-arjun-staff",
        },
        {
            "id": A_LINK,
            "t": "ten-ls",
            "sp": SP_CLASS,
            "ti": "Link only",
            "mm": 10.0,
            "sk": ["link"],
            "op": past,
            "du": soon,
            "lu": None,
            "gw": False,
            "pr": None,
            "st": "published",
            "by": "rp-ls-arjun-staff",
        },
        {
            "id": A_TEXT,
            "t": "ten-ls",
            "sp": SP_CLASS,
            "ti": "Text only",
            "mm": 10.0,
            "sk": ["text"],
            "op": past,
            "du": soon,
            "lu": None,
            "gw": False,
            "pr": None,
            "st": "published",
            "by": "rp-ls-arjun-staff",
        },
        {
            "id": A_OTHER,
            "t": "ten-ls",
            "sp": SP_OTHER,
            "ti": "Other",
            "mm": 10.0,
            "sk": ["text"],
            "op": past,
            "du": soon,
            "lu": None,
            "gw": False,
            "pr": None,
            "st": "published",
            "by": "rp-ls-priya-staff",
        },
        {
            "id": A_IN_DRAFT_SP,
            "t": "ten-ls",
            "sp": SP_DRAFT,
            "ti": "In Draft Space",
            "mm": 10.0,
            "sk": ["text"],
            "op": past,
            "du": soon,
            "lu": None,
            "gw": False,
            "pr": None,
            "st": "published",
            "by": "rp-ls-arjun-staff",
        },
        {
            "id": A_RV,
            "t": "ten-rv",
            "sp": SP_RV,
            "ti": "Foreign",
            "mm": 10.0,
            "sk": ["text"],
            "op": past,
            "du": soon,
            "lu": None,
            "gw": False,
            "pr": None,
            "st": "published",
            "by": "rp-rv-helen-staff",
        },
    ]
    for row in rows:
        conn.execute(asg_sql, row)

    sub_sql = text(
        "INSERT INTO assignment_submissions (id, tenant_id, assignment_id, learner_id, group_learner_ids, attempt, "
        "status, text, files, link_url, submitted_at, client_id, device_id, created_at, updated_at) VALUES "
        "(:id, :t, :a, :l, :gl, :att, :st, :tx, CAST(:fl AS jsonb), :lu, :sat, :cid, NULL, :cat, :cat)"
    )
    sample_files = json.dumps([{"fileName": "essay.pdf", "contentType": "application/pdf", "sizeBytes": 4096}])
    for srow in (
        {
            "id": "m32-sub-rohan",
            "t": "ten-ls",
            "a": A_PUB,
            "l": "m32-l-rohan",
            "gl": ["m32-l-anaya"],
            "att": 1,
            "st": "returned",
            "tx": _seal(vault, "ten-ls", "assignment_submissions.text", ROHAN_TEXT),
            "fl": sample_files,
            "lu": "https://example.edu/rohan",
            "sat": past + timedelta(hours=1),
            "cid": U1,
            "cat": past,
        },
        {
            "id": "m32-sub-peer",
            "t": "ten-ls",
            "a": A_PUB,
            "l": "m32-l-peer",
            "gl": [],
            "att": 1,
            "st": "submitted",
            "tx": _seal(vault, "ten-ls", "assignment_submissions.text", PEER_TEXT),
            "fl": "[]",
            "lu": None,
            "sat": past + timedelta(hours=2),
            "cid": U2,
            "cat": past,
        },
        {
            "id": "m32-sub-other",
            "t": "ten-ls",
            "a": A_OTHER,
            "l": "m32-l-peer",
            "gl": [],
            "att": 1,
            "st": "submitted",
            "tx": _seal(vault, "ten-ls", "assignment_submissions.text", "Other space answer"),
            "fl": "[]",
            "lu": None,
            "sat": past + timedelta(hours=2),
            "cid": U2,
            "cat": past,
        },
        {
            "id": "m32-sub-rv",
            "t": "ten-rv",
            "a": A_RV,
            "l": "m32-l-rv",
            "gl": [],
            "att": 1,
            "st": "submitted",
            "tx": _seal(vault, "ten-rv", "assignment_submissions.text", "Foreign answer"),
            "fl": "[]",
            "lu": None,
            "sat": past + timedelta(hours=2),
            "cid": U3,
            "cat": past,
        },
    ):
        conn.execute(sub_sql, srow)

    fb_sql = text(
        "INSERT INTO submission_feedback (id, tenant_id, submission_id, marks, rubric_scores, comment, "
        "marked_by_staff_profile_id, marked_at, released_at) VALUES (:id, :t, :s, :m, CAST(:rs AS jsonb), :c, "
        ":by, :mat, :rat)"
    )
    for frow in (
        {
            "id": "m32-fb-rel",
            "t": "ten-ls",
            "s": "m32-sub-rohan",
            "m": 18.5,
            "rs": json.dumps({"clarity": 4}),
            "c": _seal(vault, "ten-ls", "submission_feedback.comment", FB_REL_TEXT),
            "by": "rp-ls-arjun-staff",
            "mat": past + timedelta(hours=3),
            "rat": past + timedelta(hours=4),
        },
        {
            "id": "m32-fb-draft",
            "t": "ten-ls",
            "s": "m32-sub-rohan",
            "m": 19.0,
            "rs": None,
            "c": _seal(vault, "ten-ls", "submission_feedback.comment", FB_DRAFT_TEXT),
            "by": "rp-ls-arjun-staff",
            "mat": past + timedelta(hours=5),
            "rat": None,
        },
        {
            "id": "m32-fb-rv",
            "t": "ten-rv",
            "s": "m32-sub-rv",
            "m": 9.0,
            "rs": None,
            "c": _seal(vault, "ten-rv", "submission_feedback.comment", "Foreign"),
            "by": "rp-rv-helen-staff",
            "mat": past + timedelta(hours=3),
            "rat": past + timedelta(hours=4),
        },
    ):
        conn.execute(fb_sql, frow)

    pr_sql = text(
        "INSERT INTO peer_reviews (id, tenant_id, assignment_id, submission_id, reviewer_learner_id, anonymous, "
        "status, rubric_scores, comment, submitted_at) VALUES (:id, :t, :a, :s, :rev, :anon, :st, CAST(:rs AS jsonb), "
        ":c, :sat)"
    )
    for prow in (
        {
            "id": "m32-pr-anon",
            "t": "ten-ls",
            "a": A_PUB,
            "s": "m32-sub-rohan",
            "rev": "m32-l-peer",
            "anon": True,
            "st": "submitted",
            "rs": json.dumps({"clarity": 5}),
            "c": _seal(vault, "ten-ls", "peer_reviews.comment", PR_ANON_TEXT),
            "sat": past + timedelta(hours=6),
        },
        {
            "id": "m32-pr-named",
            "t": "ten-ls",
            "a": A_PUB,
            "s": "m32-sub-rohan",
            "rev": "m32-l-peer",
            "anon": False,
            "st": "assigned",
            "rs": None,
            "c": None,
            "sat": None,
        },
    ):
        conn.execute(pr_sql, prow)

    conn.execute(
        text(
            "INSERT INTO originality_signals (id, tenant_id, submission_id, provider, status, similarity_bps, "
            "external_id, checked_at) VALUES ('m32-orig-1', 'ten-ls', 'm32-sub-rohan', 'turnitin', 'ready', 1250, "
            "'ext-1', :at), ('m32-orig-2', 'ten-ls', 'm32-sub-rohan', 'local_check', 'pending', NULL, NULL, NULL), "
            "('m32-orig-rv', 'ten-rv', 'm32-sub-rv', 'turnitin', 'ready', 500, 'ext-rv', :at)"
        ),
        {"at": past + timedelta(hours=2)},
    )
    conn.execute(
        text(
            "INSERT INTO ai_marking_suggestions (id, tenant_id, submission_id, ai_generated, tier, suggested_marks, "
            "suggested_rubric_scores, reasons, created_at, decision, decided_by_staff_profile_id, decided_at) VALUES "
            "('m32-ai-1', 'ten-ls', 'm32-sub-rohan', true, 'reasoning', 18.5, '{\"clarity\": 4}'::jsonb, "
            "ARRAY['Clear evidence'], :at, 'pending', NULL, NULL), "
            "('m32-ai-2', 'ten-ls', 'm32-sub-rohan', true, 'balanced', 19.0, NULL, ARRAY['Edited by teacher'], :at, "
            "'edited', 'rp-ls-arjun-staff', :at2), "
            "('m32-ai-rv', 'ten-rv', 'm32-sub-rv', true, 'fast', 9.0, NULL, ARRAY['Foreign'], :at, 'pending', "
            "NULL, NULL)"
        ),
        {"at": past + timedelta(hours=2), "at2": past + timedelta(hours=3)},
    )


@pytest.fixture
def m32_data(test_db: DbUrls, client: TestClient) -> Iterator[Engine]:
    vault: Vault = cast(FastAPI, client.app).state.vault
    engine = create_engine(test_db.owner_url)
    with engine.begin() as conn:
        _seed_people_and_spaces(conn)
        _seed_assignments(conn, vault)
    try:
        yield engine
    finally:
        with engine.begin() as conn:
            conn.execute(text("DELETE FROM idempotency_keys WHERE key LIKE 'm32-%'"))
            for table, col, pat in (
                ("originality_signals", "id", "m32-%"),
                ("peer_reviews", "id", "m32-%"),
                ("ai_marking_suggestions", "id", "m32-%"),
                ("submission_feedback", "id", "m32-%"),
                ("assignment_submissions", "assignment_id", "m32-%"),
                ("assignments", "id", "m32-%"),
                ("course_spaces", "id", "m32-%"),
                ("enrolments", "id", "m32-%"),
                ("learners", "id", "m32-%"),
                ("subject_offerings", "id", "m32-%"),
                ("class_groups", "id", "m32-%"),
                ("subjects", "id", "m32-%"),
                ("programs", "id", "m32-%"),
                ("sessions", "user_id", "usr-m32-%"),
                ("role_assignments", "user_id", "usr-m32-%"),
                ("role_permissions", "role_id", "role-m32-%"),
                ("roles", "id", "role-m32-%"),
                ("users", "id", "usr-m32-%"),
                ("role_profiles", "id", "rp-m32-%"),
                ("people", "id", "per-m32-%"),
            ):
                conn.execute(text(f"DELETE FROM {table} WHERE {col} LIKE :p"), {"p": pat})  # noqa: S608
        engine.dispose()


@pytest.mark.usefixtures("m32_data")
def test_order_filters_and_courses_of_the_list(client: TestClient, kc: FakeKeycloak) -> None:
    sign_in(client, kc)
    rows = client.get(API + "assignments", params={"pageSize": 100}).json()["items"]
    now = datetime.now(UTC)
    ahead = [row["status"] == "published" and datetime.fromisoformat(row["dueAt"]) >= now for row in rows]
    assert ahead == sorted(ahead, reverse=True) and any(ahead) and not all(ahead)  # open work first
    due = [datetime.fromisoformat(row["dueAt"]) for row in rows]
    split = ahead.count(True)
    assert due[:split] == sorted(due[:split]) and due[split:] == sorted(due[split:], reverse=True)
    assert ids(client.get(API + "assignments", params={"status": "draft"})) == [A_DRAFT]
    assert client.get(API + "assignments", params={"status": "nope"}).status_code == 422
    assert ids(client.get(API + "assignments", params={"mine": "true"})) == [A_OTHER]

    sign_in(client, kc, **MARKER)
    seen = client.get(API + "assignment-courses").json()["items"]
    assert [(row["id"], row["taught"]) for row in seen] == [(SP_CLASS, True)]
    sign_in(client, kc, **ROHAN)
    seen = client.get(API + "assignment-courses").json()["items"]
    assert [(row["id"], row["taught"]) for row in seen] == [(SP_CLASS, False)]
    assert ids(client.get(API + "assignments", params={"mine": "true"})) == []


def test_managing_homework_counts_only_at_the_place_of_the_right(
    client: TestClient, kc: FakeKeycloak, m32_data: Engine
) -> None:
    """A teacher with a right for one class works with the courses of that class, not of the whole school (NEX-918)."""
    with m32_data.begin() as conn:
        conn.execute(text("UPDATE course_spaces SET class_group_ids = '{m32-cg-2}' WHERE id = :s"), {"s": SP_OTHER})
        # Nobody's own course: what the reader sees comes from the place of the right alone.
        conn.execute(
            text("UPDATE course_spaces SET staff_profile_ids = '{rp-ls-priya-staff}' WHERE id IN (:a, :b)"),
            {"a": SP_CLASS, "b": SP_DRAFT},
        )
        conn.execute(
            text(
                "INSERT INTO role_permissions (role_id, permission_code, tenant_id) SELECT 'role-m32-marker', p, "
                "'ten-ls' FROM unnest(ARRAY['m32.assignment.manage', 'm30.course.read', 'm30.course.manage']) AS p"
            )
        )

    def reads_for(group: str) -> list[str]:
        with m32_data.begin() as conn:
            conn.execute(
                text(
                    "UPDATE role_assignments SET scope_kind = 'class', scope_target_id = :g "
                    " WHERE id = 'ra-usr-m32-marker'"
                ),
                {"g": group},
            )
        sign_in(client, kc, **MARKER)
        return ids(client.get(API + "assignments"))

    near = reads_for("m32-cg")
    assert A_PUB in near and A_DRAFT in near and A_IN_DRAFT_SP in near and A_OTHER not in near
    assert client.get(API + "submissions/m32-sub-rohan/feedback").status_code == 200
    for path in (
        f"assignments/{A_OTHER}",
        f"assignments/{A_OTHER}/submissions",
        "submissions/m32-sub-other/feedback",
        "submissions/m32-sub-other/ai-suggestions",
        f"course-spaces/{SP_OTHER}",
        f"course-spaces/{SP_OTHER}/progress",
    ):
        assert client.get(API + path).status_code == 404, path
    spaces = ids(client.get(API + "course-spaces"))
    assert SP_CLASS in spaces and SP_OTHER not in spaces

    assert reads_for("m32-cg-2") == [A_OTHER]
    assert client.get(API + "submissions/m32-sub-rohan/feedback").status_code == 404


@pytest.mark.usefixtures("m32_data")
def test_reads_paging_visibility_and_redaction(client: TestClient, kc: FakeKeycloak) -> None:
    # 1. Manager (Priya): sees every ten-ls assignment (incl. draft/archived/other spaces), never ten-rv.
    sign_in(client, kc)
    all_asg = client.get(API + "assignments")
    asg_ids = ids(all_asg)
    assert len(asg_ids) == 11 and A_RV not in asg_ids
    assert set(all_asg.json()["items"][0].keys()) == ASSIGNMENT_KEYS
    paged = client.get(API + "assignments", params={"courseSpaceId": SP_CLASS, "page": 2, "pageSize": 3}).json()
    assert (paged["total"], paged["page"], paged["pageSize"], len(paged["items"])) == (9, 2, 3, 3)
    assert client.get(API + "assignments", params={"courseSpaceId": SP_RV}).status_code == 404
    assert client.get(API + f"assignments/{A_RV}").status_code == 404
    pub_asg = client.get(API + f"assignments/{A_PUB}").json()
    assert pub_asg["maxMarks"] == 20.5 and isinstance(pub_asg["maxMarks"], float)
    assert pub_asg["openAt"].endswith("Z") and pub_asg["peerReview"]["dueAt"].endswith("Z")

    # Manager sees all submissions, empty on author=self, unreleased + released feedback, and mark-only routes.
    subs = client.get(API + f"assignments/{A_PUB}/submissions")
    assert ids(subs) == ["m32-sub-peer", "m32-sub-rohan"] and set(subs.json()["items"][0].keys()) == SUBMISSION_KEYS
    assert ids(client.get(API + f"assignments/{A_PUB}/submissions", params={"author": "self"})) == []
    fb = client.get(API + "submissions/m32-sub-rohan/feedback")
    assert ids(fb) == ["m32-fb-draft", "m32-fb-rel"] and set(fb.json()["items"][0].keys()) == FEEDBACK_KEYS
    assert fb.json()["items"][1]["marks"] == 18.5
    prs = client.get(API + "submissions/m32-sub-rohan/peer-reviews")
    assert set(prs.json()["items"][0].keys()) == PEER_REVIEW_KEYS
    assert [r["reviewerLearnerId"] for r in prs.json()["items"]] == ["m32-l-peer", "m32-l-peer"]
    orig = client.get(API + "submissions/m32-sub-rohan/originality")
    assert ids(orig) == ["m32-orig-1", "m32-orig-2"] and set(orig.json()["items"][0].keys()) == ORIGINALITY_KEYS
    ai = client.get(API + "submissions/m32-sub-rohan/ai-suggestions")
    assert ids(ai) == ["m32-ai-1", "m32-ai-2"] and set(ai.json()["items"][0].keys()) == SUGGESTION_KEYS
    assert ai.json()["items"][0]["aiGenerated"] is True and ai.json()["items"][0]["suggestedMarks"] == 18.5
    for foreign_path in (
        f"assignments/{A_RV}/submissions",
        "submissions/m32-sub-rv/feedback",
        "submissions/m32-sub-rv/peer-reviews",
        "submissions/m32-sub-rv/originality",
        "submissions/m32-sub-rv/ai-suggestions",
    ):
        assert client.get(API + foreign_path).status_code == 404

    # 2. Teacher without m32.assignment.manage (MARKER): published + closed in SP_CLASS only; 404 on SP_OTHER.
    visible_class = sorted([A_PUB, A_CLOSED, A_FUTURE, A_EXPIRED, A_LATE, A_LINK, A_TEXT])
    sign_in(client, kc, **MARKER)
    assert sorted(ids(client.get(API + "assignments"))) == visible_class
    for hidden_space in (SP_DRAFT, SP_OTHER, SP_RV, "missing"):
        assert client.get(API + "assignments", params={"courseSpaceId": hidden_space}).status_code == 404
    for hidden_asg in (A_DRAFT, A_ARCH, A_OTHER, A_IN_DRAFT_SP, A_RV):
        assert client.get(API + f"assignments/{hidden_asg}").status_code == 404
    assert ids(client.get(API + f"assignments/{A_PUB}/submissions")) == ["m32-sub-peer", "m32-sub-rohan"]
    assert ids(client.get(API + "submissions/m32-sub-rohan/feedback")) == ["m32-fb-draft", "m32-fb-rel"]
    teacher_prs = client.get(API + "submissions/m32-sub-rohan/peer-reviews").json()["items"]
    assert [r["reviewerLearnerId"] for r in teacher_prs] == ["m32-l-peer", "m32-l-peer"]
    assert ids(client.get(API + "submissions/m32-sub-rohan/originality")) == ["m32-orig-1", "m32-orig-2"]
    assert ids(client.get(API + "submissions/m32-sub-rohan/ai-suggestions")) == ["m32-ai-1", "m32-ai-2"]
    for other_path in (
        "submissions/m32-sub-other/feedback",
        "submissions/m32-sub-other/peer-reviews",
        "submissions/m32-sub-other/originality",
        "submissions/m32-sub-other/ai-suggestions",
    ):
        assert client.get(API + other_path).status_code == 404

    # Seeded teacher role (Arjun) holds m32.assignment.manage + m32.submission.mark for the campus -> sees every
    # assignment of the spaces they teach, drafts too; a space of the whole institution is not theirs.
    sign_in(client, kc, **TEACHER)
    taught = ids(client.get(API + "assignments"))
    assert len(taught) == 10 and A_DRAFT in taught and A_OTHER not in taught
    assert ids(client.get(API + "submissions/m32-sub-rohan/originality")) == ["m32-orig-1", "m32-orig-2"]

    # 3. Enrolled learner (Rohan, author): own submission, released feedback, redacted anon review, 403 mark.
    sign_in(client, kc, **ROHAN)
    assert sorted(ids(client.get(API + "assignments"))) == visible_class
    rohan_subs = client.get(API + f"assignments/{A_PUB}/submissions").json()["items"]
    assert [(r["id"], r["text"]) for r in rohan_subs] == [("m32-sub-rohan", ROHAN_TEXT)]
    assert ids(client.get(API + f"assignments/{A_PUB}/submissions", params={"author": "self"})) == ["m32-sub-rohan"]
    rohan_fb = client.get(API + "submissions/m32-sub-rohan/feedback").json()["items"]
    assert [(r["id"], r["comment"]) for r in rohan_fb] == [("m32-fb-rel", FB_REL_TEXT)]
    rohan_prs = client.get(API + "submissions/m32-sub-rohan/peer-reviews").json()["items"]
    assert [(r["id"], r["reviewerLearnerId"], r["comment"]) for r in rohan_prs] == [
        ("m32-pr-anon", None, PR_ANON_TEXT),
        ("m32-pr-named", "m32-l-peer", None),
    ]
    assert client.get(API + "submissions/m32-sub-rohan/originality").status_code == 403
    assert client.get(API + "submissions/m32-sub-rohan/ai-suggestions").status_code == 403
    assert client.get(API + "submissions/m32-sub-peer/feedback").status_code == 404
    assert client.get(API + "submissions/m32-sub-peer/peer-reviews").status_code == 404

    # 4. Group member (Anaya): sees group submission on default list, not author=self; redacted anon peer review.
    sign_in(client, kc, **ANAYA)
    assert ids(client.get(API + f"assignments/{A_PUB}/submissions")) == ["m32-sub-rohan"]
    assert ids(client.get(API + f"assignments/{A_PUB}/submissions", params={"author": "self"})) == []
    assert ids(client.get(API + "submissions/m32-sub-rohan/feedback")) == ["m32-fb-rel"]
    anaya_prs = client.get(API + "submissions/m32-sub-rohan/peer-reviews").json()["items"]
    assert [(r["id"], r["reviewerLearnerId"]) for r in anaya_prs] == [
        ("m32-pr-anon", None),
        ("m32-pr-named", "m32-l-peer"),
    ]
    assert client.get(API + "submissions/m32-sub-rohan/originality").status_code == 403
    assert client.get(API + "submissions/m32-sub-rohan/ai-suggestions").status_code == 403

    # 5. Other learner in class (Peer): sees only own submission, 404 on Rohan's; Outsider sees nothing.
    sign_in(client, kc, **PEER)
    assert ids(client.get(API + f"assignments/{A_PUB}/submissions")) == ["m32-sub-peer"]
    assert client.get(API + "submissions/m32-sub-rohan/feedback").status_code == 404
    assert client.get(API + "submissions/m32-sub-rohan/peer-reviews").status_code == 404

    sign_in(client, kc, **OUTSIDER)
    assert ids(client.get(API + "assignments")) == []
    assert client.get(API + f"assignments/{A_PUB}").status_code == 404

    # 6. Guardian (Sunita): no m32.assignment.read -> 403 everywhere.
    sign_in(client, kc, **GUARDIAN)
    for path in (
        "assignments",
        f"assignments/{A_PUB}",
        f"assignments/{A_PUB}/submissions",
        "submissions/m32-sub-rohan/feedback",
        "submissions/m32-sub-rohan/peer-reviews",
        "submissions/m32-sub-rohan/originality",
        "submissions/m32-sub-rohan/ai-suggestions",
    ):
        assert client.get(API + path).status_code == 403


@pytest.mark.usefixtures("m32_data")
def test_submission_writes_order_conflicts_replay_and_audit(
    client: TestClient, kc: FakeKeycloak, m32_data: Engine, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    essay_text = "Private learner essay prose"
    essay_link = "https://private.example.edu/essay-doc"

    # Staff (Priya & Arjun) and unenrolled learners get 404 BEFORE body parsing.
    for who in ({}, TEACHER, OUTSIDER):
        sign_in(client, kc, **who)
        res = client.post(
            API + f"assignments/{A_PUB}/submissions",
            content="{",
            headers={**csrf(client), "Content-Type": "application/json"},
        )
        assert res.status_code == 404

    # Guardian gets 403 before body parsing.
    sign_in(client, kc, **GUARDIAN)
    assert (
        client.post(
            API + f"assignments/{A_PUB}/submissions",
            content="{",
            headers={**csrf(client), "Content-Type": "application/json"},
        ).status_code
        == 403
    )

    sign_in(client, kc, **ROHAN)
    # Unknown, foreign, or draft-space assignments -> 404 before body parsing.
    for missing in ("missing", A_RV, A_IN_DRAFT_SP):
        assert (
            client.post(
                API + f"assignments/{missing}/submissions",
                content="{",
                headers={**csrf(client), "Content-Type": "application/json"},
            ).status_code
            == 404
        )

    # Body validation -> 400 with field paths only (never answer text or link).
    bad_bodies: list[Any] = [
        {"clientId": "not-a-uuid", "text": essay_text, "linkUrl": None, "submit": False},
        {"clientId": U4, "text": "x" * 20001, "linkUrl": None, "submit": False},
        # 10 001 emoji = 20 002 UTF-16 units: over the frozen limit although only 10 001 code points.
        {"clientId": U4, "text": "\U0001f600" * 10001, "linkUrl": None, "submit": False},
        {"clientId": U4, "text": essay_text + "\x00", "linkUrl": None, "submit": False},
        {"clientId": U4, "text": essay_text, "linkUrl": "http://insecure.example.edu/a", "submit": False},
        {"clientId": U4, "text": essay_text, "linkUrl": essay_link, "submit": "true"},
        {"clientId": U4, "text": essay_text, "linkUrl": essay_link, "submit": False, "extra": 1},
    ]
    for payload in bad_bodies:
        res = client.post(API + f"assignments/{A_PUB}/submissions", json=payload, headers=csrf(client))
        assert res.status_code == 400 and essay_text not in res.text and essay_link not in res.text
    assert (
        client.post(
            API + f"assignments/{A_PUB}/submissions",
            content="{",
            headers={**csrf(client), "Content-Type": "application/json"},
        ).status_code
        == 400
    )

    # Window / status conflicts -> 409 (draft, closed, not yet open, past lateUntil).
    valid = {"clientId": U4, "text": essay_text, "linkUrl": None, "submit": True}
    for blocked in (A_DRAFT, A_CLOSED, A_FUTURE, A_EXPIRED):
        res = client.post(API + f"assignments/{blocked}/submissions", json=valid, headers=csrf(client))
        assert res.status_code == 409

    # Disallowed kinds & empty final answer -> 400 (and text/link never leaked).
    bad_text_kind = client.post(
        API + f"assignments/{A_LINK}/submissions",
        json={"clientId": U4, "text": essay_text, "linkUrl": None, "submit": False},
        headers=csrf(client),
    )
    assert bad_text_kind.status_code == 400 and essay_text not in bad_text_kind.text
    bad_link_kind = client.post(
        API + f"assignments/{A_TEXT}/submissions",
        json={"clientId": U4, "text": None, "linkUrl": essay_link, "submit": False},
        headers=csrf(client),
    )
    assert bad_link_kind.status_code == 400 and essay_link not in bad_link_kind.text
    empty_final = client.post(
        API + f"assignments/{A_PUB}/submissions",
        json={"clientId": U4, "text": "   ", "linkUrl": None, "submit": True},
        headers=csrf(client),
    )
    assert empty_final.status_code == 400

    # New attempt after returned (m32-sub-rohan is attempt 1, returned) -> draft saved (attempt 2).
    draft1 = client.post(
        API + f"assignments/{A_PUB}/submissions",
        json={"clientId": U4, "text": None, "linkUrl": None, "submit": False},
        headers=csrf(client, "m32-key-d1"),
    )
    assert draft1.status_code == 200, draft1.text
    d1 = draft1.json()
    assert d1["id"].startswith("sub_") and set(d1.keys()) == SUBMISSION_KEYS
    assert (d1["attempt"], d1["status"], d1["submittedAt"], d1["clientId"]) == (2, "draft", None, U4)

    # Draft replay by clientId (no Idempotency-Key) returns stored row with no second write or audit.
    draft1_replay = client.post(
        API + f"assignments/{A_PUB}/submissions",
        json={"clientId": U4, "text": None, "linkUrl": None, "submit": False},
        headers=csrf(client),
    )
    assert draft1_replay.status_code == 200 and draft1_replay.json() == d1

    # Update draft in place, then submit in place (before dueAt -> submitted).
    draft2 = client.post(
        API + f"assignments/{A_PUB}/submissions",
        json={"clientId": U5, "text": essay_text, "linkUrl": essay_link, "submit": False},
        headers=csrf(client, "m32-key-d2"),
    )
    assert draft2.status_code == 200 and draft2.json()["id"] == d1["id"] and draft2.json()["attempt"] == 2
    assert draft2.json()["text"] == essay_text
    submitted = client.post(
        API + f"assignments/{A_PUB}/submissions",
        json={"clientId": U6, "text": essay_text, "linkUrl": essay_link, "submit": True},
        headers=csrf(client, "m32-key-sub"),
    )
    assert submitted.status_code == 200, submitted.text
    sub_row = submitted.json()
    assert sub_row["id"] == d1["id"] and sub_row["attempt"] == 2 and sub_row["status"] == "submitted"
    assert sub_row["text"] == essay_text
    assert sub_row["submittedAt"] is not None and sub_row["submittedAt"].endswith("Z")
    with m32_data.connect() as conn:
        stored_text = conn.scalar(text("SELECT text FROM assignment_submissions WHERE id = :id"), {"id": sub_row["id"]})
        cached = conn.scalar(text("SELECT response::text FROM idempotency_keys WHERE key = 'm32-key-sub'"))
    assert isinstance(stored_text, str) and stored_text.startswith("v1:") and essay_text not in stored_text
    assert isinstance(cached, str) and essay_text not in cached

    # Replay inside 24 h (via Idempotency-Key) and after key expiry (via clientId, even if assignment is closed).
    replay_guard = client.post(
        API + f"assignments/{A_PUB}/submissions",
        json={"clientId": U6, "text": essay_text, "linkUrl": essay_link, "submit": True},
        headers=csrf(client, "m32-key-sub"),
    )
    assert (
        replay_guard.status_code == 200
        and replay_guard.json() == sub_row
        and replay_guard.headers.get("Idempotent-Replay") == "true"
    )
    assert (
        client.post(
            API + f"assignments/{A_PUB}/submissions",
            json={"clientId": U6, "text": "Other", "linkUrl": None, "submit": True},
            headers=csrf(client, "m32-key-sub"),
        ).status_code
        == 409
    )
    with m32_data.begin() as conn:
        conn.execute(text("DELETE FROM idempotency_keys WHERE key = 'm32-key-sub'"))
        conn.execute(text("UPDATE assignments SET status = 'closed' WHERE id = :id"), {"id": A_PUB})
    try:
        replay_late = client.post(
            API + f"assignments/{A_PUB}/submissions",
            json={"clientId": U6, "text": essay_text, "linkUrl": essay_link, "submit": True},
            headers=csrf(client),
        )
        assert replay_late.status_code == 200 and replay_late.json() == sub_row
    finally:
        with m32_data.begin() as conn:
            conn.execute(text("UPDATE assignments SET status = 'published' WHERE id = :id"), {"id": A_PUB})

    # Latest attempt already submitted -> empty final answer still gets 400 first; valid answer gets 409.
    assert (
        client.post(
            API + f"assignments/{A_PUB}/submissions",
            json={"clientId": U7, "text": "  ", "linkUrl": None, "submit": True},
            headers=csrf(client),
        ).status_code
        == 400
    )
    assert (
        client.post(
            API + f"assignments/{A_PUB}/submissions",
            json={"clientId": U7, "text": "Another try", "linkUrl": None, "submit": True},
            headers=csrf(client),
        ).status_code
        == 409
    )

    # Resubmission requested -> starts attempt 3.
    with m32_data.begin() as conn:
        conn.execute(
            text("UPDATE assignment_submissions SET status = 'resubmission_requested' WHERE id = :id"),
            {"id": sub_row["id"]},
        )
    att3 = client.post(
        API + f"assignments/{A_PUB}/submissions",
        json={"clientId": U8, "text": "Revised answer", "linkUrl": None, "submit": True},
        headers=csrf(client),
    )
    assert att3.status_code == 200 and att3.json()["id"] != sub_row["id"] and att3.json()["attempt"] == 3

    # Submission after dueAt (before lateUntil) -> status is late, then re-submitting with new clientId -> 409.
    late_res = client.post(
        API + f"assignments/{A_LATE}/submissions",
        json={"clientId": U9, "text": None, "linkUrl": essay_link, "submit": True},
        headers=csrf(client),
    )
    assert late_res.status_code == 200 and late_res.json()["status"] == "late"
    assert (
        client.post(
            API + f"assignments/{A_LATE}/submissions",
            json={"clientId": U7, "text": "Again", "linkUrl": None, "submit": True},
            headers=csrf(client),
        ).status_code
        == 409
    )

    # Submitting a draft with the same clientId succeeds (not falsely treated as a draft replay).
    text_draft = client.post(
        API + f"assignments/{A_TEXT}/submissions",
        json={"clientId": U7, "text": "Draft text", "linkUrl": None, "submit": False},
        headers=csrf(client),
    )
    assert text_draft.status_code == 200 and text_draft.json()["status"] == "draft"
    text_final = client.post(
        API + f"assignments/{A_TEXT}/submissions",
        json={"clientId": U7, "text": "Final text", "linkUrl": None, "submit": True},
        headers=csrf(client),
    )
    assert text_final.status_code == 200 and text_final.json()["id"] == text_draft.json()["id"]
    assert text_final.json()["status"] == "submitted"

    # Inactive enrolment cannot submit (404 before body parsing).
    with m32_data.begin() as conn:
        conn.execute(
            text("UPDATE enrolments SET status = 'completed', effective_to = '2026-06-01' WHERE id = 'm32-l-rohan-en'")
        )
    try:
        assert (
            client.post(
                API + f"assignments/{A_PUB}/submissions",
                content="{",
                headers={**csrf(client), "Content-Type": "application/json"},
            ).status_code
            == 404
        )
    finally:
        with m32_data.begin() as conn:
            conn.execute(
                text("UPDATE enrolments SET status = 'active', effective_to = NULL WHERE id = 'm32-l-rohan-en'")
            )

    # Audit events: exact counts (replays created none) and no answer text or links stored.
    with m32_data.connect() as conn:
        audits = conn.execute(
            text("SELECT action, target_type, changes FROM audit_events WHERE target_id = :id ORDER BY seq"),
            {"id": sub_row["id"]},
        ).all()
    assert [(a.action, a.target_type) for a in audits] == [
        ("m32.submission.saved", "assignmentSubmission"),
        ("m32.submission.saved", "assignmentSubmission"),
        ("m32.submission.submitted", "assignmentSubmission"),
    ]
    dumped = json.dumps([a.changes for a in audits])
    assert essay_text not in dumped and essay_link not in dumped
    assert {"field": "text", "sensitive": True} in audits[-1].changes
    assert {"field": "linkUrl", "sensitive": True} in audits[-1].changes
    assert essay_text not in caplog.text


def test_m32_columns_sealed_at_rest_and_no_sensitive_read_audit(
    client: TestClient, kc: FakeKeycloak, m32_data: Engine, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    for pair in SEALED_COLS:
        assert ENCRYPTED_COLUMNS[pair].purpose == "tenant_data"
        assert ENCRYPTED_COLUMNS[pair].field == ".".join(pair)
    with m32_data.connect() as conn:
        for table, column in SEALED_COLS:
            values = conn.scalars(
                text(f"SELECT {column} FROM {table} WHERE id LIKE 'm32-%' AND {column} IS NOT NULL")  # noqa: S608
            ).all()
            assert values and all(v.startswith("v1:") for v in values), (table, column)
            for plain in (ROHAN_TEXT, PEER_TEXT, FB_REL_TEXT, FB_DRAFT_TEXT, PR_ANON_TEXT):
                assert all(plain not in v for v in values)
        before_audits = int(conn.scalar(text("SELECT count(*) FROM audit_events WHERE action LIKE 'm32.%'")) or 0)

    sign_in(client, kc, **MARKER)
    subs = client.get(API + f"assignments/{A_PUB}/submissions").json()["items"]
    assert [(r["id"], r["text"]) for r in subs] == [("m32-sub-peer", PEER_TEXT), ("m32-sub-rohan", ROHAN_TEXT)]
    fbs = client.get(API + "submissions/m32-sub-rohan/feedback").json()["items"]
    assert [(r["id"], r["comment"]) for r in fbs] == [("m32-fb-draft", FB_DRAFT_TEXT), ("m32-fb-rel", FB_REL_TEXT)]
    prs = client.get(API + "submissions/m32-sub-rohan/peer-reviews").json()["items"]
    assert [(r["id"], r["comment"]) for r in prs] == [("m32-pr-anon", PR_ANON_TEXT), ("m32-pr-named", None)]

    sign_in(client, kc, **PEER)  # a learner reads only own submission; 404 on Rohan's feedback and peer reviews
    peer_subs = client.get(API + f"assignments/{A_PUB}/submissions").json()["items"]
    assert [(r["id"], r["text"]) for r in peer_subs] == [("m32-sub-peer", PEER_TEXT)]
    assert client.get(API + "submissions/m32-sub-rohan/feedback").status_code == 404
    assert client.get(API + "submissions/m32-sub-rohan/peer-reviews").status_code == 404

    with m32_data.connect() as conn:
        after_audits = int(conn.scalar(text("SELECT count(*) FROM audit_events WHERE action LIKE 'm32.%'")) or 0)
    assert after_audits == before_audits  # ordinary course work: no sensitive-read audit
    for plain in (ROHAN_TEXT, PEER_TEXT, FB_REL_TEXT, FB_DRAFT_TEXT, PR_ANON_TEXT):
        assert plain not in caplog.text
    for sql in (
        "UPDATE assignment_submissions SET text = 'Plain fixture' WHERE id = 'm32-sub-rohan'",
        "UPDATE submission_feedback SET comment = 'Plain fixture' WHERE id = 'm32-fb-rel'",
        "UPDATE peer_reviews SET comment = 'Plain fixture' WHERE id = 'm32-pr-anon'",
    ):
        with pytest.raises(IntegrityError), m32_data.begin() as conn:
            conn.execute(text(sql))


def test_destroyed_key_blocks_sealed_m32_reads_and_writes(
    client: TestClient, kc: FakeKeycloak, m32_data: Engine
) -> None:
    sign_in(client, kc, **ROHAN)
    saved = client.post(
        API + f"assignments/{A_PUB}/submissions",
        json={"clientId": U4, "text": "SECRET_REPLAY_ESSAY", "linkUrl": None, "submit": False},
        headers=csrf(client, "m32-key-del"),
    )
    assert saved.status_code == 200
    with m32_data.begin() as conn:
        conn.execute(text("DELETE FROM idempotency_keys WHERE key = 'm32-key-del'"))

    vault: FakeVault = cast(FastAPI, client.app).state.vault
    data_key = key_name("ten-ls", "tenant_data")
    asyncio.run(vault.destroy(data_key))
    cast(FastAPI, client.app).state.field_cipher.forget(data_key)

    for res in (
        client.get(API + f"assignments/{A_PUB}/submissions"),
        client.get(API + "submissions/m32-sub-rohan/feedback"),
        client.get(API + "submissions/m32-sub-rohan/peer-reviews"),
        client.post(
            API + f"assignments/{A_PUB}/submissions",
            json={"clientId": U4, "text": "SECRET_REPLAY_ESSAY", "linkUrl": None, "submit": False},
            headers=csrf(client),
        ),
        client.post(
            API + f"assignments/{A_TEXT}/submissions",
            json={"clientId": U5, "text": "SECRET_NEW_ESSAY", "linkUrl": None, "submit": True},
            headers=csrf(client),
        ),
    ):
        assert res.status_code == 500 and res.json()["error"]["code"] == "internal"
        for plain in (ROHAN_TEXT, FB_REL_TEXT, PR_ANON_TEXT, "SECRET_REPLAY_ESSAY", "SECRET_NEW_ESSAY"):
            assert plain not in res.text


def test_seal_migration_refuses_m32_plaintext(m32_data: Engine) -> None:
    migration = import_module("migrations.versions.0068_seal_courses_assignments")
    with m32_data.connect() as conn, conn.begin() as txn, Operations.context(MigrationContext.configure(conn)):
        migration.downgrade()
        for table, column, row_id in (
            ("assignment_submissions", "text", "m32-sub-rohan"),
            ("submission_feedback", "comment", "m32-fb-rel"),
            ("peer_reviews", "comment", "m32-pr-anon"),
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


def test_module_switch_precedes_body(client: TestClient, kc: FakeKeycloak, test_db: DbUrls) -> None:
    sign_in(client, kc)
    engine = create_engine(test_db.owner_url)
    switch = text("UPDATE entitlements SET enabled = :on WHERE tenant_id = 'ten-ls' AND module_id = 'M32'")
    with engine.begin() as conn:
        conn.execute(switch, {"on": False})
    try:
        for res in (
            client.get(API + "assignments"),
            client.post(API + "assignments/any/submissions", content="{", headers=csrf(client)),
        ):
            assert res.status_code == 403 and res.json()["error"]["code"] == "module_disabled"
    finally:
        with engine.begin() as conn:
            conn.execute(switch, {"on": True})
        engine.dispose()


def test_models_forced_rls_and_grants(test_db: DbUrls) -> None:
    engine = create_engine(test_db.owner_url)
    models = (
        Assignment,
        AssignmentSubmission,
        SubmissionFeedback,
        AiMarkingSuggestion,
        PeerReview,
        OriginalitySignal,
    )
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
            can_write = name == "assignment_submissions"
            privs = conn.execute(
                text(
                    "SELECT has_table_privilege('nexus_app', :n, 'SELECT'), "
                    "has_table_privilege('nexus_app', :n, 'INSERT'), "
                    "has_table_privilege('nexus_app', :n, 'UPDATE'), "
                    "has_table_privilege('nexus_app', :n, 'DELETE')"
                ),
                {"n": name},
            ).one()
            assert tuple(privs) == (True, can_write, can_write, False)
    engine.dispose()
