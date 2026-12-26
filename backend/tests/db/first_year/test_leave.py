"""Learner leave (NEX-884, D345): who asks, who decides, at which place, and what the roll call shows."""

from datetime import timedelta
from typing import Any

from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, text

from tests.db.conftest import DbUrls
from tests.db.first_year.school import START, TODAY, Body, School, provision, set_up
from tests.db.first_year.test_places import reader
from tests.db.first_year.test_year import admit
from tests.fake_keycloak import FakeKeycloak

REASON = "Wedding of an aunt"
DECIDE = ["m17.leave.decide", "m17.attendance.read"]


def leave(learner: str, first: int, last: int, reason: str = REASON) -> Body:
    days = {"from": str(TODAY + timedelta(days=first)), "to": str(TODAY + timedelta(days=last))}
    return {"learnerId": learner, **days, "reason": reason}


def accounts(s: School, ids: dict[str, str], engine: Engine) -> str:
    """Leela, guardian of learner a, and Bina, learner b under age; answers Leela's person id."""
    with engine.begin() as conn:
        conn.execute(text("UPDATE institutions SET live_at = now() WHERE id = :i"), {"i": s.id})
        conn.execute(
            text("UPDATE people SET email = :e WHERE id = (SELECT person_id FROM learners WHERE id = :b)"),
            {"b": ids["b"], "e": s.mail("bina")},
        )
    roles = {row["name"]: row["id"] for row in s.items("roles") if row["system"]}
    guardian = str(s.items("guardian-relationships")[0]["guardianPersonId"])
    bina = next(row["personId"] for row in s.items("learners") if row["id"] == ids["b"])
    for person_id, name, mail, role in (
        (guardian, "Leela Das", "leela", "Guardian"),
        (bina, "Bina Roy", "bina", "Learner"),
    ):
        own = {"scope": {"kind": "own", "targetId": None}, "staffProfile": None, "roleId": roles[role]}
        s.post("users/invite", {"personId": person_id, "legalName": name, "email": s.mail(mail), **own})
    return guardian


def ids_of(s: School, **params: Any) -> list[str]:
    return [row["id"] for row in s.items("leave-requests", **params)]


def test_learner_leave(client: TestClient, kc: FakeKeycloak, test_db: DbUrls) -> None:
    provision(client, test_db, "k12")
    s = School(client, kc, "k12")
    s.enter("head")
    ids = set_up(s)
    admit(s, ids)
    address = {"line1": "2 North Road", "city": "Chennai", "countryCode": "IN"}
    campus = {"institutionId": s.id, "code": "NORTH", "name": "North", "timeZone": None, "address": address}
    north = s.post("campuses", campus)["id"]
    kinds = ["institution", "campus"]
    role = s.post("roles", {"name": "Leave desk", "permissions": DECIDE, "allowedScopeKinds": kinds})["id"]
    reader(s, "main", "campus", ids["campus"], role)
    reader(s, "north", "campus", north, role)
    engine = create_engine(test_db.owner_url)
    try:
        leela = accounts(s, ids, engine)
        s.post("leave-requests", leave(ids["a"], 0, 0), 403)  # staff do not ask here

        s.enter("bina")
        s.post("leave-requests", leave(ids["b"], 0, 0), 403)  # under age
        s.post("leave-requests", leave(ids["a"], 0, 0), 404)

        s.enter("leela")
        s.post("leave-requests", leave(ids["b"], 0, 0), 404)
        for wrong in (leave(ids["a"], 2, 1), leave(ids["a"], -8, 0), leave(ids["a"], 367, 367), leave(ids["a"], 0, 60)):
            s.post("leave-requests", wrong, 400)
        s.post("leave-requests", leave(ids["a"], 0, 0, " "), 400)
        first = s.post("leave-requests", leave(ids["a"], 0, 1))
        assert first["status"] == "pending" and first["reason"] == REASON
        assert first["requestedByPersonId"] == leela
        s.post("leave-requests", leave(ids["a"], 1, 3), 409)  # the same day twice
        second = s.post("leave-requests", leave(ids["a"], 2, 3))["id"]
        third = s.post("leave-requests", leave(ids["a"], 10, 10))["id"]
        assert s.post(f"leave-requests/{second}/cancel", None, 200)["status"] == "cancelled"
        s.post(f"leave-requests/{second}/cancel", None, 409)
        s.post(f"leave-requests/{first['id']}/decision", {"decision": "approved"}, 403)
        assert ids_of(s, waiting=True) == [first["id"], third] and ids_of(s, waiting=False) == [second]

        s.enter("bina")
        s.post(f"leave-requests/{first['id']}/cancel", None, 404)
        s.enter("teacher")
        assert client.get("/api/v1/leave-requests").status_code == 403
        s.enter("north")
        assert ids_of(s) == []
        s.post(f"leave-requests/{first['id']}/decision", {"decision": "approved"}, 404)

        s.enter("main")
        assert ids_of(s, waiting=True) == [first["id"], third]
        s.post(f"leave-requests/{first['id']}/decision", {"decision": "pending"}, 400)
        s.post(f"leave-requests/{first['id']}/cancel", None, 403)  # staff
        done = s.post(f"leave-requests/{first['id']}/decision", {"decision": "approved"}, 200)
        assert done["status"] == "approved" and done["decidedByStaffProfileId"] and done["decidedAt"]
        s.post(f"leave-requests/{first['id']}/decision", {"decision": "rejected"}, 409)

        # The same person becomes a guardian of the learner and may not decide any more.
        person = client.get("/api/v1/me").json()["person"]["id"]
        s.enter("head")
        learner = next(row["personId"] for row in s.items("learners") if row["id"] == ids["a"])
        link: Body = {"learnerPersonId": learner, "guardianPersonId": person, "newGuardian": None, "kind": "father"}
        link |= {"parentalResponsibility": True, "livesWithLearner": True, "contactPriority": 2}
        link |= {"pickupRight": "allowed", "courtOrderNote": None, "effectiveFrom": str(START), "effectiveTo": None}
        s.post("guardian-relationships", link)
        s.enter("main")
        s.post(f"leave-requests/{third}/decision", {"decision": "approved"}, 403)
        s.enter("head")

        # The roll call hints at the approved leave on its days only, and marks nobody.
        body: Body = {"classGroupId": ids["class"], "date": str(TODAY), "timetableSlotId": None}
        session = s.post("attendance-sessions", body)["id"]
        away = s.items(f"attendance-sessions/{session}/days-away")
        assert away == [{"learnerId": ids["a"], "suggestedStatus": "on_leave"}]
        assert s.items(f"attendance-sessions/{session}/marks") == []

        with engine.connect() as conn:
            stored = conn.scalars(text("SELECT reason FROM leave_requests")).all()
            assert all(value.startswith("v1:") and REASON not in value for value in stored)
            logs = str(conn.execute(text("SELECT * FROM audit_events WHERE target_type = 'leaveRequest'")).all())
            assert "m17.leaveRequest.approved" in logs and REASON not in logs
            told = conn.scalars(
                text("SELECT payload FROM domain_events_outbox WHERE event_type = 'm17.leave.decided'")
            ).all()
        assert [(row["recipientPersonIds"], row["values"]) for row in told] == [([leela], {})]
    finally:
        engine.dispose()
