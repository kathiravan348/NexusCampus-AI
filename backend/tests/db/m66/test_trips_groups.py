"""M66 trip buses, small groups, append-only placements and between-counts move lock tests (NEX-832)."""

from datetime import UTC, datetime, timedelta
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import Connection, Engine, text

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from tests.db.auth_fixtures import PRIYA, sign_in
from tests.db.m52 import manager, post
from tests.db.m60 import API, GUARDIAN, TENANT_A, tenant_ids
from tests.db.m64 import activities_db as activities_db
from tests.db.m66 import school_vehicles
from tests.db.m66 import trips_db as trips_db
from tests.db.m66.test_trips_journey import iso, jpost, sample_plan, setup_confirmed_trip, sign_as
from tests.fake_keycloak import FakeKeycloak


def ensure_second_learner(conn: Connection) -> str:
    conn.execute(
        text("""
            INSERT INTO learners(id,tenant_id,institution_id,person_id,role_profile_id,learner_number,
                admission_date,status,retention_state)
            SELECT 'm66-lrn-2',tenant_id,institution_id,person_id,id,
                'm66-lrn-2','2025-01-01','enrolled','active'
            FROM role_profiles WHERE person_id='per-nb-jordan' AND kind='learner' ON CONFLICT DO NOTHING
        """)
    )
    return str(conn.execute(text("SELECT id FROM learners WHERE person_id='per-nb-jordan'")).scalar_one())


def test_groups_placements_offline_union_and_move_lock(client: TestClient, kc: FakeKeycloak, trips_db: Engine) -> None:
    manager(client, kc)
    with trips_db.begin() as conn:
        ids = tenant_ids(conn, TENANT_A)
        lrn2 = ensure_second_learner(conn)
        veh_a, veh_b = school_vehicles(conn)
        staff_sql = text(
            "SELECT u.id, u.email FROM users u JOIN role_profiles rp ON rp.person_id=u.person_id WHERE rp.id=:rp"
        )
        staff1_user = conn.execute(staff_sql, {"rp": ids["staff1"]}).one()
        staff2_user = conn.execute(staff_sql, {"rp": ids["staff2"]}).one()
        conn.execute(
            text("""
                INSERT INTO guardian_relationships
                    (id, tenant_id, guardian_person_id, learner_person_id, kind, parental_responsibility,
                     lives_with_learner, contact_priority, pickup_right, effective_from)
                SELECT 'm66-grp-rel', l.tenant_id, u.person_id, l.person_id, 'parent', true,
                    true, 1, 'allowed', '2000-01-01'
                FROM learners l JOIN users u ON u.tenant_id=l.tenant_id AND u.email=:email
                WHERE l.id=:learner ON CONFLICT DO NOTHING
            """),
            {"email": GUARDIAN["email"], "learner": ids["learner"]},
        )

    try:
        trip_id = str(setup_confirmed_trip(client, ids)["id"])
        with trips_db.begin() as conn:
            conn.execute(
                text("INSERT INTO trip_learners(tenant_id,trip_id,position,learner_id) VALUES(:t,:trip,1,:l)"),
                {"t": TENANT_A, "trip": trip_id, "l": lrn2},
            )
        view = jpost(client, f"trips/{trip_id}/journey/plan", sample_plan(1), 200)
        dep_id, stop_id = view["checkpoints"][0]["id"], view["checkpoints"][2]["id"]
        helper_id = next(p["refId"] for p in view["participants"] if p["kind"] == "helper")

        # Foreign staff refused (409); valid 2-bus 2-group plan succeeds.
        post(
            client,
            f"trips/{trip_id}/groups/plan",
            {
                "tripVersion": 1,
                "buses": [{"label": "Bus A", "seats": 3}],
                "groups": [{"busIndex": 0, "label": "Blue", "staffProfileId": ids["learner_rp"]}],
            },
            409,
        )
        gv = jpost(
            client,
            f"trips/{trip_id}/groups/plan",
            {
                "tripVersion": 1,
                "buses": [
                    {"label": "Bus A", "seats": 3, "vehicleId": veh_a},
                    {"label": "Bus B", "seats": 3, "vehicleId": veh_b},
                ],
                "groups": [
                    {"busIndex": 0, "label": "Blue", "staffProfileId": ids["staff1"]},
                    {"busIndex": 1, "label": "Green", "staffProfileId": ids["staff2"]},
                ],
            },
            200,
        )
        bus_a, bus_b = gv["buses"][0]["id"], gv["buses"][1]["id"]
        grp_a, grp_b = gv["groups"][0]["id"], gv["groups"][1]["id"]

        # Seat cap includes staff + learners + helpers.
        post(
            client,
            f"trips/{trip_id}/placements",
            {"tripVersion": 1, "personKind": "learner", "personRefId": "foreign", "busId": bus_a, "groupId": grp_a},
            409,
        )
        for body in [
            {"tripVersion": 1, "personKind": "staff", "personRefId": ids["staff1"], "busId": bus_a},
            {
                "tripVersion": 1,
                "personKind": "learner",
                "personRefId": ids["learner"],
                "busId": bus_a,
                "groupId": grp_a,
            },
            {"tripVersion": 1, "personKind": "helper", "personRefId": helper_id, "busId": bus_a},
        ]:
            post(client, f"trips/{trip_id}/placements", body, 201)
        post(
            client,
            f"trips/{trip_id}/placements",
            {"tripVersion": 1, "personKind": "staff", "personRefId": ids["staff2"], "busId": bus_a},
            409,
        )
        post(
            client,
            f"trips/{trip_id}/placements",
            {"tripVersion": 1, "personKind": "staff", "personRefId": ids["staff2"], "busId": bus_b},
            201,
        )
        post(
            client,
            f"trips/{trip_id}/placements",
            {"tripVersion": 1, "personKind": "learner", "personRefId": lrn2, "busId": bus_b, "groupId": grp_b},
            201,
        )

        # Family sees ONLY own child's bus and group label; other tenant gets 403/404.
        sign_in(client, kc, **GUARDIAN)
        client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
        fdata = client.get(API + f"trips/{trip_id}/groups").json()
        assert fdata["buses"] == [] and fdata["groups"] == [] and fdata["placements"] == []
        assert fdata["ownPlacements"] == [
            {"learnerId": ids["learner"], "busLabel": "Bus A", "groupLabel": "Blue", "leaderBusId": None}
        ]
        client.cookies.clear()
        sign_as(client, kc, tenant="ten-ls", email=PRIYA["email"], sub="kc-priya")
        assert client.get(API + f"trips/{trip_id}/groups").status_code in (403, 404)

        # Two staff count two groups offline; replay changes nothing; union total == 5.
        now = datetime.now(UTC)
        sign_as(client, kc, tenant=TENANT_A, email=staff1_user.email, sub=f"kc-{staff1_user.id}")
        m1 = {
            "tripId": trip_id,
            "tripVersion": 1,
            "checkpointId": dep_id,
            "personKind": "learner",
            "personRefId": ids["learner"],
            "status": "present",
            "recordedAt": iso(now),
            "clientId": str(uuid4()),
            "deviceId": "dev-a",
            "busId": bus_a,
            "groupId": grp_a,
        }
        post(client, "trip-journey-marks", m1, 201)
        post(client, "trip-journey-marks", m1, 200)
        post(
            client,
            "trip-journey-marks",
            {**m1, "personKind": "staff", "personRefId": ids["staff1"], "groupId": None, "clientId": str(uuid4())},
            201,
        )
        post(
            client,
            "trip-journey-marks",
            {**m1, "personKind": "helper", "personRefId": helper_id, "groupId": None, "clientId": str(uuid4())},
            201,
        )
        sign_as(client, kc, tenant=TENANT_A, email=staff2_user.email, sub=f"kc-{staff2_user.id}")
        m2 = {
            **m1,
            "personKind": "learner",
            "personRefId": lrn2,
            "busId": bus_b,
            "groupId": grp_b,
            "deviceId": "dev-b",
            "clientId": str(uuid4()),
        }
        post(client, "trip-journey-marks", m2, 201)
        post(
            client,
            "trip-journey-marks",
            {**m2, "personKind": "staff", "personRefId": ids["staff2"], "groupId": None, "clientId": str(uuid4())},
            201,
        )
        post(client, "trip-journey-marks", {**m2, "clientId": str(uuid4())}, 201)

        sign_as(client, kc, tenant=TENANT_A, email=staff1_user.email, sub=f"kc-{staff1_user.id}")
        dep_cp = client.get(API + f"trips/{trip_id}/journey").json()["checkpoints"][0]
        assert (dep_cp["expectedCount"], dep_cp["confirmedCount"], dep_cp["missingCount"]) == (5, 5, 0)
        assert [(b["label"], b["expectedCount"], b["confirmedCount"]) for b in dep_cp["busCounts"]] == [
            ("Bus A", 3, 3),
            ("Bus B", 2, 2),
        ]

        # Clear departure & start trip -> move between counts refused (409); move at stop leaves departure unchanged!
        post(
            client,
            "trip-journey-clearances",
            {
                "tripId": trip_id,
                "tripVersion": 1,
                "checkpointId": dep_id,
                "clearedAt": iso(datetime.now(UTC)),
                "exceptedPeople": [],
                "reason": None,
                "clientId": str(uuid4()),
                "deviceId": "dev-a",
            },
            201,
        )
        manager(client, kc)
        post(client, f"trips/{trip_id}/status", {"action": "start"}, 200)
        post(
            client,
            f"trips/{trip_id}/placements",
            {
                "tripVersion": 1,
                "personKind": "learner",
                "personRefId": ids["learner"],
                "busId": bus_b,
                "groupId": grp_b,
            },
            409,
        )
        post(
            client,
            "trip-journey-marks",
            {
                **m1,
                "checkpointId": stop_id,
                "personKind": "staff",
                "personRefId": ids["staff1"],
                "groupId": None,
                "recordedAt": iso(datetime.now(UTC) - timedelta(seconds=2)),
                "clientId": str(uuid4()),
            },
            201,
        )
        post(
            client,
            f"trips/{trip_id}/placements",
            {
                "tripVersion": 1,
                "personKind": "learner",
                "personRefId": ids["learner"],
                "busId": bus_b,
                "groupId": grp_b,
            },
            409,  # Bus A has started its next count, Bus B is still on the road.
        )
        stop_mark = {**m1, "checkpointId": stop_id, "recordedAt": iso(datetime.now(UTC))}
        post(
            client,
            "trip-journey-marks",
            {
                **stop_mark,
                "personKind": "staff",
                "personRefId": ids["staff2"],
                "busId": bus_b,
                "groupId": None,
                "clientId": str(uuid4()),
            },
            201,
        )
        post(
            client,
            f"trips/{trip_id}/placements",
            {
                "tripVersion": 1,
                "personKind": "learner",
                "personRefId": ids["learner"],
                "busId": bus_b,
                "groupId": grp_b,
            },
            201,
        )
        after_move = client.get(API + f"trips/{trip_id}/journey").json()
        assert [b["expectedCount"] for b in after_move["checkpoints"][0]["busCounts"]] == [3, 2]
        assert [b["expectedCount"] for b in after_move["checkpoints"][2]["busCounts"]] == [2, 3]

        # Counted offline on Bus A before the move and sent after it: accepted, and that count keeps Bus A.
        post(client, "trip-journey-marks", {**stop_mark, "clientId": str(uuid4())}, 201)
        stop_cp = client.get(API + f"trips/{trip_id}/journey").json()["checkpoints"][2]
        assert [b["expectedCount"] for b in stop_cp["busCounts"]] == [3, 2]
        # The same bus after the move is wrong.
        late = {**stop_mark, "recordedAt": iso(datetime.now(UTC)), "clientId": str(uuid4())}
        post(client, "trip-journey-marks", late, 409)
    finally:
        with trips_db.begin() as conn:
            conn.execute(text("DELETE FROM guardian_relationships WHERE id='m66-grp-rel'"))
            conn.execute(text("DELETE FROM trip_learners WHERE learner_id='m66-lrn-2'"))
            conn.execute(text("DELETE FROM learners WHERE id='m66-lrn-2'"))
