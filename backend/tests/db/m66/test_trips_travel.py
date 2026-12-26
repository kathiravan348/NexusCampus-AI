"""M66 long journeys, driving rules, driver overlap checks, hired buses and driver sheets (NEX-835)."""

from datetime import UTC, datetime, timedelta
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from nexus.agent.tenant_export import ENCRYPTED_COLUMNS
from tests.db.auth_fixtures import PRIYA, sign_in
from tests.db.m52 import manager, post
from tests.db.m60 import API, GUARDIAN, TENANT_A, tenant_ids
from tests.db.m64 import activities_db as activities_db
from tests.db.m66 import trip_input, version_input
from tests.db.m66 import trips_db as trips_db
from tests.db.m66.test_trips_journey import iso, jpost
from tests.fake_keycloak import FakeKeycloak


def _make_confirmed_trip(client: TestClient, ids: dict[str, str], *, departs: str, returns: str) -> str:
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
        client, ids, departs="2026-12-20T06:00:00Z", returns="2026-12-22T18:00:00Z"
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
    assert any(
        b["kind"] == "stretch_too_long" and b["source"] == "Regional Transport Act s.14" for b in tv["breaches"]
    )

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
    post(client, f"trips/{trip_id}/status", {"action": "start"}, 200)

    # 6. DB sealing & audit check: no plain driver name or phone in DB or audit logs!
    with trips_db.connect() as conn:
        sealed_name, sealed_phone = conn.execute(
            text("SELECT driver_name, driver_phone FROM trip_hired_buses WHERE bus_id = :b"), {"b": bus1_id}
        ).one()
        assert sealed_name.startswith("v1:") and "Ramesh" not in sealed_name
        assert sealed_phone.startswith("v1:") and "9876543210" not in sealed_phone
        audits = conn.execute(
            text("SELECT changes FROM audit_events WHERE target_type = 'tripHiredBus'")
        ).all()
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
