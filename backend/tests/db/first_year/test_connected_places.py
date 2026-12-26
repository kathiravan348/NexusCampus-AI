"""Transport, gate and trips show staff only the places of their own right (NEX-882)."""

from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, text

from tests.db.conftest import DbUrls
from tests.db.first_year.school import START, TODAY, Body, School, provision, set_up
from tests.db.first_year.test_care_places import now, places, write
from tests.db.first_year.test_places import reader
from tests.db.first_year.test_year import admit
from tests.fake_keycloak import FakeKeycloak

RIGHTS = ["m52.transport.read", "m52.transport.manage", "m52.boarding.record", "m60.visitor.read"]
RIGHTS += ["m60.visitor.manage", "m60.gate.record", "m60.pickup.verify", "m66.trips.read", "m66.trips.manage"]
LISTS: tuple[str, ...] = ("stop-assignments", "boarding-scans", "delay-alerts", "route-suggestions")
LISTS += (
    "visitor-passes",
    "gate-log",
    "gate-restrictions",
    "trips",
    "trip-consents",
    "trip-payments",
    "trip-ai-drafts",
)


def soon(hours: float) -> str:
    return (datetime.now(UTC) + timedelta(hours=hours)).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def bodies(ids: dict[str, str], learner: str, campus: str) -> dict[str, Body]:
    stops = [{"id": f"s-{campus[-8:]}-{n}", "name": f"Stop {n}", "order": n, "scheduledTime": f"0{7 + n}:00",
              "latitude": 10.0 + n, "longitude": 78.0} for n in (1, 2)]  # fmt: skip
    visitor: Body = {"campusId": campus, "visitorName": "Mr Guest", "kind": "guest", "purpose": "Talk"}
    entry: Body = {"campusId": campus, "gateId": "main", "at": now(), "direction": "in", "subjectKind": "vehicle"}
    trip: Body = {"campusId": campus, "title": "Museum", "leaderStaffProfileId": ids["head"]}
    plan: Body = {"departsAt": soon(48), "returnsAt": soon(54), "destination": "Museum", "costPerLearner": 500}
    plan |= {"itinerary": [{"at": soon(48), "place": "School", "activity": "Leave"}], "currency": "INR"}
    return {
        "transport-routes": {"campusId": campus, "code": f"R{uuid4().hex[:6].upper()}", "name": "Morning",
                             "direction": "to_campus", "active": True, "stops": stops},
        "visitor-passes": {**visitor, "expectedFrom": soon(1), "expectedTo": soon(2)},
        "gate-log": {**entry, "vehiclePlate": "TN 01 1234", "method": "manual", "clientId": str(uuid4())},
        "gate-restrictions": {"kind": "pickup_blocked", "subjectName": "A person", "learnerId": learner,
                              "note": "Court order", "activeFrom": str(TODAY), "activeTo": None},
        "trips": {"trip": {**trip, "staffStaffProfileIds": [], "learnerIds": [learner]},
                  "version": {**plan, "changeSummary": None}},
    }  # fmt: skip


def on_the_road(s: School, ids: dict[str, str], engine: Engine) -> dict[str, str]:
    """One of each record for learner a at the main campus, and one person who may enter nowhere."""
    made = {path: write(s, path, body, 201)["id"] for path, body in bodies(ids, ids["a"], ids["campus"]).items()}
    barred = {"kind": "deny_entry", "learnerId": None, "subjectName": "Barred"}
    write(s, "gate-restrictions", {**bodies(ids, "", "")["gate-restrictions"], **barred}, 201)
    stop = f"s-{ids['campus'][-8:]}-1"
    ride: Body = {"learnerId": ids["a"], "routeId": made["transport-routes"], "stopId": stop}
    made["stop-assignments"] = write(s, "stop-assignments", {**ride, "validFrom": str(START), "validTo": None}, 201)[
        "id"
    ]
    bus = write(s, "vehicles", {"plate": "TN 01 9999", "seats": 40, "kind": "bus", "trackerProvider": None,
                                "fitnessCertificateExpiresOn": None, "active": True}, 201)["id"]  # fmt: skip
    base = {"t": s.tenant, "r": made["transport-routes"], "v": bus, "d": TODAY, "at": datetime.now(UTC)}
    plan = s.items("trip-versions", tripId=made["trips"])[0]["id"]
    with engine.begin() as conn:
        for statement in (
            "INSERT INTO transport_trips (id, tenant_id, route_id, vehicle_id, date, status) "
            "VALUES ('trip-882', :t, :r, :v, :d, 'scheduled')",
            "INSERT INTO route_suggestions (id, tenant_id, route_id, kind, summary, reasons, decision, created_at) "
            "VALUES ('idea-882', :t, :r, 'reorder_stops', 'Swap', ARRAY['Shorter'], 'pending', :at)",
            "INSERT INTO trip_ai_drafts (id, tenant_id, trip_version_id, hazards, reasons, decision, created_at) "
            "SELECT 'draft-882', :t, :p, CAST(:h AS jsonb), ARRAY['Road'], 'pending', :at",
        ):
            conn.execute(text(statement), {**base, "p": plan, "h": HAZARD})
    write(s, "transport-trips/trip-882/status", tap("start"), 200)
    with engine.begin() as conn:
        conn.execute(text("INSERT INTO vehicle_positions (tenant_id, trip_id, vehicle_id, at, latitude, longitude) "
                          "VALUES (:t, 'trip-882', :v, :at, 11, 78)"), base)  # fmt: skip
    scan: Body = {"tripId": "trip-882", "learnerId": ids["a"], "stopId": stop, "event": "boarded", "method": "manual"}
    write(s, "boarding-scans", {**scan, "at": now(), "clientId": str(uuid4()), "deviceId": "bus"}, 201)
    write(s, "delay-alerts", {"tripId": "trip-882", "delayMinutes": 5, "message": "Traffic"}, 201)
    pay: Body = {"tripId": made["trips"], "learnerId": ids["a"], "method": "waived", "providerReference": None}
    write(s, "trip-payments", pay, 201)
    return made


HAZARD = '[{"hazard":"Road","likelihood":2,"severity":2,"controls":"Stay together"}]'


def tap(action: str) -> Body:
    return {"action": action, "at": now(), "clientId": str(uuid4()), "deviceId": "bus"}


def test_connected_records_follow_the_place(client: TestClient, kc: FakeKeycloak, test_db: DbUrls) -> None:
    provision(client, test_db, "k12")
    s = School(client, kc, "k12")
    s.enter("head")
    ids = set_up(s)
    admit(s, ids)
    engine = create_engine(test_db.owner_url)
    with engine.begin() as conn:
        enable = (
            "INSERT INTO entitlements (tenant_id, module_id, enabled, source) SELECT :t, m, true, 'plan' "
            "FROM unnest(ARRAY['M52','M60','M66']) m "
            "ON CONFLICT (tenant_id, module_id) DO UPDATE SET enabled = true"
        )
        conn.execute(text(enable), {"t": s.tenant})
    made = on_the_road(s, ids, engine)
    north = places(s, ids, *RIGHTS)
    role = next(row["id"] for row in s.items("roles") if set(row["permissions"]) == set(RIGHTS))
    reader(s, "parent", "campus", north, role)
    s.enter("parent")
    parent = client.get("/api/v1/me").json()["person"]["id"]
    s.enter("head")
    child = next(row["personId"] for row in s.items("learners") if row["id"] == ids["a"])
    link: Body = {"learnerPersonId": child, "guardianPersonId": parent, "newGuardian": None, "kind": "father"}
    link |= {"parentalResponsibility": True, "livesWithLearner": True, "contactPriority": 2, "effectiveTo": None}
    link |= {"pickupRight": "allowed", "courtOrderNote": None, "effectiveFrom": str(START)}
    s.post("guardian-relationships", link)

    def seen(who: str) -> dict[str, list[dict[str, Any]]]:
        s.enter(who)
        return {path: s.items(path) for path in LISTS}

    trip, visitor = f"trips/{made['trips']}", f"visitor-passes/{made['visitor-passes']}"
    end: Body = {"activeTo": str(TODAY)}
    changes: dict[str, tuple[str, Body | None]] = {
        f"transport-routes/{made['transport-routes']}": ("PATCH", bodies(ids, "", north)["transport-routes"]),
        "delay-alerts": ("POST", {"tripId": "trip-882", "delayMinutes": 5, "message": "Traffic"}),
        "transport-trips/trip-882/status": ("POST", {**tap("end"), "delayMinutes": 0}),
        f"stop-assignments/{made['stop-assignments']}/end": ("POST", None),
        "route-suggestions/idea-882/decide": ("POST", {"decision": "rejected"}),
        f"{visitor}/cancel": ("POST", None),
        f"gate-restrictions/{made['gate-restrictions']}/end": ("POST", end),
        trip: ("PATCH", bodies(ids, ids["a"], ids["campus"])["trips"]["trip"]),
        "trip-ai-drafts/draft-882/decide": ("POST", {"decision": "rejected"}),
        f"{trip}/status": ("POST", {"action": "cancel"}),
    }
    hidden: tuple[str, ...] = ("transport-trips/trip-882/positions", visitor, f"gate-log/{made['gate-log']}")
    hidden += (f"gate-restrictions/{made['gate-restrictions']}", f"{visitor}/badge")
    for who in ("north", "other"):
        rows = seen(who)
        assert [row["kind"] for row in rows.pop("gate-restrictions")] == ["deny_entry"], who
        assert not any(rows.values()), who
        for path in hidden:
            assert client.get(f"/api/v1/{path}").status_code == 404, f"{who} {path}"
        for path, key, value in (
            ("visitor-passes", "campusId", ids["campus"]),
            ("gate-log", "campusId", ids["campus"]),
            ("gate-restrictions", "learnerId", ids["a"]),
            ("trip-versions", "tripId", made["trips"]),
        ):
            assert client.get(f"/api/v1/{path}", params={key: value}).status_code == 404, f"{who} {path}"
        for path, (method, body) in changes.items():
            write(s, path, body, 404, method=method)
        for path, body in bodies(ids, ids["a"], ids["campus"]).items():
            write(s, path, body, 404, 422)
    # Nobody takes a learner of another campus on the own trip.
    s.enter("north")
    write(s, "trips", bodies(ids, ids["a"], north)["trips"], 404)

    # A parent also works at the other campus: of the own child they see what a parent sees.
    own = seen("parent")
    assert [row["learnerId"] for row in own["boarding-scans"]] == [ids["a"]] and len(own["stop-assignments"]) == 1
    assert not own["visitor-passes"] and not own["trips"] and not own["trip-ai-drafts"]  # the trip is still planned
    with engine.begin() as conn:
        second = "INSERT INTO trip_learners (tenant_id, trip_id, learner_id, position) VALUES (:t, :trip, :b, 1)"
        conn.execute(text(second), {"t": s.tenant, "trip": made["trips"], "b": ids["b"]})
        conn.execute(text("UPDATE trips SET status = 'open_for_consent' WHERE id = :trip"), {"trip": made["trips"]})
    (row,) = s.items("trips")
    assert row["learnerIds"] == [ids["a"]]
    assert client.get("/api/v1/risk-assessments", params={"tripId": made["trips"]}).status_code == 404

    rows = seen("main")
    assert all(len(rows[path]) == 1 for path in LISTS if path not in ("gate-restrictions", "trip-consents")), rows
    assert len(rows["gate-restrictions"]) == 2 and len(rows["trips"][0]["learnerIds"]) == 2
    for path in hidden[:-1]:
        assert client.get(f"/api/v1/{path}").status_code == 200, path
    changes.pop(f"transport-routes/{made['transport-routes']}")
    for path, (method, body) in changes.items():
        write(s, path, body, 200, 201, method=method)
    engine.dispose()
