"""M66 long journeys, driving rules, driver overlap checks, hired buses and driver sheets (NEX-835)."""

from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from nexus.agent.tenant_export import ENCRYPTED_COLUMNS
from tests.db.auth_fixtures import PRIYA, sign_in
from tests.db.m52 import key, manager, post
from tests.db.m60 import API, GUARDIAN, TENANT_A, tenant_ids
from tests.db.m64 import activities_db as activities_db
from tests.db.m66 import record_consent, school_vehicles, trip_input, version_input
from tests.db.m66 import trips_db as trips_db
from tests.db.m66.test_trips_journey import iso, jpost
from tests.fake_keycloak import FakeKeycloak

Row = dict[str, Any]


def _make_confirmed_trip(client: TestClient, ids: dict[str, str], *, departs: str, returns: str, db: Engine) -> str:
    trip = jpost(
        client,
        "trips",
        {
            "trip": {**trip_input(ids), "staffStaffProfileIds": [ids["staff2"]]},
            "version": {**version_input(), "departsAt": departs, "returnsAt": returns},
        },
        201,
    )
    trip_id = str(trip["id"])
    risk = jpost(
        client,
        "risk-assessments",
        {
            "tripId": trip_id,
            "hazards": [{"hazard": "Highway travel", "likelihood": 2, "severity": 3, "controls": "Rest stops"}],
        },
        201,
    )
    post(client, f"risk-assessments/{risk['id']}/approve", {}, 200)
    post(client, f"trips/{trip_id}/status", {"action": "open_consent"}, 200)
    record_consent(db, trip_id)
    learner_room = {"stayPlace": "Lodge", "label": "Room 1", "beds": 2, "occupantKind": "learner"}
    nights = [f"2026-12-{day}" for day in range(int(departs[8:10]), int(returns[8:10]) + 1)]
    for last in (len(nights) - 1, len(nights)):
        # The last night depends on the local return date.
        duties = [{"night": night, "staffProfileIds": [ids["staff1"]]} for night in nights[:last]]
        body = {"tripVersion": 1, "rooms": [learner_room], "duties": duties}
        stays = client.post(API + f"trips/{trip_id}/stays/plan", json=body, headers=key())
        if stays.status_code == 200 and not stays.json()["nightsWithoutDuty"]:
            break
    room = {"tripVersion": 1, "personKind": "learner", "personRefId": ids["learner"], "fromNight": nights[0]}
    post(client, f"trips/{trip_id}/room-placements", {**room, "roomId": stays.json()["rooms"][0]["id"]}, 201)
    post(client, f"trips/{trip_id}/status", {"action": "confirm"}, 200)
    return trip_id


def test_long_journey_hired_papers_driving_rules_overlap_sealing_and_sheet(
    client: TestClient, kc: FakeKeycloak, trips_db: Engine
) -> None:
    assert ("trip_hired_buses", "driver_name") in ENCRYPTED_COLUMNS
    assert ("trip_hired_buses", "driver_phone") in ENCRYPTED_COLUMNS

    manager(client, kc)
    with trips_db.begin() as conn:
        ids = tenant_ids(conn, TENANT_A)
        vehicle1, _ = school_vehicles(conn)
        learner_name = str(
            conn.scalar(
                text(
                    "SELECT COALESCE(preferred_name, legal_name) "
                    "FROM people p JOIN learners l ON l.person_id=p.id WHERE l.id=:l"
                ),
                {"l": ids["learner"]},
            )
        )
        staff_name = str(
            conn.scalar(
                text(
                    "SELECT COALESCE(preferred_name, legal_name) "
                    "FROM people p JOIN role_profiles rp ON rp.person_id=p.id WHERE rp.id=:rp"
                ),
                {"rp": ids["staff1"]},
            )
        )

    trip_id = _make_confirmed_trip(
        client, ids, departs="2026-12-20T06:00:00Z", returns="2026-12-22T18:00:00Z", db=trips_db
    )
    # Create two buses: Bus 1 (hired), Bus 2 (own/plain)
    gv = jpost(
        client,
        f"trips/{trip_id}/groups/plan",
        {
            "tripVersion": 1,
            "buses": [
                {"label": "Coach 1", "seats": 40, "vehicleId": None},
                {"label": "Coach 2", "seats": 40, "vehicleId": None},
            ],
            "groups": [{"busIndex": 0, "label": "Group A", "staffProfileId": ids["staff1"]}],
        },
        200,
    )
    bus1_id, bus2_id = gv["buses"][0]["id"], gv["buses"][1]["id"]
    group = gv["groups"][0]["id"]

    # A bus with no school vehicle and no hired record has had nothing checked, so it is not ready to leave.
    assert client.get(API + f"trips/{trip_id}/travel").json()["allBusesReady"] is False
    tv = post(
        client,
        f"trips/{trip_id}/buses/{bus1_id}/travel",
        {"tripVersion": 1, "vehicleId": vehicle1, "stops": [], "drivers": []},
        200,
    )
    assert tv["buses"][0]["readyForDeparture"] is True and tv["buses"][1]["readyForDeparture"] is False
    no_vehicle: Row = {"tripVersion": 1, "vehicleId": None, "stops": [], "drivers": []}
    tv = post(client, f"trips/{trip_id}/buses/{bus2_id}/travel", {**no_vehicle, "vehicleId": vehicle1}, 200)
    assert tv["allBusesReady"] is True

    # Plan departure checkpoint and mark everyone present.
    jv = jpost(
        client,
        f"trips/{trip_id}/journey/plan",
        {
            "tripVersion": 1,
            "checkpoints": [{"kind": "departure", "name": "School gate", "place": "Campus"}],
            "helpers": [],
        },
        200,
    )
    dep_cp = jv["checkpoints"][0]["id"]
    now = datetime.now(UTC)
    for kind, ref in (("learner", ids["learner"]), ("staff", ids["staff1"]), ("staff", ids["staff2"])):
        post(
            client,
            "trip-journey-marks",
            {
                "tripId": trip_id,
                "tripVersion": 1,
                "checkpointId": dep_cp,
                "personKind": kind,
                "personRefId": ref,
                "status": "present",
                "recordedAt": iso(now - timedelta(minutes=5)),
                "clientId": str(uuid4()),
                "deviceId": "dev-1",
            },
            201,
        )

    # 1. With no verified driving rule: ruleStatus is unconfigured, zero breaches (never called allowed/safe).
    tv = client.get(API + f"trips/{trip_id}/travel").json()
    assert tv["drivingRule"] is None
    assert tv["ruleStatus"] == "unconfigured"
    assert tv["breaches"] == []

    # Coach 1 turns out to be hired, so its school vehicle is taken off.
    post(client, f"trips/{trip_id}/buses/{bus1_id}/travel", no_vehicle, 200)

    # 2. Planned stops (with createCheckpoint=True) and drivers on Coach 1.
    tv = post(
        client,
        f"trips/{trip_id}/buses/{bus1_id}/travel",
        {
            "tripVersion": 1,
            "schoolPhone": "+442079460000",
            "stops": [
                {
                    "kind": "rest",
                    "place": "Highway Plaza",
                    "plannedAt": "2026-12-20T09:00:00Z",
                    "minutes": 30,
                    "createCheckpoint": True,
                }
            ],
            "drivers": [
                {
                    "role": "primary",
                    "staffProfileId": ids["staff2"],
                    "startsAt": "2026-12-20T06:00:00Z",
                    "endsAt": "2026-12-20T12:00:00Z",
                }
            ],
        },
        200,
    )
    assert tv["buses"][0]["stops"][0]["checkpointId"] is not None
    # Verify NEX-831 checkpoint was automatically created for the stop.
    jv_after = client.get(API + f"trips/{trip_id}/journey").json()
    assert any(cp["place"] == "Highway Plaza" for cp in jv_after["checkpoints"])

    # 3. Overlapping driving period for the same driver on Coach 2 is refused (409).
    post(
        client,
        f"trips/{trip_id}/buses/{bus2_id}/travel",
        {
            "tripVersion": 1,
            "stops": [],
            "drivers": [
                {
                    "role": "relief",
                    "staffProfileId": ids["staff2"],
                    "startsAt": "2026-12-20T11:00:00Z",
                    "endsAt": "2026-12-20T14:00:00Z",
                }
            ],
        },
        409,
    )

    # 4. Save verified driving rule (max 240 min stretch) -> 360 min stretch flags breach with source!
    tv = post(
        client,
        f"trips/{trip_id}/driving-rule",
        {
            "maxDriveMinutes": 240,
            "minBreakMinutes": 45,
            "maxDailyDriveMinutes": 540,
            "source": "Regional Transport Act s.14",
        },
        200,
    )
    assert tv["ruleStatus"] == "breaches_found"
    assert any(b["kind"] == "stretch_too_long" and b["source"] == "Regional Transport Act s.14" for b in tv["breaches"])

    # 5. Hired bus with a paper ending one day before return (2026-12-21 < 2026-12-22) BLOCKS departure!
    bad_papers = [
        {"kind": "registration", "last4": "AB12", "validUntil": "2026-12-25"},
        {"kind": "insurance", "last4": "CD34", "validUntil": "2026-12-21"},
        {"kind": "permit", "last4": "EF56", "validUntil": "2026-12-25"},
        {"kind": "fitness", "last4": "GH78", "validUntil": "2026-12-25"},
        {"kind": "driver_licence", "last4": "JK90", "validUntil": "2026-12-25"},
    ]
    hired_payload = {
        "tripVersion": 1,
        "company": "Premier Coaches",
        "plate": "KA01AB1234",
        "seats": 40,
        "driverName": "Ramesh Driver",
        "driverPhone": "+919876543210",
        "schoolPhone": "+442079460000",
        "papers": bad_papers,
    }
    tv = post(client, f"trips/{trip_id}/buses/{bus1_id}/hired", hired_payload, 200)
    assert tv["buses"][0]["readyForDeparture"] is False
    assert tv["buses"][0]["hired"]["expiredPapers"] == ["insurance"]
    # Main travel response never exposes plain driver name or phone!
    assert "Ramesh Driver" not in str(tv) and "+919876543210" not in str(tv)

    # Departure clearance and start are refused while paper expires before return date.
    clear_body = {
        "tripId": trip_id,
        "tripVersion": 1,
        "checkpointId": dep_cp,
        "clearedAt": iso(now),
        "exceptedPeople": [],
        "reason": None,
        "clientId": str(uuid4()),
        "deviceId": "dev-1",
    }
    post(client, "trip-journey-clearances", clear_body, 409)
    post(client, f"trips/{trip_id}/status", {"action": "start"}, 409)

    # Fix insurance validUntil to return date -> departure clearance & start succeed!
    good_papers = [{**p, "validUntil": "2026-12-22"} if p["kind"] == "insurance" else p for p in bad_papers]
    tv = post(client, f"trips/{trip_id}/buses/{bus1_id}/hired", {**hired_payload, "papers": good_papers}, 200)
    assert tv["buses"][0]["readyForDeparture"] is True
    post(client, "trip-journey-clearances", clear_body, 201)
    # Two safety items are left: nobody has a bus place, and the driving plan breaks the institution's own rule.
    refused = post(client, f"trips/{trip_id}/status", {"action": "start"}, 409)
    assert [d["path"] for d in refused["error"]["details"]] == ["bus_places", "driving_hours"]
    for kind, ref in (("learner", ids["learner"]), ("staff", ids["staff1"]), ("staff", ids["staff2"])):
        place = {"tripVersion": 1, "personKind": kind, "personRefId": ref, "busId": bus1_id}
        post(client, f"trips/{trip_id}/placements", {**place, "groupId": group} if kind == "learner" else place, 201)
    rule = {"maxDriveMinutes": 400, "minBreakMinutes": 45, "maxDailyDriveMinutes": 540, "source": "Local rule"}
    post(client, f"trips/{trip_id}/driving-rule", rule, 200)
    post(client, f"trips/{trip_id}/status", {"action": "start"}, 200)

    # 6. DB sealing & audit check: no plain driver name or phone in DB or audit logs!
    with trips_db.connect() as conn:
        sealed_name, sealed_phone = conn.execute(
            text("SELECT driver_name, driver_phone FROM trip_hired_buses WHERE bus_id = :b"), {"b": bus1_id}
        ).one()
        assert sealed_name.startswith("v1:") and "Ramesh" not in sealed_name
        assert sealed_phone.startswith("v1:") and "9876543210" not in sealed_phone
        audits = conn.execute(text("SELECT changes FROM audit_events WHERE target_type = 'tripHiredBus'")).all()
        assert audits and all("Ramesh" not in str(c) and "9876543210" not in str(c) for (c,) in audits)

    # Audited sensitive read returns driver contact with no-store to trip staff/managers.
    contact_res = client.get(API + f"trips/{trip_id}/travel/hired-contacts")
    assert contact_res.status_code == 200
    assert contact_res.headers.get("cache-control") == "no-store"
    item = contact_res.json()["items"][0]
    assert item["driverName"] == "Ramesh Driver" and item["driverPhone"] == "+919876543210"

    # 7. Driver sheet contains ONLY stops, times and school phone (ZERO learner, staff or family data).
    sheet = client.get(API + f"trips/{trip_id}/buses/{bus1_id}/driver-sheet").json()
    assert sheet["schoolPhone"] == "+442079460000"
    assert len(sheet["stops"]) == 1 and sheet["stops"][0]["place"] == "Highway Plaza"
    sheet_text = str(sheet)
    assert learner_name not in sheet_text and staff_name not in sheet_text and "Ramesh" not in sheet_text

    # 8. Families and other non-trip staff cannot read travel or hired contacts (404).
    sign_in(client, kc, **GUARDIAN)
    assert client.get(API + f"trips/{trip_id}/travel").status_code == 404
    assert client.get(API + f"trips/{trip_id}/travel/hired-contacts").status_code == 404
    sign_in(client, kc, **PRIYA)
    assert client.get(API + f"trips/{trip_id}/travel").status_code == 404
    assert client.get(API + f"trips/{trip_id}/travel/hired-contacts").status_code == 404


def test_stop_count_points_keep_their_place_and_survive_a_new_plan(
    client: TestClient, kc: FakeKeycloak, trips_db: Engine
) -> None:
    manager(client, kc)
    with trips_db.begin() as conn:
        ids = tenant_ids(conn, TENANT_A)
        vehicle1, vehicle2 = school_vehicles(conn)
    trip_id = _make_confirmed_trip(
        client, ids, departs="2026-12-20T06:00:00Z", returns="2026-12-22T18:00:00Z", db=trips_db
    )
    gv = jpost(
        client,
        f"trips/{trip_id}/groups/plan",
        {
            "tripVersion": 1,
            "buses": [
                {"label": "Coach 1", "seats": 40, "vehicleId": vehicle1},
                {"label": "Coach 2", "seats": 40, "vehicleId": vehicle2},
            ],
            "groups": [],
        },
        200,
    )
    bus1, bus2 = gv["buses"][0]["id"], gv["buses"][1]["id"]
    plan = [
        {"kind": "departure", "name": "School gate", "place": "Campus", "plannedAt": "2026-12-20T06:00:00Z"},
        {"kind": "activity", "name": "Museum", "place": "Museum", "plannedAt": "2026-12-20T12:00:00Z"},
        {"kind": "return", "name": "Back at school", "place": "Campus"},
    ]
    jpost(client, f"trips/{trip_id}/journey/plan", {"tripVersion": 1, "checkpoints": plan, "helpers": []}, 200)

    def stop(place: str, at: str, count: bool = True) -> dict[str, object]:
        return {"kind": "rest", "place": place, "plannedAt": at, "minutes": 20, "createCheckpoint": count}

    def save(bus: str, stops: list[Row], drivers: list[Row] | None = None) -> dict[str, Any]:
        body = {"tripVersion": 1, "stops": stops, "drivers": drivers or []}
        return jpost(client, f"trips/{trip_id}/buses/{bus}/travel", body, 200)

    def places() -> list[str]:
        view = client.get(API + f"trips/{trip_id}/journey").json()
        return [cp["name"] for cp in view["checkpoints"] if cp["kind"] not in ("night_check", "morning_check")]

    # A stop goes where its time belongs: before a later point and always before the return.
    morning, late = stop("Lake view", "2026-12-20T09:00:00Z"), stop("Hill cafe", "2026-12-22T15:00:00Z")
    first = save(bus1, [morning, late])
    assert places() == ["School gate", "Lake view", "Museum", "Hill cafe", "Back at school"]
    kept = {s["place"]: s["checkpointId"] for s in first["buses"][0]["stops"]}

    # Saving again keeps the same points, and a second bus at the same stop shares its point.
    again = save(bus1, [morning, late])
    assert {s["place"]: s["checkpointId"] for s in again["buses"][0]["stops"]} == kept
    shared = save(bus2, [morning])
    assert shared["buses"][1]["stops"][0]["checkpointId"] == kept["Lake view"]
    save(bus1, [stop("Hill cafe", "2026-12-22T15:00:00Z")])
    assert places() == ["School gate", "Lake view", "Museum", "Hill cafe", "Back at school"]
    save(bus2, [])
    assert places() == ["School gate", "Museum", "Hill cafe", "Back at school"]

    # A new journey plan that still has the point keeps the link; one without it leaves the stop alone.
    view = client.get(API + f"trips/{trip_id}/journey").json()
    same = [
        {k: cp[k] for k in ("kind", "name", "place", "plannedAt")}
        for cp in view["checkpoints"]
        if cp["name"] in ("School gate", "Lake view", "Museum", "Hill cafe", "Back at school")
    ]
    jpost(client, f"trips/{trip_id}/journey/plan", {"tripVersion": 1, "checkpoints": same, "helpers": []}, 200)
    linked = client.get(API + f"trips/{trip_id}/travel").json()["buses"][0]["stops"][0]
    ids_now = {cp["name"]: cp["id"] for cp in client.get(API + f"trips/{trip_id}/journey").json()["checkpoints"]}
    assert linked["checkpointId"] == ids_now["Hill cafe"]
    jpost(client, f"trips/{trip_id}/journey/plan", {"tripVersion": 1, "checkpoints": plan, "helpers": []}, 200)
    alone = client.get(API + f"trips/{trip_id}/travel").json()["buses"][0]["stops"][0]
    assert alone["place"] == "Hill cafe" and alone["checkpointId"] is None

    # One driver on two buses is one person: the day's driving adds up across them.
    rule = {"maxDriveMinutes": 240, "minBreakMinutes": 30, "maxDailyDriveMinutes": 300, "source": "Transport rules"}
    post(client, f"trips/{trip_id}/driving-rule", rule, 200)

    def drive(start: str, end: str) -> dict[str, object]:
        return {
            "role": "primary",
            "staffProfileId": ids["staff2"],
            "startsAt": f"2026-12-21T{start}:00Z",
            "endsAt": f"2026-12-21T{end}:00Z",
        }

    save(bus1, [], [drive("05:00", "08:00")])
    tv = save(bus2, [], [drive("09:00", "12:00")])
    assert [(b["kind"], b["actualMinutes"]) for b in tv["breaches"]] == [("daily_limit_exceeded", 360)]

    # Driving times of an old plan version do not block the driver any more.
    changed = {**version_input(), "departsAt": "2026-12-20T06:00:00Z", "returnsAt": "2026-12-22T18:00:00Z"}
    jpost(client, f"trips/{trip_id}/versions", {**changed, "changeSummary": "New hotel"}, 201)
    gv = jpost(
        client,
        f"trips/{trip_id}/groups/plan",
        {"tripVersion": 2, "buses": [{"label": "Coach 1", "seats": 40, "vehicleId": vehicle1}], "groups": []},
        200,
    )
    body = {"tripVersion": 2, "stops": [], "drivers": [drive("05:00", "08:00")]}
    post(client, f"trips/{trip_id}/buses/{gv['buses'][0]['id']}/travel", body, 200)
