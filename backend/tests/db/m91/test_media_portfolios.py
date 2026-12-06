"""M91 on the real database: the six reads per role (staff, a guardian, another guardian, the learner, a role with no
M91 permission), the consent state worked out on read (cleared, pending, blocked; not cleared reads as staff only), a
guardian's opt-out hiding media from families at once, the media-consent answer's order of checks and replays,
parental responsibility on the institution's date with a frozen clock (D103), the module switch, tenant isolation,
database checks, grants and no caption or reflection text in logs or audit (NEX-289, D105)."""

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
from nexus.modules.m91 import service as m91_service
from nexus.modules.m91.models import LearnerMediaConsent, MediaItem, Portfolio, PortfolioEntry, PortfolioExport
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.fake_keycloak import FakeKeycloak

API = "/api/v1/"
# 01:30 on 3 December in Little Steps' zone (Asia/Kolkata), still 2 December in UTC (D103).
FROZEN = datetime(2026, 12, 2, 20, 0, tzinfo=UTC)
STAMP = "2026-12-02T20:00:00Z"
SUNITA = {"email": "sunita.rao@family.test", "sub": "kc-sunita"}  # guardian of Rohan and Ishaan
DEEPAK = {"email": "deepak.m91@family.test", "sub": "kc-deepak-m91"}  # guardian of Anaya
ROHAN = {"email": "rohan.m91@littlesteps.example.edu", "sub": "kc-rohan-m91"}  # the learner
ENDED = {"email": "ended.m91@family.test", "sub": "kc-ended-m91"}  # responsibility for Rohan ended on 2 December
STARTS = {"email": "starts.m91@family.test", "sub": "kc-starts-m91"}  # responsibility for Ishaan from 3 December
NOBODY = {"email": "nobody.m91@littlesteps.example.edu", "sub": "kc-nobody-m91"}  # a role with no permission
ROHAN_L, ISHAAN_L, ANAYA_L, KAVYA_L, OLIVER_L = (
    "m91-l-rohan",
    "m91-l-ishaan",
    "m91-l-anaya",
    "m91-l-kavya",
    "m91-l-oliver",
)
M1, M2, M3, M4, M5, M_RV = "m91-m1", "m91-m2", "m91-m3", "m91-m4", "m91-m5", "m91-m-rv"
P1, P2, P3, P_RV = "m91-p1", "m91-p2", "m91-p3", "m91-p-rv"
E1, E2, E3, E4, E5, E_RV = "m91-e1", "m91-e2", "m91-e3", "m91-e4", "m91-e5", "m91-e-rv"
X1, X2 = "m91-x1", "m91-x2"
CAPTION = "PRIVATE_CAPTION Rohan at the sand tray"
AI_CAPTION = "Blocks on a table"
REFLECTION = "PRIVATE_REFLECTION I built a tall tower"
SEALED_COLS = (
    ("media_items", "caption"),
    ("media_items", "ai_caption_text"),
    ("portfolio_entries", "reflection"),
)
SHA = "a" * 64
MEDIA_KEYS = {
    "id", "tenantId", "institutionId", "kind", "fileName", "contentType", "sizeBytes", "sha256", "capturedAt",
    "uploadedByProfileId", "taggedLearnerIds", "visibility", "consentState", "caption", "aiCaption", "outcomeIds",
    "aiSuggestedOutcomeIds", "status", "createdAt",
}  # fmt: skip
CONSENT_KEYS = {"tenantId", "learnerId", "status", "consentId", "updatedAt"}
TABLES = ("portfolio_exports", "portfolio_entries", "portfolios", "learner_media_consents", "media_items")
INVALID = "Invalid media consent field"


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


def answer(client: TestClient, learner: str, body: Any, key: str | None) -> Any:
    raw = body if isinstance(body, str) else json.dumps(body)
    headers = {**csrf(client, key), "Content-Type": "application/json"}
    return client.put(f"{API}learners/{learner}/media-consent", content=raw, headers=headers)


def as_user(client: TestClient, kc: FakeKeycloak, who: dict[str, str] | None = None) -> None:
    client.cookies.clear()
    sign_in(client, kc, **(who or {}))


def run(conn: Any, sql: str, rows: list[dict[str, Any]]) -> None:
    for row in rows:
        conn.execute(text(sql), row)


def _seed_people(conn: Any) -> None:
    run(
        conn,
        "INSERT INTO learners (id, tenant_id, institution_id, campus_id, person_id, role_profile_id, learner_number, "
        "status, admission_date, retention_state, custom_fields) SELECT :l, tenant_id, institution_id, campus_id, "
        "person_id, id, :l, 'enrolled', '2026-01-01', 'active', '{}' FROM role_profiles WHERE id = :p",
        [
            {"l": learner, "p": f"rp-{tenant}-{learner.removeprefix('m91-l-')}-learner"}
            for learner, tenant in (
                (ROHAN_L, "ls"), (ISHAAN_L, "ls"), (ANAYA_L, "ls"), (KAVYA_L, "ls"), (OLIVER_L, "rv"),
            )
        ],
    )  # fmt: skip
    run(
        conn,
        "INSERT INTO people (id, tenant_id, legal_name, is_minor, preferred_locale, retention_state) "
        "VALUES (:p, 'ten-ls', 'M91 Person', false, 'en-IN', 'active')",
        [{"p": p} for p in ("per-m91-ended", "per-m91-starts", "per-m91-nobody")],
    )
    run(
        conn,
        "INSERT INTO guardian_relationships (id, tenant_id, guardian_person_id, learner_person_id, kind, "
        "parental_responsibility, lives_with_learner, contact_priority, pickup_right, court_order_note, "
        "effective_from, effective_to) VALUES (:id, 'ten-ls', :g, :l, 'parent', true, false, 2, 'allowed', NULL, "
        "CAST(:start AS date), CAST(:end AS date))",
        [
            # The shared test database has no Stage 3 rows: the seeded families' relationships are added here.
            {"id": "grl-m91-sunita-rohan", "g": "per-ls-sunita", "l": "per-ls-rohan", "start": "2026-06-01",
             "end": None},
            {"id": "grl-m91-sunita-ishaan", "g": "per-ls-sunita", "l": "per-ls-ishaan", "start": "2026-06-01",
             "end": None},
            {"id": "grl-m91-deepak-anaya", "g": "per-ls-deepak", "l": "per-ls-anaya", "start": "2026-06-01",
             "end": None},
            {"id": "grl-m91-ended", "g": "per-m91-ended", "l": "per-ls-rohan", "start": "2026-06-01",
             "end": "2026-12-02"},
            {"id": "grl-m91-starts", "g": "per-m91-starts", "l": "per-ls-ishaan", "start": "2026-12-03",
             "end": None},
        ],
    )  # fmt: skip
    conn.execute(
        text(
            "INSERT INTO roles (id, tenant_id, name, system, allowed_scope_kinds) "
            "VALUES ('role-m91-none', 'ten-ls', 'role-m91-none', false, ARRAY['own']::varchar[])"
        )
    )
    for user, pid, who, role in (
        ("usr-m91-rohan", "per-ls-rohan", ROHAN, "role-ls-learner"),
        ("usr-m91-deepak", "per-ls-deepak", DEEPAK, "role-ls-guardian"),
        ("usr-m91-ended", "per-m91-ended", ENDED, "role-ls-guardian"),
        ("usr-m91-starts", "per-m91-starts", STARTS, "role-ls-guardian"),
        ("usr-m91-nobody", "per-m91-nobody", NOBODY, "role-m91-none"),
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
            {"ra": f"ra-{user}", "u": user, "role": role},
        )


def _seed_consents(conn: Any) -> None:
    run(
        conn,
        "INSERT INTO consents (id, tenant_id, person_id, purpose, status, given_by_person_id, method, recorded_at, "
        "withdrawn_at) SELECT :id, tenant_id, person_id, 'media_sharing', 'granted', NULL, 'digital_signature', "
        "'2026-06-02T06:00:00Z', NULL FROM learners WHERE id = :l",
        [{"id": "m91-cns-rohan", "l": ROHAN_L}, {"id": "m91-cns-anaya", "l": ANAYA_L},
         {"id": "m91-cns-oliver", "l": OLIVER_L}],
    )  # fmt: skip
    run(
        conn,
        "INSERT INTO learner_media_consents (tenant_id, learner_id, status, consent_id, updated_at, answer_keys) "
        "VALUES (:t, :l, :s, :c, '2026-06-02T06:00:00Z', '{}')",
        [
            {"t": "ten-ls", "l": ROHAN_L, "s": "allowed", "c": "m91-cns-rohan"},
            {"t": "ten-ls", "l": ANAYA_L, "s": "allowed", "c": "m91-cns-anaya"},
            # The seeded, withdrawn consent of Kavya.
            {"t": "ten-ls", "l": KAVYA_L, "s": "opted_out", "c": "cns-ls-kavya-media-sharing"},
            {"t": "ten-rv", "l": OLIVER_L, "s": "allowed", "c": "m91-cns-oliver"},
        ],
    )


def _seed_records(conn: Any, vault: Vault) -> None:
    cipher = FieldCipher(vault)

    def seal(field: str, plain: str, tenant: str) -> str:
        return asyncio.run(cipher.encrypt(key_name(tenant, "tenant_data"), field, plain))

    run(
        conn,
        "INSERT INTO media_items (id, tenant_id, institution_id, kind, file_name, content_type, size_bytes, sha256, "
        "captured_at, uploaded_by_profile_id, tagged_learner_ids, visibility, caption, ai_caption_text, "
        "ai_caption_tier, outcome_ids, ai_suggested_outcome_ids, status, created_at) VALUES (:id, :t, :i, 'photo', "
        ":f, 'image/jpeg', 2048, :sha, '2026-11-30T04:00:00Z', :by, :tag, :vis, :cap, :ai, :tier, '{}', '{}', :st, "
        "'2026-11-30T04:05:00Z')",
        [
            {"id": M1, "t": "ten-ls", "i": "ins-ls", "f": "sand.jpg", "sha": SHA, "by": "rp-ls-arjun-staff",
             "tag": [ROHAN_L], "vis": "tagged_families", "cap": seal("media_items.caption", CAPTION, "ten-ls"),
             "ai": None, "tier": None, "st": "active"},
            {"id": M2, "t": "ten-ls", "i": "ins-ls", "f": "pair.jpg", "sha": SHA, "by": "rp-ls-arjun-staff",
             "tag": [ROHAN_L, ISHAAN_L], "vis": "class_families", "cap": None, "ai": None, "tier": None,
             "st": "active"},  # Ishaan has no answer yet: pending
            {"id": M3, "t": "ten-ls", "i": "ins-ls", "f": "group.jpg", "sha": SHA, "by": "rp-ls-arjun-staff",
             "tag": [ROHAN_L, KAVYA_L], "vis": "tagged_families", "cap": None, "ai": None, "tier": None,
             "st": "archived"},  # Kavya opted out: blocked
            {"id": M4, "t": "ten-ls", "i": "ins-ls", "f": "room.jpg", "sha": SHA, "by": "rp-ls-arjun-staff",
             "tag": [], "vis": "staff_only", "cap": seal("media_items.caption", "", "ten-ls"),
             "ai": seal("media_items.ai_caption_text", AI_CAPTION, "ten-ls"), "tier": "fast", "st": "active"},
            {"id": M5, "t": "ten-ls", "i": "ins-ls", "f": "old.jpg", "sha": SHA, "by": "rp-ls-arjun-staff",
             "tag": [ROHAN_L], "vis": "tagged_families", "cap": None, "ai": None, "tier": None, "st": "deleted"},
            {"id": M_RV, "t": "ten-rv", "i": "ins-rv", "f": "rv.jpg", "sha": SHA, "by": "rp-rv-helen-staff",
             "tag": [OLIVER_L], "vis": "tagged_families", "cap": None, "ai": None, "tier": None, "st": "active"},
        ],
    )  # fmt: skip
    run(
        conn,
        "INSERT INTO portfolios (id, tenant_id, learner_id, title, visibility, status, created_at, updated_at) "
        "VALUES (:id, :t, :l, 'Portfolio', :vis, 'open', '2026-09-01T04:00:00Z', '2026-11-30T04:00:00Z')",
        [
            {"id": P1, "t": "ten-ls", "l": ROHAN_L, "vis": "learner_and_family"},
            {"id": P2, "t": "ten-ls", "l": ROHAN_L, "vis": "staff_only"},
            {"id": P3, "t": "ten-ls", "l": ANAYA_L, "vis": "learner_and_family"},
            {"id": P_RV, "t": "ten-rv", "l": OLIVER_L, "vis": "learner_and_family"},
        ],
    )
    run(
        conn,
        "INSERT INTO portfolio_entries (id, tenant_id, portfolio_id, kind, ref_id, reflection, outcome_ids, "
        "added_by_profile_id, added_by_role, added_at) VALUES (:id, :t, :p, :k, :ref, :text, '{}', :by, :role, "
        "'2026-11-30T05:00:00Z')",
        [
            {"id": E1, "t": "ten-ls", "p": P1, "k": "media", "ref": M1, "text": None, "by": "rp-ls-arjun-staff",
             "role": "staff"},
            {"id": E2, "t": "ten-ls", "p": P1, "k": "media", "ref": M2, "text": None, "by": "rp-ls-arjun-staff",
             "role": "staff"},
            {"id": E3, "t": "ten-ls", "p": P1, "k": "media", "ref": M5, "text": None, "by": "rp-ls-arjun-staff",
             "role": "staff"},
            {"id": E4, "t": "ten-ls", "p": P1, "k": "reflection", "ref": None,
             "text": seal("portfolio_entries.reflection", REFLECTION, "ten-ls"),
             "by": "rp-ls-rohan-learner", "role": "learner"},
            {"id": E5, "t": "ten-ls", "p": P1, "k": "observation", "ref": "m37-obs-x", "text": None,
             "by": "rp-ls-arjun-staff", "role": "staff"},
            {"id": E_RV, "t": "ten-rv", "p": P_RV, "k": "media", "ref": M_RV, "text": None,
             "by": "rp-rv-helen-staff", "role": "staff"},
        ],
    )  # fmt: skip
    run(
        conn,
        "INSERT INTO portfolio_exports (id, tenant_id, portfolio_id, format, status, requested_by_profile_id, "
        "requested_at, ready_at, expires_at, other_learners_excluded) VALUES (:id, 'ten-ls', :p, :f, :s, "
        "'rp-ls-sunita-guardian', '2026-11-30T06:00:00Z', :ready, :exp, true)",
        [
            {"id": X1, "p": P1, "f": "pdf", "s": "ready", "ready": "2026-11-30T06:05:00Z",
             "exp": "2026-12-07T06:05:00Z"},
            {"id": X2, "p": P1, "f": "zip", "s": "queued", "ready": None, "exp": None},
        ],
    )  # fmt: skip


@pytest.fixture
def m91(test_db: DbUrls, client: TestClient, monkeypatch: pytest.MonkeyPatch) -> Iterator[Engine]:
    monkeypatch.setattr(m91_service, "_now", lambda: FROZEN)
    vault: Vault = cast(FastAPI, client.app).state.vault
    engine = create_engine(test_db.owner_url)
    with engine.begin() as conn:
        _seed_people(conn)
        _seed_consents(conn)
        _seed_records(conn, vault)
    try:
        yield engine
    finally:
        with engine.begin() as conn:
            for table in TABLES:
                conn.execute(text(f"DELETE FROM {table} WHERE tenant_id LIKE 'ten-%'"))  # noqa: S608
            conn.execute(text("DELETE FROM consents WHERE id LIKE 'm91-%' OR id LIKE 'cns!_%' ESCAPE '!'"))
            for table, col, pat in (
                ("learners", "id", "m91-%"),
                ("guardian_relationships", "id", "grl-m91-%"),
                ("idempotency_keys", "user_id", "usr-m91-%"),
                ("idempotency_keys", "user_id", "usr-ls-%"),
                ("sessions", "user_id", "usr-m91-%"),
                ("role_assignments", "user_id", "usr-m91-%"),
                ("roles", "id", "role-m91-%"),
                ("users", "id", "usr-m91-%"),
                ("people", "id", "per-m91-%"),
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


def states(client: TestClient) -> dict[str, tuple[str, str]]:
    return {m["id"]: (m["consentState"], m["visibility"]) for m in items(get(client, "media-items"))}


@pytest.mark.usefixtures("m91")
def test_staff_read_every_row_with_the_consent_state_worked_out(
    client: TestClient, kc: FakeKeycloak, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    as_user(client, kc)  # Priya: m91.media.read
    media = items(get(client, "media-items"))
    assert [m["id"] for m in media] == [M1, M2, M3, M4]  # not deleted, own tenant only
    assert all(set(m) == MEDIA_KEYS for m in media)
    assert states(client) == {
        M1: ("cleared", "tagged_families"),
        M2: ("pending", "staff_only"),  # chosen class_families, but Ishaan has no answer
        M3: ("blocked", "staff_only"),  # Kavya opted out
        M4: ("pending", "staff_only"),  # nobody tagged
    }
    assert (media[0]["caption"], media[0]["taggedLearnerIds"], media[0]["capturedAt"]) == (
        CAPTION,
        [ROHAN_L],
        "2026-11-30T04:00:00Z",
    )
    assert (media[3]["aiCaption"], media[3]["caption"]) == ({"text": "Blocks on a table", "tier": "fast"}, "")
    paged = get(client, "media-items", page="2", pageSize="3").json()
    assert ([m["id"] for m in paged["items"]], paged["total"]) == ([M4], 4)

    consents = items(get(client, "learner-media-consents"))
    assert [c["learnerId"] for c in consents] == [ANAYA_L, KAVYA_L, ROHAN_L]
    assert all(set(c) == CONSENT_KEYS for c in consents)
    assert consents[1] == {
        "tenantId": "ten-ls",
        "learnerId": KAVYA_L,
        "status": "opted_out",
        "consentId": "cns-ls-kavya-media-sharing",
        "updatedAt": "2026-06-02T06:00:00Z",
    }
    assert items(get(client, "learner-media-consents", learnerId=ISHAAN_L)) == []
    for hidden in ("missing", OLIVER_L):
        assert get(client, "learner-media-consents", learnerId=hidden).status_code == 404, hidden

    assert ids(get(client, "portfolios")) == [P1, P2, P3]
    assert ids(get(client, "portfolios", learnerId=ROHAN_L)) == [P1, P2]
    assert get(client, f"portfolios/{P2}").json()["visibility"] == "staff_only"
    for hidden in ("missing", OLIVER_L):
        assert get(client, "portfolios", learnerId=hidden).status_code == 404, hidden
    for path in (P_RV, "missing", f"{P_RV}/entries", f"{P_RV}/exports"):
        assert get(client, f"portfolios/{path}").status_code == 404, path
    entries = items(get(client, f"portfolios/{P1}/entries"))
    assert [e["id"] for e in entries] == [E1, E2, E3, E4, E5]  # staff see every entry
    assert (entries[3]["refId"], entries[3]["reflection"], entries[3]["addedByRole"]) == (None, REFLECTION, "learner")
    exports = items(get(client, f"portfolios/{P1}/exports"))
    assert [(x["id"], x["status"], x["expiresAt"]) for x in exports] == [
        (X1, "ready", "2026-12-07T06:05:00Z"),
        (X2, "queued", None),
    ]
    assert all(x["otherLearnersExcluded"] is True and "url" not in json.dumps(x).lower() for x in exports)
    assert get(client, "portfolios", page="0").status_code == 400
    assert CAPTION not in caplog.text and REFLECTION not in caplog.text


@pytest.mark.usefixtures("m91")
def test_families_see_only_their_own_children_and_cleared_media(client: TestClient, kc: FakeKeycloak) -> None:
    as_user(client, kc, SUNITA)  # guardian of Rohan and Ishaan
    assert get(client, "media-items").status_code == 403  # the media library is staff only
    assert [c["learnerId"] for c in items(get(client, "learner-media-consents"))] == [ROHAN_L]
    assert items(get(client, "learner-media-consents", learnerId=ISHAAN_L)) == []
    assert get(client, "learner-media-consents", learnerId=ANAYA_L).status_code == 404
    assert ids(get(client, "portfolios")) == [P1]  # not the staff-only portfolio
    assert ids(get(client, "portfolios", learnerId=ROHAN_L)) == [P1]
    assert get(client, "portfolios", learnerId=ANAYA_L).status_code == 404
    for hidden in (P2, P3, f"{P2}/entries", f"{P3}/exports"):
        assert get(client, f"portfolios/{hidden}").status_code == 404, hidden
    # Only the cleared media entry: M2 is pending (Ishaan), M5 is deleted; other kinds stay.
    guardian_entries = items(get(client, f"portfolios/{P1}/entries"))
    assert [e["id"] for e in guardian_entries] == [E1, E4, E5]
    assert guardian_entries[1]["reflection"] == REFLECTION
    assert ids(get(client, f"portfolios/{P1}/exports")) == [X1, X2]

    as_user(client, kc, DEEPAK)  # another guardian
    assert ids(get(client, "portfolios")) == [P3]
    assert [c["learnerId"] for c in items(get(client, "learner-media-consents"))] == [ANAYA_L]
    for hidden in (P1, f"{P1}/entries"):
        assert get(client, f"portfolios/{hidden}").status_code == 404, hidden

    as_user(client, kc, ROHAN)  # the learner: own family portfolio, no media-consent rows
    assert ids(get(client, "portfolios")) == [P1]
    learner_entries = items(get(client, f"portfolios/{P1}/entries"))
    assert [e["id"] for e in learner_entries] == [E1, E4, E5]
    assert learner_entries[1]["reflection"] == REFLECTION
    assert items(get(client, "learner-media-consents")) == []
    assert get(client, "learner-media-consents", learnerId=ROHAN_L).status_code == 404

    as_user(client, kc, STARTS)  # responsibility starts today in Kolkata (tomorrow in UTC)
    assert items(get(client, "learner-media-consents", learnerId=ISHAAN_L)) == []
    as_user(client, kc, ENDED)  # responsibility ended yesterday in Kolkata (still today in UTC)
    assert get(client, "learner-media-consents", learnerId=ROHAN_L).status_code == 404

    as_user(client, kc, NOBODY)  # neither m91.media.read nor m91.portfolio.read
    for path in ("learner-media-consents", "media-items", "portfolios"):
        res = get(client, path)
        assert res.status_code == 403 and res.json()["error"]["code"] == "forbidden", path


@pytest.mark.usefixtures("m91")
def test_answer_order_of_checks_and_an_opt_out_hides_media_at_once(
    client: TestClient, kc: FakeKeycloak, m91: Engine, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    as_user(client, kc, NOBODY)
    assert answer(client, ROHAN_L, "not json", "k-x").status_code == 403
    for who, learner in ((DEEPAK, ROHAN_L), (ROHAN, ROHAN_L), (ENDED, ROHAN_L), (SUNITA, ANAYA_L),
                         (SUNITA, OLIVER_L), (SUNITA, "missing")):  # fmt: skip
        as_user(client, kc, who)
        res = answer(client, learner, "not json", None)
        assert res.status_code == 404, (who, learner)
    as_user(client, kc, SUNITA)
    assert answer(client, ROHAN_L, "not json", None).status_code == 400
    cases: list[tuple[Any, list[str]]] = [
        ("not json", ["body"]),
        ([1], ["body"]),
        ({}, ["status"]),
        ({"status": "pending"}, ["status"]),
        ({"status": 1}, ["status"]),
        ({"status": "allowed", "note": CAPTION}, ["body"]),
    ]
    for n, (bad, paths) in enumerate(cases):
        res = answer(client, ROHAN_L, bad, f"k-bad-{n}")
        assert res.status_code == 422, (bad, res.text)
        details = res.json()["error"]["details"]
        assert [d["path"] for d in details] == paths and all(d["message"] == INVALID for d in details), bad
        assert CAPTION not in res.text and "pending" not in res.text

    out = answer(client, ROHAN_L, {"status": "opted_out"}, "k-out")
    assert out.status_code == 200, out.text
    row = out.json()
    assert row == {
        "tenantId": "ten-ls",
        "learnerId": ROHAN_L,
        "status": "opted_out",
        "consentId": "m91-cns-rohan",
        "updatedAt": STAMP,
    }
    assert ids(get(client, f"portfolios/{P1}/entries")) == [E4, E5]  # the opt-out hides Rohan's media at once
    with m91.connect() as conn:
        consent = conn.execute(
            text(
                "SELECT status, given_by_person_id, method, recorded_at, withdrawn_at FROM consents "
                "WHERE id = 'm91-cns-rohan'"
            )
        ).one()
    assert tuple(consent) == (
        "withdrawn",
        "per-ls-sunita",
        "in_app",
        datetime(2026, 6, 2, 6, 0, tzinfo=UTC),
        FROZEN,
    )
    assert answer(client, ROHAN_L, {"status": "opted_out"}, "k-out").json() == row  # the guard's stored response
    with m91.begin() as conn:  # end the guard's 24 h window: the row's stored key answers
        conn.execute(text("DELETE FROM idempotency_keys WHERE user_id = 'usr-ls-sunita'"))
    replay = answer(client, ROHAN_L, {"status": "allowed"}, "k-out")
    assert replay.status_code == 200 and replay.json() == row  # no write
    assert len(audits(m91, ROHAN_L)) == 1

    as_user(client, kc)  # staff see the item as blocked
    assert states(client)[M1] == ("blocked", "staff_only")
    assert states(client)[M2] == ("blocked", "staff_only")

    as_user(client, kc, SUNITA)
    back = answer(client, ROHAN_L, {"status": "allowed"}, "k-in")
    assert back.status_code == 200 and back.json()["status"] == "allowed"
    assert ids(get(client, f"portfolios/{P1}/entries")) == [E1, E4, E5]
    refused = answer(client, ISHAAN_L, {"status": "pending"}, "k-ishaan-bad")
    assert refused.status_code == 422  # the locked pending row is rolled back with the refused answer
    assert items(get(client, "learner-media-consents", learnerId=ISHAAN_L)) == []
    first = answer(client, ISHAAN_L, {"status": "allowed"}, "k-ishaan")  # no row and no consent yet
    assert first.status_code == 200, first.text
    created = first.json()
    assert (created["status"], created["updatedAt"]) == ("allowed", STAMP)
    assert created["consentId"].startswith("cns_")
    assert ids(get(client, f"portfolios/{P1}/entries")) == [E1, E2, E4, E5]
    with m91.connect() as conn:
        made = conn.execute(
            text("SELECT c.person_id, c.purpose, c.status, c.method, c.recorded_at FROM consents c WHERE c.id = :id"),
            {"id": created["consentId"]},
        ).one()
    assert tuple(made) == ("per-ls-ishaan", "media_sharing", "granted", "in_app", FROZEN)
    as_user(client, kc)
    assert states(client)[M2] == ("cleared", "class_families")

    trail = audits(m91, ROHAN_L) + audits(m91, ISHAAN_L)
    assert [t[0] for t in trail] == ["m91.consent.answered"] * 3
    assert all('"status"' in t[1] and "opted_out" not in t[1] and "allowed" not in t[1] for t in trail)
    assert CAPTION not in caplog.text and REFLECTION not in caplog.text


@pytest.mark.usefixtures("m91")
def test_module_switch_blocks_all_routes_before_the_body(client: TestClient, kc: FakeKeycloak, m91: Engine) -> None:
    switch = text("UPDATE entitlements SET enabled = :on WHERE tenant_id = 'ten-ls' AND module_id = 'M91'")
    with m91.begin() as conn:
        conn.execute(switch, {"on": False})
    try:
        for who in (None, SUNITA):
            as_user(client, kc, who)
            for path in ("media-items", "learner-media-consents", "portfolios", f"portfolios/{P1}",
                         f"portfolios/{P1}/entries", f"portfolios/{P1}/exports"):  # fmt: skip
                res = get(client, path)
                assert res.status_code == 403 and res.json()["error"]["code"] == "module_disabled", path
            res = answer(client, ROHAN_L, "not json", None)
            assert res.status_code == 403 and res.json()["error"]["code"] == "module_disabled"
    finally:
        with m91.begin() as conn:
            conn.execute(switch, {"on": True})


@pytest.mark.usefixtures("m91")
def test_db_checks_grants_and_isolation(m91: Engine, test_db: DbUrls) -> None:
    def media(column: str, value: Any) -> tuple[str, dict[str, Any]]:
        return f"UPDATE media_items SET {column} = :v WHERE id = 'm91-m1'", {"v": value}  # noqa: S608

    for sql in (
        media("file_name", "a/b.jpg"),
        media("file_name", "a\\b.jpg"),
        media("file_name", "c:x.jpg"),
        media("file_name", ".."),
        media("file_name", "   "),
        media("file_name", "a\x01b.jpg"),
        media("sha256", "A" * 64),
        media("size_bytes", 0),
        media("size_bytes", 2_000_000_001),
        media("tagged_learner_ids", [ROHAN_L, ROHAN_L]),
        media("tagged_learner_ids", [f"l-{n}" for n in range(31)]),
        media("tagged_learner_ids", []),  # shared beyond staff with nobody tagged
        media("outcome_ids", [f"o-{n}" for n in range(11)]),
        media("caption", " padded "),
        media("ai_caption_text", "No tier"),
        media("ai_caption_text", "v1:1:AA==:AA=="),  # sealed text without tier still violates pair check
        "UPDATE media_items SET ai_caption_tier = 'invalid' WHERE id = 'm91-m4'",
        media("status", "gone"),
        media("institution_id", "ins-rv"),  # another tenant's institution
        "UPDATE learner_media_consents SET consent_id = NULL WHERE learner_id = 'm91-l-rohan'",
        "UPDATE learner_media_consents SET status = 'pending' WHERE learner_id = 'm91-l-rohan'",
        "UPDATE learner_media_consents SET answer_keys = array_fill('k'::text, ARRAY[51]) "
        "WHERE learner_id = 'm91-l-rohan'",
        "UPDATE learner_media_consents SET consent_id = 'm91-cns-oliver' WHERE learner_id = 'm91-l-rohan'",
        "INSERT INTO learner_media_consents (tenant_id, learner_id, status, consent_id, updated_at, answer_keys) "
        "VALUES ('ten-ls', 'm91-l-rohan', 'pending', NULL, now(), '{}')",  # one row per learner
        "UPDATE portfolios SET updated_at = '2026-01-01T00:00:00Z' WHERE id = 'm91-p1'",
        "UPDATE portfolios SET title = '  ' WHERE id = 'm91-p1'",
        "UPDATE portfolios SET learner_id = 'm91-l-oliver' WHERE id = 'm91-p1'",
        "UPDATE portfolio_entries SET ref_id = 'x' WHERE id = 'm91-e4'",
        "UPDATE portfolio_entries SET ref_id = NULL WHERE id = 'm91-e1'",
        "UPDATE portfolio_entries SET reflection = 'text' WHERE id = 'm91-e1'",
        ("UPDATE portfolio_entries SET reflection = :v WHERE id = 'm91-e1'", {"v": "v1:1:AA==:AA=="}),
        "UPDATE portfolio_entries SET reflection = 'plain text' WHERE id = 'm91-e4'",
        "UPDATE portfolio_entries SET reflection = NULL WHERE id = 'm91-e4'",
        "UPDATE portfolio_entries SET outcome_ids = ARRAY['o', 'o']::varchar[] WHERE id = 'm91-e1'",
        "UPDATE portfolio_exports SET ready_at = NULL WHERE id = 'm91-x1'",
        "UPDATE portfolio_exports SET expires_at = '2026-12-07T06:05:01Z' WHERE id = 'm91-x1'",  # over 7 days
        "UPDATE portfolio_exports SET ready_at = '2026-11-30T05:00:00Z' WHERE id = 'm91-x1'",  # before requested
        "UPDATE portfolio_exports SET other_learners_excluded = false WHERE id = 'm91-x1'",
        "UPDATE portfolio_exports SET status = 'ready' WHERE id = 'm91-x2'",
    ):
        statement, params = sql if isinstance(sql, tuple) else (sql, {})
        with pytest.raises(IntegrityError), m91.begin() as conn:
            conn.execute(text(statement), params)

    app = create_engine(test_db.app_url)
    try:
        for sql in (
            "UPDATE media_items SET caption = NULL WHERE id = 'm91-m1'",
            "INSERT INTO portfolios SELECT * FROM portfolios WHERE id = 'm91-p1'",
            "UPDATE portfolio_entries SET outcome_ids = '{}' WHERE id = 'm91-e1'",
            "UPDATE portfolio_exports SET format = 'zip' WHERE id = 'm91-x1'",
            "DELETE FROM learner_media_consents WHERE learner_id = 'm91-l-rohan'",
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

    with m91.connect() as conn:
        for name in TABLES:
            privileges = conn.execute(
                text(
                    "SELECT has_table_privilege('nexus_app', :n, 'SELECT'), has_table_privilege('nexus_app', :n, "
                    "'INSERT'), has_table_privilege('nexus_app', :n, 'UPDATE'), "
                    "has_table_privilege('nexus_app', :n, 'DELETE')"
                ),
                {"n": name},
            ).one()
            writable = name == "learner_media_consents"
            insertable = writable or name in ("media_items", "portfolio_exports")
            assert tuple(privileges) == (True, insertable, writable, False), name
        storage = conn.execute(
            text(
                "SELECT table_name, column_name FROM information_schema.columns WHERE table_name = ANY(:t) "
                "AND (column_name LIKE '%url%' OR column_name LIKE '%storage%' "
                "OR column_name IN ('consent_state', 'upload_state'))"
            ),
            {"t": list(TABLES)},
        )
        assert {tuple(row) for row in storage} == {
            ("media_items", "storage_key"),
            ("media_items", "upload_state"),
            ("portfolio_exports", "storage_key"),
        }
        updates = conn.scalars(
            text(
                "SELECT column_name FROM information_schema.columns WHERE table_name = 'media_items' "
                "AND has_column_privilege('nexus_app', 'media_items', column_name, 'UPDATE')"
            )
        )
        assert set(updates) == {"upload_state", "status", "storage_key"}
        export_updates = conn.scalars(
            text(
                "SELECT column_name FROM information_schema.columns WHERE table_name = 'portfolio_exports' "
                "AND has_column_privilege('nexus_app', 'portfolio_exports', column_name, 'UPDATE')"
            )
        )
        assert set(export_updates) == {"status", "ready_at", "expires_at", "storage_key"}


def test_reads_unseal_columns_and_hide_from_denied_roles(
    client: TestClient, kc: FakeKeycloak, m91: Engine, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    for pair in SEALED_COLS:
        assert ENCRYPTED_COLUMNS[pair].purpose == "tenant_data"
        assert ENCRYPTED_COLUMNS[pair].field == ".".join(pair)
    with m91.connect() as conn:
        for table, column in SEALED_COLS:
            values = conn.scalars(text(f"SELECT {column} FROM {table} WHERE {column} IS NOT NULL")).all()  # noqa: S608
            assert values and all(v.startswith("v1:") for v in values), (table, column)
            for plain in (CAPTION, AI_CAPTION, REFLECTION):
                assert all(plain not in v for v in values)

    as_user(client, kc)
    media = items(get(client, "media-items"))
    assert media[0]["caption"] == CAPTION
    assert media[3]["caption"] == "" and media[3]["aiCaption"] == {"text": AI_CAPTION, "tier": "fast"}
    assert items(get(client, f"portfolios/{P1}/entries"))[3]["reflection"] == REFLECTION

    for who in (SUNITA, ROHAN):
        as_user(client, kc, who)
        denied_media = get(client, "media-items")
        assert denied_media.status_code == 403
        assert CAPTION not in denied_media.text and AI_CAPTION not in denied_media.text
        assert items(get(client, f"portfolios/{P1}/entries"))[1]["reflection"] == REFLECTION

    as_user(client, kc, DEEPAK)
    denied_entries = get(client, f"portfolios/{P1}/entries")
    assert denied_entries.status_code == 404 and REFLECTION not in denied_entries.text
    for plain in (CAPTION, AI_CAPTION, REFLECTION):
        assert plain not in caplog.text


@pytest.mark.usefixtures("m91")
def test_destroyed_key_blocks_sealed_reads(client: TestClient, kc: FakeKeycloak) -> None:
    vault: FakeVault = cast(FastAPI, client.app).state.vault
    data_key = key_name("ten-ls", "tenant_data")
    asyncio.run(vault.destroy(data_key))
    cast(FastAPI, client.app).state.field_cipher.forget(data_key)
    as_user(client, kc)
    for path in ("media-items", f"portfolios/{P1}/entries"):
        res = get(client, path)
        assert res.status_code == 500 and res.json()["error"]["code"] == "internal", path
        for plain in (CAPTION, AI_CAPTION, REFLECTION):
            assert plain not in res.text
    for who in (SUNITA, ROHAN):
        as_user(client, kc, who)
        res = get(client, f"portfolios/{P1}/entries")
        assert res.status_code == 500 and res.json()["error"]["code"] == "internal" and REFLECTION not in res.text


def test_seal_migration_refuses_existing_plaintext(m91: Engine) -> None:
    migration = import_module("migrations.versions.0071_seal_early_warning_media")
    with m91.connect() as conn, conn.begin() as txn, Operations.context(MigrationContext.configure(conn)):
        migration.downgrade()
        for table, column, row_id in (
            ("media_items", "caption", M1),
            ("media_items", "ai_caption_text", M4),
            ("portfolio_entries", "reflection", E4),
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
            for model in (MediaItem, LearnerMediaConsent, Portfolio, PortfolioEntry, PortfolioExport):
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
