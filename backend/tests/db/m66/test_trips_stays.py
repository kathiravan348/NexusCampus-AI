"""M66 overnight stays: local nights, rooms, append-only placements, duties and offline checks (NEX-833)."""

from datetime import UTC, datetime, timedelta
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from tests.db.auth_fixtures import PRIYA, sign_in
from tests.db.m52 import manager, post
from tests.db.m60 import API, GUARDIAN, TENANT_A, tenant_ids
from tests.db.m64 import activities_db as activities_db
from tests.db.m66 import record_consent, trip_input, version_input
from tests.db.m66 import trips_db as trips_db
from tests.db.m66.test_trips_groups import ensure_second_learner
from tests.db.m66.test_trips_journey import iso, jpost, sign_as
from tests.fake_keycloak import FakeKeycloak


def _create_overnight_trip(
    client: TestClient, ids: dict[str, str], *, departs: str, returns: str, extra_staff: list[str]
) -> str:
    trip_body = {**trip_input(ids), "staffStaffProfileIds": extra_staff}
    ver_body = {**version_input(), "departsAt": departs, "returnsAt": returns}
    trip = jpost(client, "trips", {"trip": trip_body, "version": ver_body}, 201)
    trip_id = str(trip["id"])
    risk = jpost(
        client,
        "risk-assessments",
        {
            "tripId": trip_id,
            "hazards": [{"hazard": "Night stay", "likelihood": 2, "severity": 3, "controls": "Duty rota"}],
        },
        201,
    )
    post(client, f"risk-assessments/{risk['id']}/approve", {}, 200)
    post(client, f"trips/{trip_id}/status", {"action": "open_consent"}, 200)
    return trip_id


def test_overnight_nights_rooms_moves_offline_checks_and_access(
    client: TestClient, kc: FakeKeycloak, trips_db: Engine
) -> None:
    manager(client, kc)
    with trips_db.begin() as conn:
        ids = tenant_ids(conn, TENANT_A)
        lrn2 = ensure_second_learner(conn)
        orig_tz = conn.scalar(
            text("SELECT i.time_zone FROM institutions i JOIN campuses c ON c.institution_id=i.id WHERE c.id=:c"),
            {"c": ids["campus"]},
        )
        # Set campus institution TZ to Asia/Kolkata (+05:30) to prove UTC midnight crossover produces local nights!
        conn.execute(
            text(
                "UPDATE institutions SET time_zone='Asia/Kolkata' "
                "WHERE id=(SELECT institution_id FROM campuses WHERE id=:c)"
            ),
            {"c": ids["campus"]},
        )
        staff_sql = text(
            "SELECT u.id, u.email FROM users u JOIN role_profiles rp ON rp.person_id=u.person_id WHERE rp.id=:rp"
        )
        staff1_user = conn.execute(staff_sql, {"rp": ids["staff1"]}).one()
        staff2_user = conn.execute(staff_sql, {"rp": ids["staff2"]}).one()
        student_user = conn.execute(
            text("SELECT u.id, u.email FROM users u JOIN learners l ON l.person_id=u.person_id WHERE l.id=:l"),
            {"l": lrn2},
        ).one()

    try:
        # 1. Non-overnight day trip is refused (409).
        day_trip = jpost(client, "trips", {"trip": trip_input(ids), "version": version_input()}, 201)
        assert client.get(API + f"trips/{day_trip['id']}/stays").status_code == 409

        # 2. Cross-midnight-UTC 2-night trip in Asia/Kolkata (+05:30):
        #    2026-12-20T19:00:00Z = 2026-12-21 00:30 IST; 2026-12-23T10:00:00Z = 2026-12-23 15:30 IST.
        #    In UTC that spans 3 nights (Dec 20-22), but in campus local TZ it is 2 nights (Dec 21, Dec 22)!
        trip_id = _create_overnight_trip(
            client,
            ids,
            departs="2026-12-20T19:00:00Z",
            returns="2026-12-23T10:00:00Z",
            extra_staff=[ids["staff2"]],
        )
        with trips_db.begin() as conn:
            conn.execute(
                text("INSERT INTO trip_learners(tenant_id,trip_id,position,learner_id) VALUES(:t,:trip,1,:l)"),
                {"t": TENANT_A, "trip": trip_id, "l": lrn2},
            )

        # Save rooms (learner room R1 has 1 bed, R2 has 2 beds, staff room S1 has 2 beds) & night 1 duty = staff2 ONLY.
        sv = jpost(
            client,
            f"trips/{trip_id}/stays/plan",
            {
                "tripVersion": 1,
                "rooms": [
                    {"stayPlace": "Hill Lodge", "label": "Room 101", "beds": 1, "occupantKind": "learner"},
                    {"stayPlace": "Hill Lodge", "label": "Room 102", "beds": 2, "occupantKind": "learner"},
                    {"stayPlace": "Hill Lodge", "label": "Staff A", "beds": 2, "occupantKind": "staff"},
                ],
                "duties": [{"night": "2026-12-21", "staffProfileIds": [ids["staff2"]]}],
            },
            200,
        )
        assert [n["night"] for n in sv["nights"]] == ["2026-12-21", "2026-12-22"]
        assert sv["nightsWithoutDuty"] == ["2026-12-22"]
        assert sv["uncheckedCount"] == 4  # 2 night + 2 morning checks
        # The trip waits for a duty on every night and a room for every learner (NEX-837).
        sv = jpost(
            client,
            f"trips/{trip_id}/stays/plan",
            {
                "tripVersion": 1,
                "rooms": [{k: r[k] for k in ("stayPlace", "label", "beds", "occupantKind")} for r in sv["rooms"]],
                "duties": [
                    {"night": "2026-12-21", "staffProfileIds": [ids["staff2"]]},
                    {"night": "2026-12-22", "staffProfileIds": [ids["staff1"]]},
                ],
            },
            200,
        )
        record_consent(trips_db, trip_id)
        refused = post(client, f"trips/{trip_id}/status", {"action": "confirm"}, 409)
        assert [d["path"] for d in refused["error"]["details"]] == ["night_rooms"]
        r1, r2, s1 = sv["rooms"][0]["id"], sv["rooms"][1]["id"], sv["rooms"][2]["id"]

        # 3. Learners & staff NEVER share a room (409); over-beds refused (409).
        post(
            client,
            f"trips/{trip_id}/room-placements",
            {
                "tripVersion": 1,
                "personKind": "staff",
                "personRefId": ids["staff1"],
                "roomId": r1,
                "fromNight": "2026-12-21",
            },
            409,
        )
        post(
            client,
            f"trips/{trip_id}/room-placements",
            {
                "tripVersion": 1,
                "personKind": "learner",
                "personRefId": ids["learner"],
                "roomId": s1,
                "fromNight": "2026-12-21",
            },
            409,
        )
        post(
            client,
            f"trips/{trip_id}/room-placements",
            {
                "tripVersion": 1,
                "personKind": "learner",
                "personRefId": ids["learner"],
                "roomId": r1,
                "fromNight": "2026-12-21",
            },
            201,
        )
        # R1 has 1 bed -> second learner refused (409).
        post(
            client,
            f"trips/{trip_id}/room-placements",
            {"tripVersion": 1, "personKind": "learner", "personRefId": lrn2, "roomId": r1, "fromNight": "2026-12-21"},
            409,
        )
        post(
            client,
            f"trips/{trip_id}/room-placements",
            {"tripVersion": 1, "personKind": "learner", "personRefId": lrn2, "roomId": r2, "fromNight": "2026-12-21"},
            201,
        )

        # 4. Room change on night 2 requires fixed reason (no free text/health); leaves night 1 UNCHANGED!
        post(
            client,
            f"trips/{trip_id}/room-placements",
            {
                "tripVersion": 1,
                "personKind": "learner",
                "personRefId": ids["learner"],
                "roomId": r2,
                "fromNight": "2026-12-22",
            },
            409,
        )
        post(
            client,
            f"trips/{trip_id}/room-placements",
            {
                "tripVersion": 1,
                "personKind": "learner",
                "personRefId": ids["learner"],
                "roomId": r2,
                "fromNight": "2026-12-22",
                "changeReason": "health_note",
            },
            422,
        )
        moved = jpost(
            client,
            f"trips/{trip_id}/room-placements",
            {
                "tripVersion": 1,
                "personKind": "learner",
                "personRefId": ids["learner"],
                "roomId": r2,
                "fromNight": "2026-12-22",
                "changeReason": "rebalance",
            },
            201,
        )
        post(client, f"trips/{trip_id}/status", {"action": "confirm"}, 200)
        with trips_db.connect() as conn:
            assert conn.scalar(text("SELECT count(*) FROM pg_trigger WHERE tgname='trip_room_placements_no_truncate'"))
            for table in ("trip_stay_rooms", "trip_night_duties", "trip_room_placements"):
                assert not conn.scalar(text("SELECT has_table_privilege('nexus_app', :t, 'UPDATE')"), {"t": table})
        n1_r1 = [o["personRefId"] for o in moved["nights"][0]["rooms"][0]["occupants"]]
        n2_r1 = [o["personRefId"] for o in moved["nights"][1]["rooms"][0]["occupants"]]
        n2_r2 = [o["personRefId"] for o in moved["nights"][1]["rooms"][1]["occupants"]]
        assert n1_r1 == [ids["learner"]]
        assert n2_r1 == [] and set(n2_r2) == {ids["learner"], lrn2}

        # 5. Access control: guardian, learner, staff not on trip, other tenant all get 404 for rooms & checks!
        sign_in(client, kc, **GUARDIAN)
        client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
        assert client.get(API + f"trips/{trip_id}/stays").status_code == 404
        assert client.get(API + f"trips/{trip_id}/journey").status_code == 404

        sign_as(client, kc, tenant=TENANT_A, email=student_user.email, sub=f"kc-{student_user.id}")
        assert client.get(API + f"trips/{trip_id}/stays").status_code == 404
        assert client.get(API + f"trips/{trip_id}/journey").status_code == 404

        # Unassigned staff (staff2 on a trip with extra_staff=[]) gets 404 for rooms and checks!
        manager(client, kc)
        solo_trip_id = _create_overnight_trip(
            client, ids, departs="2026-12-20T19:00:00Z", returns="2026-12-22T10:00:00Z", extra_staff=[]
        )
        sign_as(client, kc, tenant=TENANT_A, email=staff2_user.email, sub=f"kc-{staff2_user.id}")
        assert client.get(API + f"trips/{solo_trip_id}/stays").status_code == 404
        assert client.get(API + f"trips/{solo_trip_id}/journey").status_code == 404

        client.cookies.clear()
        sign_as(client, kc, tenant="ten-ls", email=PRIYA["email"], sub="kc-priya")
        assert client.get(API + f"trips/{trip_id}/stays").status_code in (403, 404)
        assert client.get(API + f"trips/{trip_id}/journey").status_code in (403, 404)

        # 6. Night check offline mark, replay, same clientId from another device/person -> 409;
        #    staff2 IS on duty night 1 (can check), NOT on duty night 2 (403 on night 2!).
        nc1_id = moved["nights"][0]["nightCheck"]["checkpointId"]
        nc2_id = moved["nights"][1]["nightCheck"]["checkpointId"]
        now = datetime.now(UTC) - timedelta(seconds=5)
        cid = str(uuid4())
        sign_as(client, kc, tenant=TENANT_A, email=staff2_user.email, sub=f"kc-{staff2_user.id}")
        mark = {
            "tripId": trip_id,
            "tripVersion": 1,
            "checkpointId": nc1_id,
            "personKind": "learner",
            "personRefId": ids["learner"],
            "status": "present",
            "recordedAt": iso(now),
            "clientId": cid,
            "deviceId": "dev-night-1",
        }
        post(client, "trip-journey-marks", mark, 201)
        post(client, "trip-journey-marks", mark, 200)  # exact replay
        post(client, "trip-journey-marks", {**mark, "deviceId": "dev-other"}, 409)  # other device -> 409
        # Night 2: staff2 is NOT on duty -> 403!
        post(client, "trip-journey-marks", {**mark, "checkpointId": nc2_id, "clientId": str(uuid4())}, 403)

        # Same clientId from another person (staff1 = trip leader) -> 409!
        sign_as(client, kc, tenant=TENANT_A, email=staff1_user.email, sub=f"kc-{staff1_user.id}")
        post(client, "trip-journey-marks", mark, 409)
        # Leader CAN record the night 1 check even without a duty row that night.
        post(client, "trip-journey-marks", {**mark, "clientId": str(uuid4())}, 201)
    finally:
        with trips_db.begin() as conn:
            if orig_tz is not None:
                conn.execute(
                    text(
                        "UPDATE institutions SET time_zone=:tz "
                        "WHERE id=(SELECT institution_id FROM campuses WHERE id=:c)"
                    ),
                    {"tz": orig_tz, "c": ids["campus"]},
                )
            conn.execute(text("DELETE FROM trip_learners WHERE learner_id='m66-lrn-2'"))
