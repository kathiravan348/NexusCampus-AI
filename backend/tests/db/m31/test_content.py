"""M31 API: reads, visibility, storage-key hiding, lesson authoring, accessibility rules, publish, AI drafts, replay,
module switch, tenant isolation, audit and schema (NEX-282)."""

import json
from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, UniqueConstraint, create_engine, inspect, text

from nexus.core.models import Base
from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from nexus.modules.m31.models import ContentAsset, ContentAttempt, ContentItem
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.fake_keycloak import FakeKeycloak

API = "/api/v1/"
TEACHER = {"email": "arjun.mehta@littlesteps.example.edu", "sub": "kc-arjun"}
LEARNER = {"email": "rohan.m31@littlesteps.example.edu", "sub": "kc-rohan-m31"}
GUARDIAN = {"email": "sunita.rao@family.test", "sub": "kc-sunita"}
SHA, REG = "a" * 64, "11111111-2222-4333-8444-555555555555"
ASSET_KEYS = {"id", "tenantId", "kind", "fileName", "contentType", "sizeBytes", "sha256", "createdAt"}
ITEM_KEYS = {
    "id",
    "tenantId",
    "institutionId",
    "kind",
    "title",
    "language",
    "outcomeIds",
    "status",
    "version",
    "blocks",
    "assetId",
    "textTrackAssetIds",
    "package",
    "durationSeconds",
    "aiAssisted",
    "accessibility",
    "createdByProfileId",
    "createdAt",
    "updatedAt",
}
ATTEMPT_KEYS = {
    "id",
    "tenantId",
    "contentItemId",
    "learnerId",
    "registration",
    "status",
    "scoreBps",
    "timeSpentSeconds",
    "startedAt",
    "finishedAt",
}
ITEM_SQL = text(
    "INSERT INTO content_items (id, tenant_id, institution_id, kind, title, language, outcome_ids, status, version, "
    "blocks, asset_id, text_track_asset_ids, package, duration_seconds, ai_assisted, accessibility, "
    "created_by_profile_id) VALUES (:id, :t, :i, :k, :ti, 'en-IN', :o, :st, 1, CAST(:b AS jsonb), :a, :tt, "
    "CAST(:p AS jsonb), :d, :ai, CAST(:ac AS jsonb), :pr)"
)


def csrf(client: TestClient, key: str | None = None) -> dict[str, str]:
    headers = {CSRF_HEADER: client.cookies.get(CSRF_COOKIE) or ""}
    return headers if key is None else {**headers, "Idempotency-Key": key}


def ids(res: Any) -> list[str]:
    assert res.status_code == 200, res.text
    return [row["id"] for row in res.json()["items"]]


def _item(iid: str, kind: str, status: str, title: str, **kw: Any) -> dict[str, Any]:
    t = kw.pop("t", "ten-ls")
    base: dict[str, Any] = {
        "id": iid,
        "t": t,
        "i": "ins-rv" if t == "ten-rv" else "ins-ls",
        "k": kind,
        "ti": title,
        "o": [],
        "st": status,
        "b": None,
        "a": None,
        "tt": [],
        "p": None,
        "d": None,
        "ai": False,
        "ac": None,
        "pr": "rp-rv-helen-staff" if t == "ten-rv" else "rp-ls-arjun-staff",
    }
    return base | kw


def _seed(conn: Any) -> None:
    for lid, prof, t, ins in (
        ("m31-l-rohan", "rp-ls-rohan-learner", "ten-ls", "ins-ls"),
        ("m31-l-anaya", "rp-ls-anaya-learner", "ten-ls", "ins-ls"),
        ("m31-l-rv", "rp-rv-oliver-learner", "ten-rv", "ins-rv"),
    ):
        conn.execute(
            text(
                "INSERT INTO learners (id, tenant_id, institution_id, campus_id, person_id, role_profile_id, "
                "learner_number, status, admission_date, retention_state, custom_fields) SELECT :id, :t, :i, "
                "campus_id, person_id, id, :id, 'enrolled', '2026-01-01', 'active', '{}' "
                "FROM role_profiles WHERE id = :p"
            ),
            {"id": lid, "t": t, "i": ins, "p": prof},
        )
    conn.execute(
        text(
            "INSERT INTO users (id, tenant_id, person_id, email, status, mfa_enabled, passkey_count, sso_only) "
            "VALUES ('usr-m31-rohan', 'ten-ls', 'per-ls-rohan', :e, 'active', false, 0, false)"
        ),
        {"e": LEARNER["email"]},
    )
    conn.execute(
        text(
            "INSERT INTO role_assignments (id, tenant_id, user_id, role_id, scope_kind, scope_target_id, "
            "effective_from, effective_to, granted_by) VALUES ('ra-m31-rohan', 'ten-ls', 'usr-m31-rohan', "
            "'role-ls-learner', 'own', NULL, '2026-01-01', NULL, 'usr-ls-priya')"
        )
    )
    for fw, out, t in (("m31-fw", "m31-out-1", "ten-ls"), ("m31-fw-rv", "m31-out-rv", "ten-rv")):
        conn.execute(
            text(
                "INSERT INTO outcome_frameworks (id, tenant_id, institution_id, code, name, kind, source, "
                "case_document_uri, version, active) VALUES (:fw, :t, NULL, 'M31F', 'FW', 'skills', 'local', "
                "NULL, '1', true)"
            ),
            {"fw": fw, "t": t},
        )
        conn.execute(
            text(
                'INSERT INTO outcomes (id, tenant_id, framework_id, parent_id, code, statement, "order", '
                "case_item_id, subject_ids, year_level_ids) VALUES (:o, :t, :fw, NULL, 'O1', 'Goal', 1, NULL, "
                "'{}', '{}')"
            ),
            {"o": out, "t": t, "fw": fw},
        )
    for aid, t, kind, fname, ctype in (
        ("m31-ast-img", "ten-ls", "image", "diagram.png", "image/png"),
        ("m31-ast-vid", "ten-ls", "video", "clip.mp4", "video/mp4"),
        ("m31-ast-cap", "ten-ls", "captions", "clip.vtt", "text/vtt"),
        ("m31-ast-aud", "ten-ls", "audio", "story.mp3", "audio/mpeg"),
        ("m31-ast-pkg", "ten-ls", "package", "unit.zip", "application/zip"),
        ("m31-ast-orphan", "ten-ls", "document", "notes.pdf", "application/pdf"),
        ("m31-ast-rv", "ten-rv", "image", "rv.png", "image/png"),
    ):
        conn.execute(
            text(
                "INSERT INTO content_assets (id, tenant_id, kind, file_name, content_type, size_bytes, sha256, "
                "storage_key) VALUES (:id, :t, :k, :fn, :ct, 1024, :sha, :sk)"
            ),
            {"id": aid, "t": t, "k": kind, "fn": fname, "ct": ctype, "sha": SHA, "sk": f"s3/secret/{aid}"},
        )
    ok_ac = json.dumps({"checkedAt": "2026-11-30T10:00:00Z", "issues": []})
    pub_b = json.dumps(
        [
            {"type": "text", "markdown": "# Intro\nWelcome"},
            {"type": "image", "assetId": "m31-ast-img", "altText": "Diagram"},
            {"type": "video", "assetId": "m31-ast-vid", "captionAssetIds": ["m31-ast-cap"]},
        ]
    )
    bad_b = json.dumps(
        [
            {"type": "video", "assetId": "m31-ast-vid", "captionAssetIds": []},
            {"type": "image", "assetId": "m31-ast-img", "altText": "   "},
            {"type": "text", "markdown": "# One\n```\n#### Code fence\n```\n## Two"},
            {"type": "text", "markdown": "#### Cross block jump"},
        ]
    )
    pkg = json.dumps({"assetId": "m31-ast-pkg", "launchPath": "index.html", "manifestIdentifier": "org.m31.pkg"})
    for row in (
        _item("m31-pub", "lesson", "published", "Published", o=["m31-out-1"], b=pub_b, d=300, ac=ok_ac),
        _item("m31-pkg", "scorm2004", "published", "Package", p=pkg, d=600, ac=ok_ac),
        _item(
            "m31-draft-ai",
            "lesson",
            "draft",
            "AI Draft",
            b=json.dumps([{"type": "text", "markdown": "# S\n\n### J"}]),
            ai=True,
        ),
        _item("m31-vid-bad", "video", "draft", "No Captions", a="m31-ast-vid", d=120),
        _item("m31-aud-bad", "audio", "in_review", "No Transcript", a="m31-ast-aud", d=60),
        _item("m31-lesson-bad", "lesson", "draft", "Bad Lesson", b=bad_b),
        _item("m31-arch", "document", "archived", "Archived", a="m31-ast-orphan"),
        _item(
            "m31-rv",
            "lesson",
            "published",
            "Foreign",
            t="ten-rv",
            b=json.dumps([{"type": "text", "markdown": "# F"}]),
            ac=ok_ac,
        ),
    ):
        conn.execute(ITEM_SQL, row)
    att_sql = text(
        "INSERT INTO content_attempts (id, tenant_id, content_item_id, learner_id, registration, status, score_bps, "
        "time_spent_seconds, started_at, finished_at) VALUES (:id, :t, :ci, :l, :reg, :st, :sc, 90, "
        "'2026-11-30T10:00:00Z', :fin)"
    )
    for aid, t, ci, lid, st, sc, fin in (
        ("m31-att-rohan", "ten-ls", "m31-pub", "m31-l-rohan", "passed", 9000, "2026-11-30T10:05:00Z"),
        ("m31-att-anaya", "ten-ls", "m31-pub", "m31-l-anaya", "incomplete", None, None),
        ("m31-att-draft", "ten-ls", "m31-draft-ai", "m31-l-rohan", "completed", 8000, "2026-11-30T10:06:00Z"),
        ("m31-att-rv", "ten-rv", "m31-rv", "m31-l-rv", "passed", 10000, "2026-11-30T10:07:00Z"),
    ):
        conn.execute(att_sql, {"id": aid, "t": t, "ci": ci, "l": lid, "reg": REG, "st": st, "sc": sc, "fin": fin})


@pytest.fixture
def content(test_db: DbUrls) -> Iterator[Engine]:
    engine = create_engine(test_db.owner_url)
    with engine.begin() as conn:
        _seed(conn)
    try:
        yield engine
    finally:
        with engine.begin() as conn:
            conn.execute(text("DELETE FROM idempotency_keys WHERE key LIKE 'm31-%'"))
            conn.execute(text("DELETE FROM content_attempts WHERE id LIKE 'm31-%'"))
            conn.execute(text("DELETE FROM content_items WHERE id LIKE 'm31-%' OR id LIKE 'cit_%'"))
            for table, col, pat in (
                ("content_assets", "id", "m31-%"),
                ("outcomes", "id", "m31-%"),
                ("outcome_frameworks", "id", "m31-%"),
                ("learners", "id", "m31-%"),
                ("sessions", "user_id", "usr-m31-%"),
                ("role_assignments", "user_id", "usr-m31-%"),
                ("users", "id", "usr-m31-%"),
            ):
                conn.execute(text(f"DELETE FROM {table} WHERE {col} LIKE :p"), {"p": pat})  # noqa: S608
        engine.dispose()


@pytest.mark.usefixtures("content")
def test_reads_paging_visibility_and_no_storage_key(client: TestClient, kc: FakeKeycloak) -> None:
    sign_in(client, kc)  # Priya: administrator (read + manage + publish)
    all_items = client.get(API + "content-items")
    assert len(ids(all_items)) == 7 and "m31-rv" not in ids(all_items)
    assert set(all_items.json()["items"][0].keys()) == ITEM_KEYS
    paged = client.get(API + "content-items", params={"page": 2, "pageSize": 2}).json()
    assert (paged["total"], paged["page"], paged["pageSize"], len(paged["items"])) == (7, 2, 2, 2)
    assert client.get(API + "content-items/m31-rv").status_code == 404

    all_assets = client.get(API + "content-assets")
    assert len(ids(all_assets)) == 6 and "m31-ast-rv" not in ids(all_assets)
    assert "s3/secret/" not in all_assets.text and set(all_assets.json()["items"][0].keys()) == ASSET_KEYS
    assert ids(client.get(API + "content-attempts")) == ["m31-att-anaya", "m31-att-draft", "m31-att-rohan"]
    att_res = client.get(API + "content-attempts", params={"contentItemId": "m31-pub"})
    assert ids(att_res) == ["m31-att-anaya", "m31-att-rohan"] and set(att_res.json()["items"][0].keys()) == ATTEMPT_KEYS
    for bad in ("m31-rv", "missing"):
        assert client.get(API + "content-attempts", params={"contentItemId": bad}).status_code == 404

    sign_in(client, kc, **LEARNER)  # Rohan: read only -> published items, their assets, own attempts
    assert ids(client.get(API + "content-items")) == ["m31-pkg", "m31-pub"]
    assert client.get(API + "content-items/m31-pub").status_code == 200
    assert client.get(API + "content-items/m31-draft-ai").status_code == 404
    assert ids(client.get(API + "content-assets")) == ["m31-ast-cap", "m31-ast-img", "m31-ast-pkg", "m31-ast-vid"]
    assert ids(client.get(API + "content-attempts")) == ["m31-att-rohan"]
    assert client.get(API + "content-attempts", params={"contentItemId": "m31-draft-ai"}).status_code == 404

    sign_in(client, kc, **GUARDIAN)  # Sunita: no m31.content.read
    for path in ("content-items", "content-assets", "content-attempts"):
        assert client.get(API + path).status_code == 403


@pytest.mark.usefixtures("content")
def test_lesson_authoring_validation_and_replay(client: TestClient, kc: FakeKeycloak, content: Engine) -> None:
    sign_in(client, kc, **TEACHER)
    lesson_md = "# Lesson Private Prose"
    payload: dict[str, Any] = {
        "title": "  Fractions  ",
        "language": "en-IN",
        "outcomeIds": ["m31-out-1"],
        "blocks": [
            {"type": "text", "markdown": lesson_md},
            {"type": "image", "assetId": "m31-ast-img", "altText": "  Pie chart  "},
            {"type": "video", "assetId": "m31-ast-vid", "captionAssetIds": ["m31-ast-cap"]},
            {"type": "question", "questionId": "q-1"},
            {"type": "embed", "url": "https://example.edu/sim"},
        ],
    }
    first = client.post(API + "content-items", json=payload, headers=csrf(client, "m31-create-1"))
    assert first.status_code == 201, first.text
    item = first.json()
    assert item["id"].startswith("cit_") and set(item.keys()) == ITEM_KEYS and item["title"] == "Fractions"
    assert (item["status"], item["aiAssisted"], item["createdByProfileId"]) == ("draft", False, "rp-ls-arjun-staff")
    assert item["createdAt"].endswith("Z") and item["blocks"][1]["altText"] == "Pie chart"

    replay = client.post(API + "content-items", json=payload, headers=csrf(client, "m31-create-1"))
    assert replay.status_code == 201 and replay.json() == item and replay.headers.get("Idempotent-Replay") == "true"
    assert (
        client.post(
            API + "content-items", json=payload | {"title": "X"}, headers=csrf(client, "m31-create-1")
        ).status_code
        == 409
    )

    edited = client.put(API + f"content-items/{item['id']}", json=payload | {"title": "Updated"}, headers=csrf(client))
    assert edited.status_code == 200 and edited.json()["title"] == "Updated" and edited.json()["accessibility"] is None
    for cid, code in (("m31-vid-bad", 409), ("m31-pub", 409), ("m31-rv", 404)):
        assert client.put(API + f"content-items/{cid}", json=payload, headers=csrf(client)).status_code == code
    assert (
        client.post(
            API + "content-items", content="{", headers={**csrf(client), "Content-Type": "application/json"}
        ).status_code
        == 400
    )

    bad_cases: list[tuple[dict[str, Any], str]] = [
        (payload | {"title": "   "}, "title"),
        (payload | {"language": "en_IN"}, "language"),
        (payload | {"outcomeIds": ["m31-out-rv"]}, "outcomeIds.0"),
        (payload | {"blocks": [{"type": "image", "assetId": "m31-ast-vid", "altText": "x"}]}, "blocks.0.assetId"),
        (payload | {"blocks": [{"type": "image", "assetId": "m31-ast-rv", "altText": "x"}]}, "blocks.0.assetId"),
        (payload | {"blocks": [{"type": "image", "assetId": "m31-ast-img", "altText": "  "}]}, "blocks.0.altText"),
        (
            payload | {"blocks": [{"type": "video", "assetId": "m31-ast-vid", "captionAssetIds": ["m31-ast-img"]}]},
            "blocks.0.captionAssetIds.0",
        ),
        (payload | {"blocks": [{"type": "embed", "url": "http://example.edu/x"}]}, "blocks.0.url"),
        (payload | {"extra": 1}, "body"),
        (payload | {"blocks": [{"type": "text", "markdown": "ok", "extra": 1}]}, "blocks.0"),
    ]
    for body, path in bad_cases:
        res = client.post(API + "content-items", json=body, headers=csrf(client))
        assert (
            res.status_code == 422 and res.json()["error"]["details"][0]["path"] == path and lesson_md not in res.text
        )

    with content.connect() as conn:
        audits = conn.execute(
            text("SELECT action, target_type, changes FROM audit_events WHERE target_id = :id ORDER BY seq"),
            {"id": item["id"]},
        ).all()
    assert [(a.action, a.target_type) for a in audits] == [
        ("m31.contentItem.created", "contentItem"),
        ("m31.contentItem.updated", "contentItem"),
    ]
    assert lesson_md not in json.dumps([a.changes for a in audits])

    with content.begin() as conn:
        conn.execute(text("UPDATE role_profiles SET status = 'inactive' WHERE person_id = 'per-ls-arjun'"))
    try:
        assert client.post(API + "content-items", json=payload, headers=csrf(client)).status_code == 403
    finally:
        with content.begin() as conn:
            conn.execute(text("UPDATE role_profiles SET status = 'active' WHERE person_id = 'per-ls-arjun'"))

    sign_in(client, kc, **LEARNER)
    assert client.post(API + "content-items", json=payload, headers=csrf(client)).status_code == 403


@pytest.mark.usefixtures("content")
def test_accessibility_rules_publish_conflicts_and_ai_draft(
    client: TestClient, kc: FakeKeycloak, content: Engine
) -> None:
    sign_in(client, kc, **TEACHER)
    for cid, expected in (
        ("m31-vid-bad", [{"code": "missing_captions", "blockIndex": None, "severity": "error"}]),
        ("m31-aud-bad", [{"code": "missing_transcript", "blockIndex": None, "severity": "error"}]),
        (
            "m31-lesson-bad",
            [
                {"code": "missing_captions", "blockIndex": 0, "severity": "error"},
                {"code": "missing_alt_text", "blockIndex": 1, "severity": "error"},
                {"code": "heading_order", "blockIndex": 3, "severity": "warning"},
            ],
        ),
    ):
        res = client.post(API + f"content-items/{cid}/accessibility-check", json={}, headers=csrf(client))
        assert res.status_code == 200 and res.json()["accessibility"]["issues"] == expected
    assert (
        client.post(
            API + "content-items/m31-vid-bad/accessibility-check", json={"x": 1}, headers=csrf(client)
        ).status_code
        == 400
    )
    assert (
        client.post(API + "content-items/m31-rv/accessibility-check", json={}, headers=csrf(client)).status_code == 404
    )
    assert client.post(API + "content-items/m31-draft-ai/publish", json={}, headers=csrf(client)).status_code == 403

    sign_in(client, kc)  # Priya holds m31.content.publish
    assert (
        client.post(API + "content-items/m31-draft-ai/publish", json={"x": 1}, headers=csrf(client)).status_code == 400
    )
    assert client.post(API + "content-items/m31-rv/publish", json={}, headers=csrf(client)).status_code == 404
    with content.begin() as conn:  # published item failing check -> 409 accessibility, row unchanged
        bad_v = json.dumps([{"type": "video", "assetId": "m31-ast-vid", "captionAssetIds": []}])
        conn.execute(text("UPDATE content_items SET blocks = CAST(:b AS jsonb) WHERE id = 'm31-pub'"), {"b": bad_v})
    pub_chk = client.post(API + "content-items/m31-pub/accessibility-check", json={}, headers=csrf(client))
    assert pub_chk.status_code == 409 and pub_chk.json()["error"]["details"][0]["path"] == "accessibility"

    for cid in ("m31-pub", "m31-arch"):
        res = client.post(API + f"content-items/{cid}/publish", json={}, headers=csrf(client))
        assert res.status_code == 409 and res.json()["error"]["details"][0]["path"] == "status"

    # Publish with errors persists accessibility check, returns 409, and frees Idempotency-Key.
    with content.begin() as conn:
        conn.execute(text("UPDATE content_items SET accessibility = NULL WHERE id = 'm31-vid-bad'"))
    fail_pub = client.post(API + "content-items/m31-vid-bad/publish", json={}, headers=csrf(client, "m31-pub-fail"))
    assert fail_pub.status_code == 409 and fail_pub.json()["error"]["details"][0]["path"] == "accessibility"
    assert "No Captions" not in fail_pub.text
    with content.connect() as conn:
        stored = conn.scalar(text("SELECT accessibility FROM content_items WHERE id = 'm31-vid-bad'"))
        key_left = conn.scalar(text("SELECT count(*) FROM idempotency_keys WHERE key = 'm31-pub-fail'"))
    assert stored["issues"] == [{"code": "missing_captions", "blockIndex": None, "severity": "error"}] and key_left == 0

    # AI-assisted draft edited and published by a person (warning allowed); replay returns 200.
    ai_body = {
        "title": "AI Reviewed",
        "language": "en-IN",
        "outcomeIds": [],
        "blocks": [{"type": "text", "markdown": "# S\n\n### J"}],
    }
    ai_edit = client.put(API + "content-items/m31-draft-ai", json=ai_body, headers=csrf(client))
    assert (
        ai_edit.status_code == 200
        and ai_edit.json()["aiAssisted"] is True
        and ai_edit.json()["createdByProfileId"] == "rp-ls-arjun-staff"
    )
    pub_ai = client.post(API + "content-items/m31-draft-ai/publish", json={}, headers=csrf(client, "m31-pub-ai"))
    assert pub_ai.status_code == 200 and pub_ai.json()["status"] == "published" and pub_ai.json()["aiAssisted"] is True
    assert pub_ai.json()["accessibility"]["issues"] == [
        {"code": "heading_order", "blockIndex": 0, "severity": "warning"}
    ]
    replay_pub = client.post(API + "content-items/m31-draft-ai/publish", json={}, headers=csrf(client, "m31-pub-ai"))
    assert replay_pub.status_code == 200 and replay_pub.json() == pub_ai.json()
    with content.connect() as conn:
        pub_audits = conn.execute(
            text(
                "SELECT action, actor_id FROM audit_events WHERE target_id = 'm31-draft-ai' "
                "AND action = 'm31.contentItem.published'"
            )
        ).all()
    assert [(a.action, a.actor_id) for a in pub_audits] == [("m31.contentItem.published", "usr-ls-priya")]


def test_module_switch_precedes_body(client: TestClient, kc: FakeKeycloak, test_db: DbUrls) -> None:
    sign_in(client, kc)
    engine = create_engine(test_db.owner_url)
    switch = text("UPDATE entitlements SET enabled = :on WHERE tenant_id = 'ten-ls' AND module_id = 'M31'")
    with engine.begin() as conn:
        conn.execute(switch, {"on": False})
    try:
        for res in (
            client.get(API + "content-items"),
            client.post(API + "content-items", content="{", headers=csrf(client)),
        ):
            assert res.status_code == 403 and res.json()["error"]["code"] == "module_disabled"
    finally:
        with engine.begin() as conn:
            conn.execute(switch, {"on": True})
        engine.dispose()


def test_models_and_forced_rls(test_db: DbUrls) -> None:
    engine = create_engine(test_db.owner_url)
    with engine.connect() as conn:
        inspector = inspect(conn)
        for model in (ContentAsset, ContentItem, ContentAttempt):
            name, table = str(model.__tablename__), Base.metadata.tables[str(model.__tablename__)]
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
    engine.dispose()
