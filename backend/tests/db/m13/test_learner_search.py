"""Learners and people are found by words, filters and order, and only by those who may see them (NEX-890)."""

import logging
from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, text

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.db.m13 import test_learner_records as m13
from tests.fake_keycloak import FakeKeycloak

m13_vault = m13.m13_vault
URL = "/api/v1/learners"
PEOPLE = "/api/v1/people"
#: person, legal name, preferred name, number, status
ROWS = [
    ("a", "Zeenath Searchtest", None, "S890-3", "enrolled"),
    ("b", "Yazhini Searchtest", "Anbu Searchtest", "S890-1", "enrolled"),
    ("c", "Mu%kesh Searchtest", None, "S890-2", "graduated"),
]


@pytest.fixture
def school(test_db: DbUrls, m13_vault: object) -> Iterator[Engine]:
    engine = create_engine(test_db.owner_url)
    with engine.begin() as conn:
        for key, legal, preferred, number, status in ROWS:
            values = {"k": f"s890-{key}", "l": legal, "p": preferred, "n": number, "s": status}
            values["left"] = "2026-04-01" if status == "graduated" else None
            conn.execute(
                text(
                    "INSERT INTO people (id, tenant_id, legal_name, preferred_name, is_minor, email, retention_state) "
                    "VALUES (:k, 'ten-ls', :l, :p, true, 'hidden890@family.test', 'active')"
                ),
                values,
            )
            conn.execute(
                text(
                    "INSERT INTO role_profiles (id, tenant_id, person_id, institution_id, kind, effective_from, status)"
                    " VALUES (:k, 'ten-ls', :k, 'ins-ls', 'learner', '2025-06-01', 'active')"
                ),
                values,
            )
            conn.execute(
                text(
                    "INSERT INTO learners (id, tenant_id, institution_id, person_id, role_profile_id, learner_number, "
                    "status, admission_date, left_on, retention_state, custom_fields) VALUES (:k, 'ten-ls', 'ins-ls', "
                    ":k, :k, :n, :s, '2025-06-01', CAST(:left AS date), 'active', "
                    "'{}')"
                ),
                values,
            )
        conn.execute(
            text(
                "INSERT INTO programs (id, tenant_id, institution_id, code, name, kind, active) VALUES "
                "('s890-pr', 'ten-ls', 'ins-ls', 'S890', 'Program', 'course', true)"
            )
        )
        conn.execute(
            text(
                "INSERT INTO class_groups (id, tenant_id, institution_id, academic_year_id, program_id, kind, code, "
                "name) VALUES ('s890-cg', 'ten-ls', 'ins-ls', 'cal-ls-2026', 's890-pr', 'group', 'S890', 'G')"
            )
        )
        conn.execute(
            text(
                "INSERT INTO enrolments (id, tenant_id, learner_id, academic_year_id, program_id, class_group_id, "
                "status, effective_from, effective_to) VALUES "
                "('s890-a', 'ten-ls', 's890-a', 'cal-ls-2026', 's890-pr', 's890-cg', 'active', '2026-06-01', NULL), "
                "('s890-b', 'ten-ls', 's890-b', 'cal-ls-2026', 's890-pr', 's890-cg', 'withdrawn', '2026-06-01', "
                "'2026-06-02')"
            )
        )
    yield engine
    with engine.begin() as conn:
        for table in ("enrolments", "class_groups", "programs", "learners", "role_profiles", "people"):
            conn.execute(text(f"DELETE FROM {table} WHERE id LIKE 's890-%'"))  # noqa: S608
        conn.execute(text("UPDATE tenants SET frozen_at = NULL WHERE id = 'ten-ls'"))
    engine.dispose()


def _find(client: TestClient, url: str, **body: Any) -> list[str]:
    answer = client.post(f"{url}/search", json=body, headers={CSRF_HEADER: client.cookies[CSRF_COOKIE]})
    assert answer.status_code == 200, answer.text
    page = answer.json()
    assert page["total"] >= len(page["items"])
    return [row["id"] for row in page["items"]]


def test_words_filters_and_order(school: Engine, client: TestClient, kc: FakeKeycloak) -> None:
    sign_in(client, kc)
    assert _find(client, URL, search="searchtest", sort="name") == ["s890-b", "s890-c", "s890-a"]
    assert _find(client, URL, search="searchtest", sort="-number") == ["s890-a", "s890-c", "s890-b"]
    assert _find(client, URL, search="SEARCHTEST zeen") == ["s890-a"]
    assert _find(client, URL, search="yazhini") == ["s890-b"]
    assert _find(client, URL, search="s890-2") == ["s890-c"]
    assert _find(client, URL, search="u%k") == ["s890-c"]
    assert _find(client, URL, search="u_k") == []
    assert _find(client, URL, search="searchtest", status="graduated") == ["s890-c"]
    assert _find(client, URL, search="searchtest", sort="name", page=2, pageSize=2) == ["s890-a"]
    assert _find(client, PEOPLE, search="searchtest", kind="learner", sort="-name") == ["s890-a", "s890-c", "s890-b"]
    assert _find(client, PEOPLE, search="hidden890") == []
    ids = client.get(URL, params={"ids": "s890-b,s890-a,nobody", "sort": "number"}).json()
    assert [row["id"] for row in ids["items"]] == ["s890-b", "s890-a"]
    assert client.get(URL, params={"personIds": "s890-c"}).json()["total"] == 1
    by_profile = client.get(URL, params={"roleProfileIds": "s890-c,nobody", "institutionId": "ins-ls"}).json()
    assert [row["id"] for row in by_profile["items"]] == ["s890-c"]
    assert client.get(URL, params={"institutionId": "ins-rv"}).json()["total"] == 0
    assert client.get(PEOPLE, params={"ids": "s890-c"}).json()["total"] == 1


@pytest.mark.parametrize(
    "query",
    [
        "status=gone",
        "sort=email",
        "ids=" + ",".join(f"x{n}" for n in range(101)),
        "ids=,",
        "roleProfileIds=,",
        "page=0",
    ],
)
def test_wrong_filters_answer_400(client: TestClient, kc: FakeKeycloak, query: str) -> None:
    sign_in(client, kc)
    assert client.get(f"{URL}?{query}").status_code == 400


def test_a_class_finds_only_who_is_in_it_now(school: Engine, client: TestClient, kc: FakeKeycloak) -> None:
    sign_in(client, kc)
    assert client.get(URL, params={"classGroupId": "no-such-class"}).json()["total"] == 0
    here = client.get(URL, params={"classGroupId": "s890-cg"}).json()
    assert [row["id"] for row in here["items"]] == ["s890-a"]


def test_a_name_that_may_not_be_read_is_not_found(school: Engine, client: TestClient, kc: FakeKeycloak) -> None:
    sign_in(client, kc)
    with school.begin() as conn:
        held = (
            conn.execute(
                text(
                    "DELETE FROM role_permissions WHERE tenant_id = 'ten-ls' "
                    "AND permission_code = 'm02.user.read' RETURNING role_id"
                )
            )
            .scalars()
            .all()
        )
    try:
        assert _find(client, URL, search="zeenath") == []
        assert _find(client, URL, search="s890-3") == ["s890-a"]
        # Without names the order falls back to the ids.
        assert _find(client, URL, search="s890", sort="-name") == ["s890-a", "s890-b", "s890-c"]
        assert _find(client, PEOPLE, search="searchtest") == []
    finally:
        with school.begin() as conn:
            for role in held:
                conn.execute(
                    text(
                        "INSERT INTO role_permissions (role_id, permission_code, tenant_id) "
                        "VALUES (:r, 'm02.user.read', 'ten-ls')"
                    ),
                    {"r": role},
                )


USERS = "/api/v1/users"


@pytest.fixture
def accounts(school: Engine) -> Iterator[Engine]:
    with school.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO users (id, tenant_id, person_id, email, status, mfa_enabled, passkey_count, sso_only, "
                "last_sign_in_at) VALUES "
                "('s890-a', 'ten-ls', 's890-a', 'first@s890.test', 'active', false, 0, false, '2026-05-01T00:00:00Z'), "
                "('s890-b', 'ten-ls', 's890-b', 'second@s890.test', 'invited', false, 0, false, NULL), "
                "('s890-c', 'ten-ls', 's890-c', 'third@s890.test', 'active', false, 0, false, '2026-06-01T00:00:00Z')"
            )
        )
    yield school
    with school.begin() as conn:
        conn.execute(text("DELETE FROM users WHERE id LIKE 's890-%'"))


def test_accounts_by_words_filters_and_order(accounts: Engine, client: TestClient, kc: FakeKeycloak) -> None:
    """NEX-893"""
    sign_in(client, kc)
    assert _find(client, USERS, search="searchtest", sort="name") == ["s890-b", "s890-c", "s890-a"]
    assert _find(client, USERS, search="searchtest", sort="-lastSignIn") == ["s890-c", "s890-a", "s890-b"]
    assert _find(client, USERS, search="searchtest", sort="lastSignIn") == ["s890-a", "s890-c", "s890-b"]
    assert _find(client, USERS, search="second@s890") == ["s890-b"]
    assert _find(client, USERS, search="searchtest", status="invited") == ["s890-b"]
    by_id = client.get(USERS, params={"ids": "s890-c,nobody", "sort": "name"}).json()
    assert [row["id"] for row in by_id["items"]] == ["s890-c"]
    for wrong in ("status=gone", "sort=email", "ids=,"):
        assert client.get(f"{USERS}?{wrong}").status_code == 400
    everyone = client.get("/api/v1/role-assignments").json()
    somebody = everyone["items"][0]["userId"]
    only = client.get("/api/v1/role-assignments", params={"userIds": f"{somebody},nobody"}).json()
    assert only["total"] == sum(row["userId"] == somebody for row in everyone["items"])
    assert {row["userId"] for row in only["items"]} == {somebody}
    assert client.get("/api/v1/role-assignments?userIds=,").status_code == 400


def test_searching_needs_the_token_and_works_while_frozen(
    school: Engine, client: TestClient, kc: FakeKeycloak, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    assert client.post(f"{URL}/search", json={"search": "zeenath"}).status_code == 401
    sign_in(client, kc)
    assert client.post(f"{URL}/search", json={"search": "zeenath"}).status_code == 403
    with school.begin() as conn:
        conn.execute(text("UPDATE tenants SET frozen_at = now() WHERE id = 'ten-ls'"))
    assert _find(client, URL, search="zeenath") == ["s890-a"]
    assert _find(client, PEOPLE, search="zeenath") == ["s890-a"]
    token = {CSRF_HEADER: client.cookies[CSRF_COOKIE]}
    assert client.post(URL, json={}, headers=token).status_code == 423
    assert "zeenath" not in caplog.text.lower()
