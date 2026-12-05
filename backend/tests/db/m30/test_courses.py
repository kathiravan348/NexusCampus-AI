"""M30 API: visibility per role, progress masking, hidden posts, replies with replay, locked threads, module switch,
tenant boundaries, audit and schema (NEX-281)."""

import asyncio
import logging
from collections.abc import Iterator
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
from nexus.modules.m30.models import (
    CourseItem,
    CourseModule,
    CourseProgress,
    CourseSpace,
    DiscussionPost,
    DiscussionThread,
)
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.fake_keycloak import FakeKeycloak

API = "/api/v1/"
YEAR = "cal-ls-2026"
TEACHER = {"email": "arjun.mehta@littlesteps.example.edu", "sub": "kc-arjun"}
LEARNER = {"email": "rohan.learner@littlesteps.example.edu", "sub": "kc-rohan"}
GUARDIAN = {"email": "sunita.rao@family.test", "sub": "kc-sunita"}
CLASS, DRAFT, OTHER, FOREIGN = "m30-sp-class", "m30-sp-draft", "m30-sp-other", "m30-sp-rv"
WELCOME = "SECRET_POST Welcome"
HIDDEN_BODY = "SECRET_HIDDEN Moderator only"
LEARNERS = {"m30-l-rohan": "rp-ls-rohan-learner", "m30-l-anaya": "rp-ls-anaya-learner"}
SPACE_SQL = (
    "INSERT INTO course_spaces (id, tenant_id, institution_id, kind, subject_offering_id, code, title, summary, "
    "academic_year_id, staff_profile_ids, class_group_ids, status, starts_on, ends_on, self_enrol) VALUES "
    "(:id, :t, :i, :kind, :off, 'C1', 'Space', NULL, :y, :staff, :groups, :status, NULL, NULL, false)"
)


def csrf(client: TestClient, key: str | None = None) -> dict[str, str]:
    headers = {CSRF_HEADER: client.cookies.get(CSRF_COOKIE) or ""}
    return headers if key is None else {**headers, "Idempotency-Key": key}


def ids(res: Any) -> list[str]:
    assert res.status_code == 200, res.text
    return [row["id"] for row in res.json()["items"]]


def _structure(conn: Any) -> None:
    conn.execute(
        text(
            "INSERT INTO programs (id, tenant_id, institution_id, code, name, kind, active) "
            "VALUES ('m30-prog', 'ten-ls', 'ins-ls', 'M30P', 'Program', 'course', true)"
        )
    )
    conn.execute(
        text(
            "INSERT INTO subjects (id, tenant_id, institution_id, code, name, kind, credits, active) "
            "VALUES ('m30-sub', 'ten-ls', 'ins-ls', 'M30S', 'Science', 'core', NULL, true)"
        )
    )
    for group in ("m30-cg", "m30-cg-2"):
        conn.execute(
            text(
                "INSERT INTO class_groups (id, tenant_id, institution_id, academic_year_id, program_id, kind, "
                "code, name) VALUES (:g, 'ten-ls', 'ins-ls', :y, 'm30-prog', 'batch', :g, 'Group')"
            ),
            {"g": group, "y": YEAR},
        )
    conn.execute(
        text(
            "INSERT INTO subject_offerings (id, tenant_id, academic_year_id, class_group_id, subject_id, "
            "staff_profile_ids) VALUES ('m30-off', 'ten-ls', :y, 'm30-cg', 'm30-sub', '{rp-ls-arjun-staff}')"
        ),
        {"y": YEAR},
    )
    for (learner, profile), group in zip(LEARNERS.items(), ("m30-cg", "m30-cg-2"), strict=True):
        conn.execute(
            text(
                "INSERT INTO learners (id, tenant_id, institution_id, campus_id, person_id, role_profile_id, "
                "learner_number, status, admission_date, retention_state, custom_fields) SELECT :id, tenant_id, "
                "institution_id, campus_id, person_id, id, :id, 'enrolled', '2026-01-01', 'active', '{}' "
                "FROM role_profiles WHERE id = :p"
            ),
            {"id": learner, "p": profile},
        )
        conn.execute(
            text(
                "INSERT INTO enrolments (id, tenant_id, learner_id, academic_year_id, program_id, class_group_id, "
                "roll_number, status, effective_from) VALUES (:id, 'ten-ls', :l, :y, 'm30-prog', :g, '1', "
                "'active', '2026-01-01')"
            ),
            {"id": f"{learner}-en", "l": learner, "y": YEAR, "g": group},
        )
    # A learner account for Rohan (the seed has none): learner system role, own scope.
    conn.execute(
        text(
            "INSERT INTO users (id, tenant_id, person_id, email, status, mfa_enabled, passkey_count, sso_only) "
            "VALUES ('usr-m30-rohan', 'ten-ls', 'per-ls-rohan', :e, 'active', false, 0, false)"
        ),
        {"e": LEARNER["email"]},
    )
    conn.execute(
        text(
            "INSERT INTO role_assignments (id, tenant_id, user_id, role_id, scope_kind, scope_target_id, "
            "effective_from, effective_to, granted_by) VALUES ('ra-m30-rohan', 'ten-ls', 'usr-m30-rohan', "
            "'role-ls-learner', 'own', NULL, '2026-01-01', NULL, 'usr-ls-priya')"
        )
    )


def _seal_body(vault: Vault, value: str, tenant_id: str = "ten-ls") -> str:
    return asyncio.run(FieldCipher(vault).encrypt(key_name(tenant_id, "tenant_data"), "discussion_posts.body", value))


def _courses(conn: Any, vault: Vault) -> None:
    rows: list[dict[str, Any]] = [
        {"id": CLASS, "kind": "class", "off": "m30-off", "status": "published", "groups": ["m30-cg"]},
        {"id": DRAFT, "kind": "course", "off": None, "status": "draft", "groups": ["m30-cg"]},
        {"id": OTHER, "kind": "community", "off": None, "status": "published", "groups": []},
    ]
    for row in rows:
        staff = ["rp-ls-priya-staff"] if row["id"] == OTHER else ["rp-ls-arjun-staff"]
        year = YEAR if row["kind"] == "class" else None
        conn.execute(text(SPACE_SQL), {**row, "t": "ten-ls", "i": "ins-ls", "y": year, "staff": staff})
    conn.execute(
        text(SPACE_SQL),
        {"id": FOREIGN, "t": "ten-rv", "i": "ins-rv", "kind": "community", "off": None, "y": None}
        | {"status": "published", "staff": ["rp-rv-helen-staff"], "groups": []},
    )
    for module, order in (("m30-mod-2", 2), ("m30-mod-1", 1)):
        conn.execute(
            text(
                'INSERT INTO course_modules (id, tenant_id, course_space_id, title, "order", unlock_on, '
                "prerequisite_module_ids, outcome_ids) VALUES (:id, 'ten-ls', :s, 'Module', :o, NULL, '{}', '{}')"
            ),
            {"id": module, "s": CLASS, "o": order},
        )
    for item, order, published in (("m30-it-pub", 1, True), ("m30-it-hid", 2, False)):
        conn.execute(
            text(
                'INSERT INTO course_items (id, tenant_id, module_id, kind, title, "order", ref_id, url, required, '
                "completion, pass_mark_bps, due_at, published) VALUES (:id, 'ten-ls', 'm30-mod-1', 'page', 'Item', "
                ":o, NULL, NULL, true, 'view', NULL, NULL, :p)"
            ),
            {"id": item, "o": order, "p": published},
        )
    for learner in LEARNERS:
        conn.execute(
            text(
                "INSERT INTO course_progress (tenant_id, course_space_id, learner_id, completed_item_ids, percent_bps, "
                "last_activity_at) VALUES ('ten-ls', :s, :l, '{m30-it-pub,m30-it-hid}', 5000, now())"
            ),
            {"s": CLASS, "l": learner},
        )
    for thread, locked in (("m30-th-open", False), ("m30-th-lock", True)):
        conn.execute(
            text(
                "INSERT INTO discussion_threads (id, tenant_id, course_space_id, title, author_profile_id, pinned, "
                "locked, post_count, last_post_at) VALUES (:id, 'ten-ls', :s, 'Thread', 'rp-ls-arjun-staff', false, "
                ":l, 2, now())"
            ),
            {"id": thread, "s": CLASS, "l": locked},
        )
    for post, hidden_by, body in (("m30-po-1", None, WELCOME), ("m30-po-hid", "rp-ls-priya-staff", HIDDEN_BODY)):
        conn.execute(
            text(
                "INSERT INTO discussion_posts (id, tenant_id, thread_id, parent_post_id, author_profile_id, body, "
                "hidden, hidden_by_profile_id, edited_at, client_id) VALUES (:id, 'ten-ls', 'm30-th-open', NULL, "
                "'rp-ls-arjun-staff', :body, :h, :by, NULL, NULL)"
            ),
            {"id": post, "body": _seal_body(vault, body), "h": hidden_by is not None, "by": hidden_by},
        )


@pytest.fixture
def courses(test_db: DbUrls, client: TestClient) -> Iterator[Engine]:
    vault: Vault = cast(FastAPI, client.app).state.vault
    engine = create_engine(test_db.owner_url)
    with engine.begin() as conn:
        _structure(conn)
        _courses(conn, vault)
    try:
        yield engine
    finally:
        with engine.begin() as conn:
            conn.execute(text("DELETE FROM idempotency_keys WHERE user_id = 'usr-m30-rohan'"))
            conn.execute(text("DELETE FROM discussion_posts WHERE thread_id LIKE 'm30-%'"))
            for table, column in (
                ("discussion_threads", "id"),
                ("course_progress", "course_space_id"),
                ("course_items", "id"),
                ("course_modules", "id"),
                ("course_spaces", "id"),
                ("enrolments", "id"),
                ("learners", "id"),
                ("subject_offerings", "id"),
                ("class_groups", "id"),
                ("subjects", "id"),
                ("programs", "id"),
                ("sessions", "user_id"),
                ("role_assignments", "user_id"),
                ("users", "id"),
            ):
                pattern = "usr-m30-%" if column == "user_id" or table == "users" else "m30-%"
                conn.execute(text(f"DELETE FROM {table} WHERE {column} LIKE :p"), {"p": pattern})  # noqa: S608
        engine.dispose()


def _mine(res: Any) -> list[str]:
    return [i for i in ids(res) if i.startswith("m30-")]


@pytest.mark.usefixtures("courses")
def test_spaces_and_items_by_role(client: TestClient, kc: FakeKeycloak) -> None:
    sign_in(client, kc)  # Priya: administrator with m30.course.manage
    assert _mine(client.get(API + "course-spaces")) == [CLASS, DRAFT, OTHER]
    assert ids(client.get(API + f"course-spaces/{CLASS}/items")) == ["m30-it-pub", "m30-it-hid"]
    assert client.get(API + f"course-spaces/{FOREIGN}").status_code == 404  # Riverside's space

    sign_in(client, kc, **TEACHER)  # teaches CLASS and DRAFT; DRAFT is unpublished, OTHER is Priya's
    assert _mine(client.get(API + "course-spaces")) == [CLASS]
    for space in (DRAFT, OTHER, FOREIGN, "missing"):
        res = client.get(API + f"course-spaces/{space}/modules")
        assert res.status_code == 404 and res.json()["error"]["code"] == "not_found", space
    space = client.get(API + f"course-spaces/{CLASS}").json()
    assert space["subjectOfferingId"] == "m30-off" and space["createdAt"].endswith("Z") and space["startsOn"] is None
    paged = client.get(API + f"course-spaces/{CLASS}/modules", params={"pageSize": 1}).json()
    assert paged["total"] == 2 and [row["id"] for row in paged["items"]] == ["m30-mod-1"]
    assert ids(client.get(API + f"course-spaces/{CLASS}/items")) == ["m30-it-pub"]

    sign_in(client, kc, **LEARNER)  # Rohan: enrolled in the space's class group
    assert _mine(client.get(API + "course-spaces")) == [CLASS]
    assert client.get(API + f"course-spaces/{OTHER}").status_code == 404

    sign_in(client, kc, **GUARDIAN)  # guardians hold no m30.course.read
    res = client.get(API + "course-spaces")
    assert res.status_code == 403 and res.json()["error"]["code"] == "forbidden"


@pytest.mark.usefixtures("courses")
def test_progress_is_limited_and_masked(client: TestClient, kc: FakeKeycloak) -> None:
    url = API + f"course-spaces/{CLASS}/progress"
    sign_in(client, kc)
    rows = client.get(url).json()["items"]
    assert [(r["learnerId"], r["completedItemIds"]) for r in rows] == [
        ("m30-l-anaya", ["m30-it-pub", "m30-it-hid"]),
        ("m30-l-rohan", ["m30-it-pub", "m30-it-hid"]),
    ]
    sign_in(client, kc, **TEACHER)  # every learner, unpublished item ids stripped
    rows = client.get(url).json()["items"]
    assert [(r["learnerId"], r["completedItemIds"]) for r in rows] == [
        ("m30-l-anaya", ["m30-it-pub"]),
        ("m30-l-rohan", ["m30-it-pub"]),
    ]
    sign_in(client, kc, **LEARNER)  # own row only
    rows = client.get(url).json()["items"]
    assert [(r["learnerId"], r["completedItemIds"], r["percentBps"]) for r in rows] == [
        ("m30-l-rohan", ["m30-it-pub"], 5000)
    ]


@pytest.mark.usefixtures("courses")
def test_threads_and_hidden_posts(client: TestClient, kc: FakeKeycloak) -> None:
    sign_in(client, kc, **TEACHER)  # teachers moderate discussions
    assert ids(client.get(API + f"course-spaces/{CLASS}/threads")) == ["m30-th-lock", "m30-th-open"]
    mod_posts = client.get(API + "threads/m30-th-open/posts").json()["items"]
    assert [(p["id"], p["body"]) for p in mod_posts] == [("m30-po-1", WELCOME), ("m30-po-hid", HIDDEN_BODY)]
    sign_in(client, kc, **LEARNER)
    posts = client.get(API + "threads/m30-th-open/posts").json()["items"]
    assert [(p["id"], p["body"]) for p in posts] == [("m30-po-1", WELCOME)] and posts[0]["hiddenByProfileId"] is None
    assert client.get(API + "threads/missing/posts").status_code == 404


@pytest.mark.usefixtures("courses")
def test_replies_locks_and_errors(
    client: TestClient, kc: FakeKeycloak, courses: Engine, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    url = API + "threads/m30-th-open/posts"
    sign_in(client, kc, **LEARNER)
    created = client.post(url, json={"parentPostId": "m30-po-1", "body": "  My answer  "}, headers=csrf(client))
    assert created.status_code == 201, created.text
    post = created.json()
    assert post["id"].startswith("dpo_") and post["authorProfileId"] == "rp-ls-rohan-learner"
    assert post["body"] == "My answer" and post["hidden"] is False and post["editedAt"] is None
    with courses.connect() as conn:
        stored_body = conn.scalar(text("SELECT body FROM discussion_posts WHERE id = :id"), {"id": post["id"]})
    assert isinstance(stored_body, str) and stored_body.startswith("v1:") and "My answer" not in stored_body
    cases: list[tuple[object, str]] = [
        ({"parentPostId": "m30-po-hid", "body": "x"}, "parentPostId"),  # hidden from learners
        ({"parentPostId": "missing", "body": "x"}, "parentPostId"),
        ({"parentPostId": None, "body": "   "}, "body"),
        ({"parentPostId": None, "body": "x" * 5001}, "body"),
        ({"parentPostId": None, "body": "x", "authorProfileId": "rp-ls-priya-staff"}, ""),
        ({"body": "x"}, "parentPostId"),
    ]
    for body, path in cases:
        res = client.post(url, json=body, headers=csrf(client))
        assert res.status_code == 400 and res.json()["error"]["details"][0]["path"] == path, (body, res.text)
    bad = client.post(url, content="{", headers={**csrf(client), "Content-Type": "application/json"})
    assert bad.status_code == 400 and bad.json()["error"]["details"][0]["path"] == ""
    locked = client.post(
        API + "threads/m30-th-lock/posts", json={"parentPostId": None, "body": "x"}, headers=csrf(client)
    )
    assert locked.status_code == 409 and locked.json()["error"]["details"][0]["path"] == "locked"
    hidden = {"parentPostId": None, "body": "x"}
    assert client.post(API + "threads/missing/posts", json=hidden, headers=csrf(client)).status_code == 404

    sign_in(client, kc, **TEACHER)  # a moderator may reply under a hidden post; the teaching profile is the author
    reply = client.post(url, json={"parentPostId": "m30-po-hid", "body": "Noted"}, headers=csrf(client))
    assert reply.status_code == 201 and reply.json()["authorProfileId"] == "rp-ls-arjun-staff"
    thread = client.get(API + f"course-spaces/{CLASS}/threads").json()["items"][1]
    assert thread["id"] == "m30-th-open" and thread["postCount"] == 4 and thread["lastPostAt"].endswith("Z")
    with courses.connect() as conn:
        audit = conn.execute(
            text("SELECT action, target_type, changes FROM audit_events WHERE target_id = :id"), {"id": post["id"]}
        ).one()
    assert audit.action == "m30.discussionPost.created" and audit.target_type == "discussionPost"
    assert audit.changes == [{"field": "parentPostId", "sensitive": False}, {"field": "body", "sensitive": True}]
    assert "My answer" not in caplog.text and "Noted" not in caplog.text


@pytest.mark.usefixtures("courses")
def test_replay_writes_once_even_after_the_key_expired(client: TestClient, kc: FakeKeycloak, courses: Engine) -> None:
    url = API + "threads/m30-th-open/posts"
    body = {"parentPostId": None, "body": "Offline reply"}
    sign_in(client, kc, **LEARNER)
    first = client.post(url, json=body, headers=csrf(client, "m30-key-1"))
    second = client.post(url, json=body, headers=csrf(client, "m30-key-1"))
    assert first.status_code == second.status_code == 201 and first.json() == second.json()
    assert first.json()["body"] == "Offline reply"
    with courses.connect() as conn:
        cached = conn.scalar(text("SELECT response::text FROM idempotency_keys WHERE key = 'm30-key-1'"))
    assert isinstance(cached, str) and "Offline reply" not in cached
    with courses.begin() as conn:  # past the 24 h guard window: the stored client id still answers
        conn.execute(text("DELETE FROM idempotency_keys WHERE key = 'm30-key-1'"))
    with courses.begin() as conn:
        conn.execute(text("UPDATE discussion_threads SET locked = true WHERE id = 'm30-th-open'"))
    late = client.post(url, json=body, headers=csrf(client, "m30-key-1"))
    assert late.status_code == 201 and late.json() == first.json()
    with courses.connect() as conn:
        count = conn.scalar(text("SELECT count(*) FROM discussion_posts WHERE client_id = 'm30-key-1'"))
        audits = conn.scalar(
            text("SELECT count(*) FROM audit_events WHERE target_id = :id"), {"id": first.json()["id"]}
        )
        posts = conn.scalar(text("SELECT post_count FROM discussion_threads WHERE id = 'm30-th-open'"))
    assert (count, audits, posts) == (1, 1, 3)


def test_posts_sealed_at_rest_and_no_sensitive_read_audit(
    client: TestClient, kc: FakeKeycloak, courses: Engine, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    spec = ENCRYPTED_COLUMNS[("discussion_posts", "body")]
    assert (spec.purpose, spec.field) == ("tenant_data", "discussion_posts.body")
    assert ("course_spaces", "summary") not in ENCRYPTED_COLUMNS
    with courses.connect() as conn:
        raw = conn.scalars(text("SELECT body FROM discussion_posts WHERE thread_id LIKE 'm30-%'")).all()
        assert len(raw) == 2 and all(v.startswith("v1:") for v in raw)
        assert all(WELCOME not in v and HIDDEN_BODY not in v for v in raw)
        before_audits = int(conn.scalar(text("SELECT count(*) FROM audit_events WHERE action LIKE 'm30.%'")) or 0)

    sign_in(client, kc, **TEACHER)
    assert [p["body"] for p in client.get(API + "threads/m30-th-open/posts").json()["items"]] == [WELCOME, HIDDEN_BODY]
    sign_in(client, kc, **LEARNER)
    assert [p["body"] for p in client.get(API + "threads/m30-th-open/posts").json()["items"]] == [WELCOME]
    with courses.connect() as conn:
        after_audits = int(conn.scalar(text("SELECT count(*) FROM audit_events WHERE action LIKE 'm30.%'")) or 0)
    assert after_audits == before_audits  # ordinary course work: no sensitive-read audit
    assert WELCOME not in caplog.text and HIDDEN_BODY not in caplog.text
    with pytest.raises(IntegrityError), courses.begin() as conn:
        conn.execute(text("UPDATE discussion_posts SET body = 'Plain fixture' WHERE id = 'm30-po-1'"))


def test_destroyed_key_blocks_post_reads_and_writes(client: TestClient, kc: FakeKeycloak, courses: Engine) -> None:
    url = API + "threads/m30-th-open/posts"
    sign_in(client, kc, **LEARNER)
    created = client.post(
        url, json={"parentPostId": None, "body": "SECRET_REPLAY"}, headers=csrf(client, "m30-key-del")
    )
    assert created.status_code == 201
    with courses.begin() as conn:
        conn.execute(text("DELETE FROM idempotency_keys WHERE key = 'm30-key-del'"))

    vault: FakeVault = cast(FastAPI, client.app).state.vault
    data_key = key_name("ten-ls", "tenant_data")
    asyncio.run(vault.destroy(data_key))
    cast(FastAPI, client.app).state.field_cipher.forget(data_key)

    for res in (
        client.get(url),
        client.post(url, json={"parentPostId": None, "body": "SECRET_REPLAY"}, headers=csrf(client, "m30-key-del")),
        client.post(url, json={"parentPostId": None, "body": "SECRET_NEW"}, headers=csrf(client, "m30-key-new")),
    ):
        assert res.status_code == 500 and res.json()["error"]["code"] == "internal"
        for plain in (WELCOME, "SECRET_REPLAY", "SECRET_NEW"):
            assert plain not in res.text


def test_seal_migration_refuses_discussion_post_plaintext(courses: Engine) -> None:
    migration = import_module("migrations.versions.0068_seal_courses_assignments")
    with courses.connect() as conn, conn.begin() as txn, Operations.context(MigrationContext.configure(conn)):
        migration.downgrade()
        with conn.begin_nested() as sp:
            conn.execute(text("UPDATE discussion_posts SET body = 'Plain fixture' WHERE id = 'm30-po-1'"))
            with (
                pytest.raises(DBAPIError, match=r"Plaintext in discussion_posts\.body.*nexus-seed --clear"),
                conn.begin_nested(),
            ):
                migration.upgrade()
            sp.rollback()
        txn.rollback()


def test_module_switch_precedes_body(client: TestClient, kc: FakeKeycloak, test_db: DbUrls) -> None:
    sign_in(client, kc, **TEACHER)
    engine = create_engine(test_db.owner_url)
    switch = text("UPDATE entitlements SET enabled = :on WHERE tenant_id = 'ten-ls' AND module_id = 'M30'")
    with engine.begin() as conn:
        conn.execute(switch, {"on": False})
    try:
        for res in (
            client.get(API + "course-spaces"),
            client.post(API + "threads/any/posts", content="{", headers=csrf(client)),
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
        for model in (CourseSpace, CourseModule, CourseItem, CourseProgress, DiscussionThread, DiscussionPost):
            name = str(model.__tablename__)
            table = Base.metadata.tables[name]
            columns = {
                c["name"]: (c["type"].compile(dialect=conn.dialect), c["nullable"]) for c in inspector.get_columns(name)
            }
            assert columns == {c.name: (str(c.type.compile(dialect=conn.dialect)), c.nullable) for c in table.columns}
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
            assert conn.scalar(text("SELECT policyname FROM pg_policies WHERE tablename = :n"), {"n": name}) == (
                "tenant_isolation"
            )
    engine.dispose()
