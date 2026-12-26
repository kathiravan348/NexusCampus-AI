"""M66 student bus leader permission, age, provisional mark and staff confirmation tests (NEX-832)."""

from datetime import UTC, datetime, timedelta
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from tests.db.m52 import key, manager, post
from tests.db.m60 import API, TENANT_A, tenant_ids
from tests.db.m64 import activities_db as activities_db
from tests.db.m66 import school_vehicles
from tests.db.m66 import trips_db as trips_db
from tests.db.m66.test_trips_groups import ensure_second_learner
from tests.db.m66.test_trips_journey import iso, jpost, sample_plan, setup_confirmed_trip, sign_as
from tests.fake_keycloak import FakeKeycloak


def test_student_bus_leader_permissions_age_and_confirmation(
    client: TestClient, kc: FakeKeycloak, trips_db: Engine
) -> None:
    manager(client, kc)
    role_id: str | None = None
    with trips_db.begin() as conn:
        ids = tenant_ids(conn, TENANT_A)
        lrn2 = ensure_second_learner(conn)
        veh_1, veh_2 = school_vehicles(conn)
        staff_sql = text(
            "SELECT u.id, u.email FROM users u JOIN role_profiles rp ON rp.person_id=u.person_id WHERE rp.id=:rp"
        )
        staff1_user = conn.execute(staff_sql, {"rp": ids["staff1"]}).one()
        staff2_user = conn.execute(staff_sql, {"rp": ids["staff2"]}).one()
        student_user = conn.execute(
            text(
                "SELECT u.id, u.email, p.id AS pid FROM users u "
                "JOIN people p ON p.id=u.person_id JOIN learners l ON l.person_id=p.id WHERE l.id=:l"
            ),
            {"l": lrn2},
        ).one()
        conn.execute(text("UPDATE people SET date_of_birth='2010-01-01' WHERE id=:p"), {"p": student_user.pid})
        role_id = conn.scalar(
            text("SELECT role_id FROM role_assignments WHERE user_id=:u LIMIT 1"), {"u": student_user.id}
        )
        conn.execute(
            text(
                "INSERT INTO role_permissions(tenant_id, role_id, permission_code) "
                "VALUES(:t, :r, 'm52.leader.mark') ON CONFLICT DO NOTHING"
            ),
            {"t": TENANT_A, "r": role_id},
        )

    try:
        trip_id = str(setup_confirmed_trip(client, ids, trips_db)["id"])
        with trips_db.begin() as conn:
            conn.execute(
                text("INSERT INTO trip_learners(tenant_id,trip_id,position,learner_id) VALUES(:t,:trip,1,:l)"),
                {"t": TENANT_A, "trip": trip_id, "l": lrn2},
            )
        dep_id = jpost(client, f"trips/{trip_id}/journey/plan", sample_plan(1), 200)["checkpoints"][0]["id"]
        gv = jpost(
            client,
            f"trips/{trip_id}/groups/plan",
            {
                "tripVersion": 1,
                "buses": [
                    {"label": "Bus 1", "seats": 5, "vehicleId": veh_1},
                    {"label": "Bus 2", "seats": 5, "vehicleId": veh_2},
                ],
                "groups": [
                    {"busIndex": 0, "label": "G1", "staffProfileId": ids["staff1"]},
                    {"busIndex": 1, "label": "G2", "staffProfileId": ids["staff2"]},
                ],
            },
            200,
        )
        bus1, bus2, grp1 = gv["buses"][0]["id"], gv["buses"][1]["id"], gv["groups"][0]["id"]
        for lid in (lrn2, ids["learner"]):
            post(
                client,
                f"trips/{trip_id}/placements",
                {"tripVersion": 1, "personKind": "learner", "personRefId": lid, "busId": bus1, "groupId": grp1},
                201,
            )

        # Off by default -> 404; under minimum age (18 for 16yo) -> refused 409.
        sign_as(client, kc, tenant=TENANT_A, email=student_user.email, sub=f"kc-{student_user.id}")
        assert client.get(API + f"trips/{trip_id}/buses/{bus1}/student-leader-list").status_code == 404

        manager(client, kc)
        post(
            client,
            f"trips/{trip_id}/buses/{bus1}/student-leader",
            {"tripVersion": 1, "learnerId": lrn2, "minimumAge": 18, "active": True},
            409,
        )
        post(
            client,
            f"trips/{trip_id}/buses/{bus1}/student-leader",
            {"tripVersion": 1, "learnerId": lrn2, "minimumAge": 15, "active": True},
            200,
        )

        # Student sees own bus riders ONLY (names + events), other bus returns 404.
        sign_as(client, kc, tenant=TENANT_A, email=student_user.email, sub=f"kc-{student_user.id}")
        assert client.get(API + f"trips/{trip_id}/buses/{bus2}/student-leader-list").status_code == 404
        sl_list = client.get(API + f"trips/{trip_id}/buses/{bus1}/student-leader-list")
        assert sl_list.status_code == 200
        assert set(sl_list.json()["riders"][0].keys()) == {"learnerId", "name", "events"}

        # The student, and only the student, is pointed to the list of the bus.
        own = client.get(API + f"trips/{trip_id}/groups").json()["ownPlacements"]
        assert [(p["learnerId"], p["leaderBusId"]) for p in own] == [(lrn2, bus1)]

        # Provisional mark does NOT change official checkpoint total until confirmed by bus staff.
        sl_body = {
            "tripId": trip_id,
            "tripVersion": 1,
            "busId": bus1,
            "checkpointId": dep_id,
            "riderLearnerId": ids["learner"],
            "event": "boarded",
            "recordedAt": iso(datetime.now(UTC) - timedelta(seconds=2)),
            "clientId": str(uuid4()),
        }
        # "Got off" would be counted as present once confirmed, so the leaving count refuses it.
        got_off = {**sl_body, "event": "got_off", "clientId": str(uuid4())}
        assert client.post(API + "trip-student-leader-marks", json=got_off, headers=key()).status_code == 409
        sl_mark = jpost(client, "trip-student-leader-marks", sl_body, 201)
        assert jpost(client, "trip-student-leader-marks", sl_body, 200)["id"] == sl_mark["id"]

        # A night check belongs to staff on duty: it is not in the bus list and takes no student mark.
        with trips_db.begin() as conn:
            conn.execute(
                text(
                    "INSERT INTO trip_journey_checkpoints(id, tenant_id, trip_id, trip_version, position, kind, name, "
                    "place, stay_night, created_by_staff_profile_id, created_at) VALUES('m66-night-cp', :t, :trip, 1, "
                    "100, 'night_check', 'Night check', 'Lodge', '2026-12-21', :s, now())"
                ),
                {"t": TENANT_A, "trip": trip_id, "s": ids["staff1"]},
            )
        listed = client.get(API + f"trips/{trip_id}/buses/{bus1}/student-leader-list").json()["checkpoints"]
        assert dep_id in [c["id"] for c in listed] and "m66-night-cp" not in [c["id"] for c in listed]
        night = {**sl_body, "checkpointId": "m66-night-cp", "clientId": str(uuid4())}
        assert client.post(API + "trip-student-leader-marks", json=night, headers=key()).status_code == 404

        # The waiting mark names a checkpoint, so the plan can no longer be replaced.
        manager(client, kc)
        post(client, f"trips/{trip_id}/journey/plan", sample_plan(1), 409)

        sign_as(client, kc, tenant=TENANT_A, email=staff1_user.email, sub=f"kc-{staff1_user.id}")
        assert client.get(API + f"trips/{trip_id}/journey").json()["checkpoints"][0]["confirmedCount"] == 0

        # Staff NOT on Bus 1 cannot confirm (403); staff1 on Bus 1 confirms -> total becomes 1.
        sign_as(client, kc, tenant=TENANT_A, email=staff2_user.email, sub=f"kc-{staff2_user.id}")
        post(client, f"trip-student-leader-marks/{sl_mark['id']}/confirm", {"deviceId": "dev-2"}, 403)
        sign_as(client, kc, tenant=TENANT_A, email=staff1_user.email, sub=f"kc-{staff1_user.id}")
        post(client, f"trip-student-leader-marks/{sl_mark['id']}/confirm", {"deviceId": "dev-1"}, 200)
        assert client.get(API + f"trips/{trip_id}/journey").json()["checkpoints"][0]["confirmedCount"] == 1

        # Ended duty returns 404 to student leader.
        manager(client, kc)
        post(
            client,
            f"trips/{trip_id}/buses/{bus1}/student-leader",
            {"tripVersion": 1, "learnerId": None, "minimumAge": None, "active": False},
            200,
        )
        sign_as(client, kc, tenant=TENANT_A, email=student_user.email, sub=f"kc-{student_user.id}")
        assert client.get(API + f"trips/{trip_id}/buses/{bus1}/student-leader-list").status_code == 404
        assert (
            client.post(
                API + "trip-student-leader-marks", json={**sl_body, "clientId": str(uuid4())}, headers=key()
            ).status_code
            == 404
        )
    finally:
        with trips_db.begin() as conn:
            if role_id is not None:
                conn.execute(
                    text(
                        "DELETE FROM role_permissions "
                        "WHERE tenant_id=:t AND role_id=:r AND permission_code='m52.leader.mark'"
                    ),
                    {"t": TENANT_A, "r": role_id},
                )
            conn.execute(text("ALTER TABLE trip_journey_marks DISABLE TRIGGER USER"))
            conn.execute(text("DELETE FROM trip_journey_marks WHERE student_leader_mark_id IS NOT NULL"))
            conn.execute(text("ALTER TABLE trip_journey_marks ENABLE TRIGGER USER"))
            conn.execute(
                text("UPDATE trip_buses SET student_leader_learner_id=NULL WHERE student_leader_learner_id='m66-lrn-2'")
            )
            conn.execute(text("ALTER TABLE trip_student_leader_marks DISABLE TRIGGER USER"))
            conn.execute(
                text(
                    "DELETE FROM trip_student_leader_marks "
                    "WHERE leader_learner_id='m66-lrn-2' OR rider_learner_id='m66-lrn-2'"
                )
            )
            conn.execute(text("ALTER TABLE trip_student_leader_marks ENABLE TRIGGER USER"))
            conn.execute(text("DELETE FROM trip_learners WHERE learner_id='m66-lrn-2'"))
            conn.execute(text("DELETE FROM learners WHERE id='m66-lrn-2'"))
