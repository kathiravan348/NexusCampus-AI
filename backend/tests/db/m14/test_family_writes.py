"""M14 access windows and restricted writes."""

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from tests.db.auth_fixtures import sign_in
from tests.db.m13.test_learner_records import guardian
from tests.db.m14 import test_families as base
from tests.fake_keycloak import FakeKeycloak

learner_rows = base.learner_rows
m13_vault = base.m13_vault
families = base.families
REL = "/api/v1/guardian-relationships"
PICK = "/api/v1/authorised-pickups"
HOUSE = "/api/v1/households"
PHONE = "+919000000073"
FIELDS = {
    "kind": "parent",
    "parentalResponsibility": True,
    "livesWithLearner": False,
    "contactPriority": 1,
    "pickupRight": "allowed",
    "courtOrderNote": None,
    "effectiveFrom": "2026-01-01",
    "effectiveTo": None,
}


@pytest.fixture
def clean(families: Engine) -> Iterator[Engine]:
    try:
        yield families
    finally:
        with families.begin() as conn:
            conn.execute(text("DELETE FROM court_restriction_ends WHERE relationship_id='m13-a'"))
            conn.execute(text("DELETE FROM households WHERE name='Family write test'"))
            conn.execute(text("DELETE FROM authorised_pickups WHERE phone=:phone"), {"phone": PHONE})
            for table, field in (
                ("guardian_relationships", "guardian_person_id"),
                ("guardian_links", "guardian_person_id"),
                ("role_profiles", "person_id"),
                ("people", "id"),
            ):
                conn.execute(
                    text(f"DELETE FROM {table} WHERE {field} IN (SELECT id FROM people WHERE phone=:phone)"),  # noqa: S608
                    {"phone": PHONE},
                )


def csrf(client: TestClient) -> dict[str, str]:
    return {CSRF_HEADER: client.cookies.get(CSRF_COOKIE) or ""}


def test_lift(client: TestClient, kc: FakeKeycloak, clean: Engine) -> None:
    sign_in(client, kc)
    headers = csrf(client)
    path = REL + "/m13-a"
    assert client.put(path, json=FIELDS, headers=headers).status_code == 409
    proof = {"proof": "Verified court document", "pickupRight": "not_allowed"}
    assert client.post(path + "/lift-restriction", json=proof, headers=headers).status_code == 200
    assert client.post(path + "/lift-restriction", json=proof, headers=headers).status_code == 409
    with clean.connect() as conn:
        note, sealed, mutable = conn.execute(
            text(
                "SELECT old_note,proof,has_table_privilege('nexus_app','court_restriction_ends',"
                "'UPDATE,DELETE,TRUNCATE') FROM court_restriction_ends WHERE relationship_id='m13-a'"
            )
        ).one()
        assert not mutable and note != base.NOTE and sealed != proof["proof"]


def test_create(client: TestClient, kc: FakeKeycloak, clean: Engine) -> None:
    sign_in(client, kc)
    headers = csrf(client)
    child = "m13-person"
    house = {
        "name": "Family write test",
        "address": None,
        "primaryLanguage": "en",
        "learnerPersonIds": [child],
        "guardianPersonIds": [],
    }
    assert (
        client.post(HOUSE, json={**house, "learnerPersonIds": [child, "missing"]}, headers=headers).status_code == 404
    )
    saved = client.post(HOUSE, json=house, headers=headers)
    assert saved.status_code == 201, saved.text
    assert client.put(HOUSE + "/" + saved.json()["id"], json=house, headers=headers).status_code == 200
    data = {
        **FIELDS,
        "learnerPersonId": child,
        "guardianPersonId": None,
        "newGuardian": {"legalName": "Test guardian", "phone": PHONE, "email": None},
        "courtOrderNote": base.NOTE,
        "pickupRight": "court_restricted",
    }
    assert (
        client.post(
            REL, json={**data, "guardianPersonId": "per-ls-priya", "newGuardian": None}, headers=headers
        ).status_code
        == 403
    )
    created = client.post(REL, json=data, headers=headers)
    assert created.status_code == 201, created.text
    assert client.post(REL, json=data, headers=headers).status_code == 409
    pickup = {
        "learnerPersonId": child,
        "name": "Test",
        "relationshipLabel": "Aunt",
        "phone": PHONE,
        "validFrom": "2026-01-01",
        "validTo": None,
    }
    assert client.post(PICK, json=pickup, headers=headers).status_code == 409

    def paper(kind: str) -> list[dict[str, str | None]]:
        reply = client.post("/api/v1/family-print", json={"learnerPersonId": child, "kind": kind}, headers=headers)
        assert reply.status_code == 200, reply.text
        assert "no-store" in reply.headers["cache-control"] and base.NOTE not in reply.text
        return list(reply.json()["rows"])

    assert PHONE not in str(paper("contacts"))
    with clean.connect() as conn:
        guardian_id = conn.scalar(text("SELECT id FROM people WHERE phone=:phone"), {"phone": PHONE})
    assert (
        client.post(
            REL,
            json={**FIELDS, "guardianPersonId": guardian_id, "learnerPersonId": child, "newGuardian": None},
            headers=headers,
        ).status_code
        == 409
    )
    path = REL + "/" + created.json()["id"]
    assert (
        client.post(
            path + "/lift-restriction", json={"proof": "Evidence", "pickupRight": "not_allowed"}, headers=headers
        ).status_code
        == 200
    )
    with clean.begin() as conn:
        conn.execute(text("DELETE FROM court_restriction_ends WHERE relationship_id=:id"), {"id": created.json()["id"]})
    added = client.post(PICK, json=pickup, headers=headers)
    assert added.status_code == 201, added.text
    assert PHONE in str(paper("contacts"))
    assert all(r["phone"] is None and r["name"] != "Test" for r in paper("cards"))
    with clean.begin() as conn:
        conn.execute(
            text("UPDATE authorised_pickups SET phone='+919999999991' WHERE id=:id"), {"id": added.json()["id"]}
        )
    try:
        assert {"name": "Test", "phone": None} in paper("cards")
    finally:
        with clean.begin() as conn:
            conn.execute(
                text("UPDATE authorised_pickups SET phone=:p WHERE id=:id"), {"id": added.json()["id"], "p": PHONE}
            )
    assert (
        client.put(PICK + "/" + added.json()["id"], json={"validTo": "2026-01-02"}, headers=headers).status_code == 200
    )


def test_scope(client: TestClient, kc: FakeKeycloak, clean: Engine) -> None:
    sign_in(client, kc)
    headers = csrf(client)
    assert client.put(REL + "/m13-rv", headers=headers, json=FIELDS).status_code == 404
    with clean.begin() as conn:
        kept = conn.execute(
            text(
                "SELECT a.id, a.scope_kind, a.scope_target_id FROM role_assignments a "
                "JOIN users u ON u.id=a.user_id WHERE u.person_id='per-ls-priya'"
            )
        ).all()
        conn.execute(
            text("UPDATE role_assignments SET scope_kind='campus',scope_target_id='other-campus' WHERE id=ANY(:ids)"),
            {"ids": [r.id for r in kept]},
        )
    try:
        payload = {"learnerPersonId": "m13-person", "kind": "cards"}
        assert client.post("/api/v1/family-print", json=payload, headers=headers).status_code == 404
        assert client.put(REL + "/m13-b", headers=headers, json=FIELDS).status_code == 404
    finally:
        with clean.begin() as conn:
            for row in kept:
                conn.execute(
                    text("UPDATE role_assignments SET scope_kind=:k,scope_target_id=:t WHERE id=:id"),
                    {"id": row.id, "k": row.scope_kind, "t": row.scope_target_id},
                )
    sign_in(client, kc, email="arjun.mehta@littlesteps.example.edu", sub="kc-arjun")
    assert client.put(REL + "/m13-b", headers=csrf(client), json=FIELDS).status_code == 403


@pytest.mark.parametrize("first,last", [("2000-01-01", "2000-01-02"), ("2099-01-01", None)])
def test_family_visibility(client: TestClient, kc: FakeKeycloak, clean: Engine, first: str, last: str | None) -> None:
    with clean.begin() as conn:
        conn.execute(
            text(
                "UPDATE guardian_relationships SET guardian_person_id="
                "(SELECT person_id FROM role_profiles WHERE id='rp-ls-sunita-guardian') WHERE id='m13-a'"
            )
        )
    guardian(client, kc, clean)
    assert client.get(HOUSE).json()["total"] == 1
    assert client.get("/api/v1/learners/m13-a").status_code == 200
    with clean.begin() as conn:
        child = conn.scalar(text("SELECT person_id FROM learners WHERE id='m13-a'"))
        conn.execute(
            text(
                "UPDATE guardian_relationships SET effective_from=:first,effective_to=:last "
                "WHERE learner_person_id=:child"
            ),
            {"child": child, "first": first, "last": last},
        )
    for path in (HOUSE, REL, PICK):
        assert client.get(path).status_code == 403
    assert client.get("/api/v1/learners/m13-a").status_code in (403, 404)


def test_dates(clean: Engine) -> None:
    with clean.begin() as conn:
        for start, end, expected in ((-2, -1, False), (1, 2, False), (0, 0, True)):
            conn.execute(
                text(
                    "UPDATE guardian_relationships SET effective_from="
                    "(now() AT TIME ZONE 'Asia/Kolkata')::date+:s,"
                    "effective_to=(now() AT TIME ZONE 'Asia/Kolkata')::date+:e WHERE id='m13-a'"
                ),
                {"s": start, "e": end},
            )
            assert (
                conn.scalar(
                    text(
                        "SELECT EXISTS(SELECT 1 FROM current_guardians JOIN guardian_relationships "
                        "USING(tenant_id,guardian_person_id,learner_person_id) WHERE id='m13-a')"
                    )
                )
                is expected
            )
