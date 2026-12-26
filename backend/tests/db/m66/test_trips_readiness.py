"""M66 trip readiness: each open safety item blocks confirm and start, money never does (NEX-837)."""

from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import Connection, Engine, text

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from tests.db.auth_fixtures import sign_in
from tests.db.m52 import manager, post
from tests.db.m60 import API, GUARDIAN, TENANT_A, tenant_ids
from tests.db.m64 import activities_db as activities_db
from tests.db.m66 import minor_participant as minor_participant
from tests.db.m66 import record_consent, trip_input, version_input
from tests.db.m66 import trips_db as trips_db
from tests.db.m66.test_trips_groups import ensure_second_learner
from tests.db.m66.test_trips_journey import iso, sample_plan, sign_as
from tests.db.m66.test_trips_writes import clear_departure
from tests.fake_keycloak import FakeKeycloak

HAZARD = {"hazard": "Road", "likelihood": 2, "severity": 3, "controls": "Pairs"}


def link(conn: Connection, row_id: str, guardian: str, learner: str) -> None:
    conn.execute(
        text("""
            INSERT INTO guardian_relationships
                (id, tenant_id, guardian_person_id, learner_person_id, kind, parental_responsibility,
                 lives_with_learner, contact_priority, pickup_right, effective_from)
            SELECT :id, tenant_id, :guardian, person_id, 'parent', true, true, 1, 'allowed', '2000-01-01'
            FROM learners WHERE id=:learner
        """),
        {"id": f"m66-consent-{row_id}", "guardian": guardian, "learner": learner},
    )


def decide(conn: Connection, trip: str, learner: str, signer: str, decision: str, version: int = 1) -> None:
    conn.execute(
        text("""
            INSERT INTO trip_consents (id, tenant_id, trip_id, trip_version, learner_id, guardian_person_id,
                decision, medical_note_shared, at, signature_method)
            VALUES (:id, :t, :trip, :v, :l, :g, :d, false, clock_timestamp(), 'portal_click')
        """),
        {"id": str(uuid4()), "t": TENANT_A, "trip": trip, "v": version, "l": learner, "g": signer, "d": decision},
    )


def person_of(conn: Connection, learner: str) -> str:
    return str(conn.scalar(text("SELECT person_id FROM learners WHERE id=:l"), {"l": learner}))


def approve_risk(client: TestClient, trip_id: str) -> None:
    risk = post(client, "risk-assessments", {"tripId": trip_id, "hazards": [HAZARD]}, 201)
    post(client, f"risk-assessments/{risk['id']}/approve", {}, 200)


def readiness(client: TestClient, trip_id: str) -> dict[str, Any]:
    response = client.get(API + f"trips/{trip_id}/readiness")
    assert response.status_code == 200, response.text
    result: dict[str, Any] = response.json()
    return result


def open_safety(view: dict[str, Any]) -> list[str]:
    return [item["code"] for item in view["items"] if item["safety"] and item["state"] == "open"]


def item(view: dict[str, Any], code: str) -> dict[str, Any]:
    return next(i for i in view["items"] if i["code"] == code)


def refused(client: TestClient, trip_id: str, action: str) -> list[str]:
    body: Any = post(client, f"trips/{trip_id}/status", {"action": action}, 409)
    return [d["path"] for d in body["error"].get("details") or []]


def test_each_safety_item_blocks_and_money_does_not(
    client: TestClient, kc: FakeKeycloak, trips_db: Engine, minor_participant: None
) -> None:
    manager(client, kc)
    with trips_db.begin() as conn:
        ids = tenant_ids(conn, TENANT_A)
        minor, adult = ids["learner"], ensure_second_learner(conn)
        adult_person = person_of(conn, adult)
        was_minor = conn.scalar(text("SELECT is_minor FROM people WHERE id=:p"), {"p": adult_person})
        conn.execute(text("UPDATE people SET is_minor=false WHERE id=:p"), {"p": adult_person})
        conn.execute(
            text("DELETE FROM guardian_relationships WHERE learner_person_id=:p AND id LIKE 'm66-%'"),
            {"p": person_of(conn, minor)},
        )
        mother = str(conn.scalar(text("SELECT person_id FROM users WHERE email=:e"), {"e": GUARDIAN["email"]}))
        father = str(
            conn.scalar(
                text("SELECT min(id) FROM people WHERE tenant_id=:t AND id NOT IN (:a, :b, :c) AND NOT is_minor"),
                {"t": TENANT_A, "a": mother, "b": adult_person, "c": person_of(conn, minor)},
            )
        )
        link(conn, "mother", mother, minor)
        link(conn, "father", father, minor)
        link(conn, "adult", mother, adult)
        staff2 = conn.execute(
            text("SELECT u.id, u.email FROM users u JOIN role_profiles rp ON rp.person_id=u.person_id WHERE rp.id=:rp"),
            {"rp": ids["staff2"]},
        ).one()
    try:
        body = {**trip_input(ids), "staffStaffProfileIds": [ids["staff2"]], "learnerIds": [minor, adult]}
        trip_id = str(post(client, "trips", {"trip": body, "version": version_input()}, 201)["id"])
        assert open_safety(readiness(client, trip_id)) == ["risk_approval", "consent"]
        approve_risk(client, trip_id)
        post(client, f"trips/{trip_id}/status", {"action": "open_consent"}, 200)

        # A refusal by one of two guardians is a no, and a family's yes is not the adult learner's own.
        with trips_db.begin() as conn:
            decide(conn, trip_id, minor, mother, "given")
            decide(conn, trip_id, minor, father, "refused")
            decide(conn, trip_id, adult, mother, "given")
        view = readiness(client, trip_id)
        assert view["ready"] is False and open_safety(view) == ["consent"]
        assert {p["refId"] for p in item(view, "consent")["people"]} == {minor, adult}
        assert {(p["learnerId"], p["state"]) for p in view["consentVersions"][0]["waiting"]} == {
            (minor, "refused"),
            (adult, "missing"),
        }
        assert refused(client, trip_id, "confirm") == ["consent"]
        with trips_db.begin() as conn:
            decide(conn, trip_id, minor, father, "given")
            decide(conn, trip_id, adult, adult_person, "given")
        assert readiness(client, trip_id)["ready"] is True

        # A leader or staff member who is not active on the dates.
        with trips_db.begin() as conn:
            conn.execute(text("UPDATE role_profiles SET status='suspended' WHERE id=:id"), {"id": ids["staff2"]})
        view = readiness(client, trip_id)
        assert [p["refId"] for p in item(view, "staff_active")["people"]] == [ids["staff2"]]
        assert refused(client, trip_id, "confirm") == ["staff_active"]
        with trips_db.begin() as conn:
            conn.execute(text("UPDATE role_profiles SET status='active' WHERE id=:id"), {"id": ids["staff2"]})
        post(client, f"trips/{trip_id}/status", {"action": "confirm"}, 200)

        # A yes taken back after the trip was confirmed opens the item again.
        plan = post(client, f"trips/{trip_id}/journey/plan", sample_plan(1), 200)
        clear_departure(client, plan)
        with trips_db.begin() as conn:
            decide(conn, trip_id, minor, father, "withdrawn")
        assert refused(client, trip_id, "start") == ["consent"]
        with trips_db.begin() as conn:
            decide(conn, trip_id, minor, father, "given")

        # Only the money is open: the manager sees whose, trip staff see only that it is.
        waive = {"tripId": trip_id, "learnerId": adult, "method": "waived", "providerReference": None}
        post(client, "trip-payments", waive, 201)
        cost = item(readiness(client, trip_id), "cost")
        assert (cost["state"], cost["safety"], cost["openCount"], cost["waivedCount"]) == ("open", False, 1, 1)
        assert [p["refId"] for p in cost["people"]] == [minor]
        sign_as(client, kc, tenant=TENANT_A, email=staff2.email, sub=f"kc-{staff2.id}")
        cost = item(readiness(client, trip_id), "cost")
        assert (cost["state"], cost["openCount"], cost["people"], cost["waivedCount"]) == ("open", None, [], None)

        sign_in(client, kc, **GUARDIAN)
        client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
        assert client.get(API + f"trips/{trip_id}/readiness").status_code == 404

        manager(client, kc)
        post(client, f"trips/{trip_id}/status", {"action": "start"}, 200)
    finally:
        with trips_db.begin() as conn:
            conn.execute(text("UPDATE people SET is_minor=:m WHERE id=:p"), {"m": was_minor, "p": adult_person})
            conn.execute(text("UPDATE role_profiles SET status='active' WHERE id=:id"), {"id": ids["staff2"]})


def test_a_new_version_asks_again_and_a_learner_without_consent_stays_behind(
    client: TestClient, kc: FakeKeycloak, trips_db: Engine
) -> None:
    manager(client, kc)
    with trips_db.begin() as conn:
        ids = tenant_ids(conn, TENANT_A)
        other = ensure_second_learner(conn)
    body = {**trip_input(ids), "learnerIds": [ids["learner"], other]}
    trip_id = str(post(client, "trips", {"trip": body, "version": version_input()}, 201)["id"])
    approve_risk(client, trip_id)
    post(client, f"trips/{trip_id}/status", {"action": "open_consent"}, 200)
    record_consent(trips_db, trip_id)
    post(client, f"trips/{trip_id}/status", {"action": "confirm"}, 200)

    changed = {**version_input(), "destination": "Science park", "changeSummary": "New place"}
    post(client, f"trips/{trip_id}/versions", changed, 201)
    view = readiness(client, trip_id)
    assert (view["tripVersion"], view["tripStatus"]) == (2, "open_for_consent")
    assert open_safety(view) == ["risk_approval", "consent"]
    assert [(v["version"], v["givenCount"], len(v["waiting"])) for v in view["consentVersions"]] == [
        (2, 0, 2),
        (1, 2, 0),
    ]
    assert refused(client, trip_id, "confirm") == ["risk_approval", "consent"]
    approve_risk(client, trip_id)

    # The family of one learner says yes to the new plan; the other learner is recorded as not travelling.
    record_consent(trips_db, trip_id)
    with trips_db.begin() as conn:
        signer = str(
            conn.scalar(
                text(
                    "SELECT guardian_person_id FROM trip_consents "
                    "WHERE trip_id=:t AND trip_version=2 AND learner_id=:l LIMIT 1"
                ),
                {"t": trip_id, "l": other},
            )
        )
        decide(conn, trip_id, other, signer, "refused", version=2)
    assert refused(client, trip_id, "confirm") == ["consent"]
    plan: Any = post(client, f"trips/{trip_id}/journey/plan", sample_plan(2), 200)
    move = {
        "tripId": trip_id,
        "tripVersion": 2,
        "checkpointId": plan["checkpoints"][0]["id"],
        "personKind": "learner",
        "personRefId": other,
        "kind": "not_travelling",
        "recordedAt": iso(datetime.now(UTC) - timedelta(seconds=2)),
        "clientId": str(uuid4()),
        "deviceId": "dev-1",
    }
    # Nobody can join, or be handed over, before the trip is confirmed.
    early = {**move, "kind": "joined", "clientId": str(uuid4())}
    assert client.post(API + "trip-movements", json=early).status_code == 409
    post(client, "trip-movements", move, 201)
    assert readiness(client, trip_id)["ready"] is True
    post(client, f"trips/{trip_id}/status", {"action": "confirm"}, 200)
