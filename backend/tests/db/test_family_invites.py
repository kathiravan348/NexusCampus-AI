"""Account reuse and fail-closed checks for existing people (NEX-795)."""

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, text

from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.db.test_m02_api import csrf, kc_admin
from tests.fake_keycloak import FakeKeycloak

EMAIL = "family795@example.edu"
PATH = "/api/v1/users/invite"


@pytest.fixture
def record(test_db: DbUrls) -> Iterator[Engine]:
    engine = create_engine(test_db.owner_url)
    with engine.begin() as db:
        live = db.scalar(text("SELECT live_at FROM institutions WHERE id='ins-ls'"))
        db.execute(text("UPDATE institutions SET live_at=now() WHERE id='ins-ls'"))
        db.execute(
            text(
                "INSERT INTO people (id,tenant_id,legal_name,is_minor,email,retention_state) "
                "VALUES ('per-795','ten-ls','Test Person',false,:email,'active')"
            ),
            {"email": EMAIL},
        )
        db.execute(
            text(
                "INSERT INTO role_profiles (id,tenant_id,person_id,institution_id,campus_id,kind,"
                "effective_from,status) VALUES ('rp-795','ten-ls','per-795','ins-ls','cmp-ls-main',"
                "'guardian','2020-01-01','active')"
            )
        )
        db.execute(
            text(
                "INSERT INTO guardian_links (tenant_id,guardian_person_id,learner_person_id)"
                " VALUES ('ten-ls','per-795','per-ls-rohan')"
            )
        )
    try:
        yield engine
    finally:
        with engine.begin() as db:
            db.execute(text("UPDATE institutions SET live_at=:live WHERE id='ins-ls'"), {"live": live})
            db.execute(
                text("DELETE FROM role_assignments WHERE user_id IN (SELECT id FROM users WHERE person_id='per-795')")
            )
            db.execute(text("DELETE FROM users WHERE person_id='per-795'"))
            db.execute(text("DELETE FROM guardian_links WHERE guardian_person_id='per-795'"))
            db.execute(text("DELETE FROM role_profiles WHERE id='rp-795'"))
            db.execute(text("DELETE FROM people WHERE id='per-795'"))
        engine.dispose()


BODY = {
    "personId": "per-795",
    "legalName": "Test Person",
    "email": EMAIL,
    "roleId": "role-ls-guardian",
    "scope": {"kind": "own", "targetId": None},
}


@pytest.mark.parametrize("kind", ["guardian", "learner"])
def test_existing(client: TestClient, kc: FakeKeycloak, record: Engine, kind: str) -> None:
    sign_in(client, kc)
    if kind == "learner":
        with record.begin() as db:
            db.execute(text("DELETE FROM guardian_links WHERE guardian_person_id='per-795'"))
            db.execute(text("UPDATE role_profiles SET kind='learner' WHERE id='rp-795'"))
            db.execute(text("UPDATE people SET is_minor=true WHERE id='per-795'"))
    body = {**BODY, "roleId": f"role-ls-{kind}"}
    answer = client.post(PATH, json=body, headers=csrf(client))
    assert answer.status_code == 201, answer.text
    assert answer.json()["personId"] == "per-795"
    assert ("ten-ls", EMAIL) in kc_admin(client).invited
    assert client.post(PATH, json=body, headers=csrf(client)).status_code == 409
    with record.connect() as db:
        assert db.scalar(text("SELECT count(*) FROM people WHERE email=:email"), {"email": EMAIL}) == 1


def test_other_place(client: TestClient, kc: FakeKeycloak, record: Engine) -> None:
    sign_in(client, kc)
    with record.begin() as db:
        assignments = db.execute(
            text(
                "SELECT a.id,scope_kind,scope_target_id FROM role_assignments a "
                "JOIN users u ON u.id=a.user_id WHERE u.person_id='per-ls-priya'"
            )
        ).all()
        db.execute(
            text("UPDATE role_assignments SET scope_kind='campus',scope_target_id='cmp-ls-main' WHERE id=ANY(:ids)"),
            {"ids": [r.id for r in assignments]},
        )
        db.execute(text("UPDATE role_profiles SET campus_id=NULL WHERE id='rp-795'"))
    try:
        assert client.post(PATH, headers=csrf(client), json=BODY).status_code == 404
        assert ("ten-ls", EMAIL) not in kc_admin(client).invited
    finally:
        with record.begin() as db:
            for row in assignments:
                db.execute(
                    text("UPDATE role_assignments SET scope_kind=:k,scope_target_id=:t WHERE id=:id"),
                    {"id": row.id, "k": row.scope_kind, "t": row.scope_target_id},
                )


def test_refusals(client: TestClient, kc: FakeKeycloak, record: Engine) -> None:
    sign_in(client, kc)
    headers = csrf(client)
    for change, status in (
        ({"email": "elsewhere@example.edu"}, 400),
        ({"roleId": "role-ls-learner"}, 404),
        ({"personId": "per-rv-helen"}, 404),
    ):
        assert client.post(PATH, headers=headers, json={**BODY, **change}).status_code == status
    with record.begin() as db:
        db.execute(text("UPDATE institutions SET live_at=NULL WHERE id='ins-ls'"))
    assert client.post(PATH, headers=headers, json=BODY).status_code == 409
    with record.begin() as db:
        db.execute(text("UPDATE institutions SET live_at=now() WHERE id='ins-ls'"))
        db.execute(text("DELETE FROM guardian_links WHERE guardian_person_id='per-795'"))
    assert client.post(PATH, headers=headers, json=BODY).status_code == 404
    assert ("ten-ls", EMAIL) not in kc_admin(client).invited
