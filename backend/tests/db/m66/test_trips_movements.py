"""M66 trip movements: not travelling, joined, handover collector checks, hospital and return (NEX-834)."""

from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from sqlalchemy.exc import ProgrammingError

from tests.db.auth_fixtures import PRIYA, sign_in
from tests.db.m52 import manager, post
from tests.db.m60 import API, GUARDIAN, TENANT_A, tenant_ids
from tests.db.m64 import activities_db as activities_db
from tests.db.m66 import record_consent, trip_input, version_input
from tests.db.m66 import trips_db as trips_db
from tests.db.m66.test_trips_groups import ensure_second_learner
from tests.db.m66.test_trips_journey import iso, jpost
from tests.fake_keycloak import FakeKeycloak


def _setup_confirmed_trip(client: TestClient, ids: dict[str, str], extra_staff: list[str], db: Engine) -> str:
    trip = jpost(
        client,
        "trips",
        {"trip": {**trip_input(ids), "staffStaffProfileIds": extra_staff}, "version": version_input()},
        201,
    )
    trip_id = str(trip["id"])
    risk = jpost(
        client,
        "risk-assessments",
        {
            "tripId": trip_id,
            "hazards": [{"hazard": "Transit", "likelihood": 2, "severity": 2, "controls": "Counts"}],
        },
        201,
    )
    post(client, f"risk-assessments/{risk['id']}/approve", {}, 200)
    post(client, f"trips/{trip_id}/status", {"action": "open_consent"}, 200)
    record_consent(db, trip_id)
    post(client, f"trips/{trip_id}/status", {"action": "confirm"}, 200)
    return trip_id


def test_movements_expected_counts_collector_checks_hospital_and_access(
    client: TestClient, kc: FakeKeycloak, trips_db: Engine
) -> None:
    manager(client, kc)
    with trips_db.begin() as conn:
        ids = tenant_ids(conn, TENANT_A)
        lrn2 = ensure_second_learner(conn)
        lrn1_person = str(conn.scalar(text("SELECT person_id FROM learners WHERE id=:l"), {"l": ids["learner"]}))
        lrn2_person = str(conn.scalar(text("SELECT person_id FROM learners WHERE id=:l"), {"l": lrn2}))
        guardians = list(
            conn.scalars(
                text(
                    "SELECT DISTINCT person_id FROM role_profiles "
                    "WHERE tenant_id=:t AND kind='guardian' ORDER BY person_id LIMIT 2"
                ),
                {"t": TENANT_A},
            )
        )
        assert len(guardians) >= 2
        guardian_person, other_guardian = str(guardians[0]), str(guardians[1])
        orig_minor1 = bool(conn.scalar(text("SELECT is_minor FROM people WHERE id=:p"), {"p": lrn1_person}))
        orig_minor2 = bool(conn.scalar(text("SELECT is_minor FROM people WHERE id=:p"), {"p": lrn2_person}))
        conn.execute(text("UPDATE people SET is_minor = true WHERE id = :p"), {"p": lrn1_person})
        conn.execute(
            text("""
                INSERT INTO guardian_relationships
                (id, tenant_id, guardian_person_id, learner_person_id, kind, parental_responsibility,
                 lives_with_learner, contact_priority, pickup_right, effective_from)
                VALUES ('m66-allow-rel', :t, :g, :p1, 'parent', true, true, 1, 'allowed', '2020-01-01')
            """),
            {"t": TENANT_A, "g": guardian_person, "p1": lrn1_person},
        )

    trip_id = _setup_confirmed_trip(client, ids, [ids["staff2"]], trips_db)
    with trips_db.begin() as conn:
        conn.execute(
            text("INSERT INTO trip_learners(tenant_id,trip_id,position,learner_id) VALUES(:t,:trip,1,:l)"),
            {"t": TENANT_A, "trip": trip_id, "l": lrn2},
        )

    plan = jpost(
        client,
        f"trips/{trip_id}/journey/plan",
        {
            "tripVersion": 1,
            "checkpoints": [
                {"kind": "departure", "name": "School gate", "place": "Campus"},
                {"kind": "stop", "name": "Museum arrival", "place": "Museum"},
                {"kind": "bus", "name": "Return bus", "place": "Museum car park"},
                {"kind": "return", "name": "Back at school", "place": "Campus"},
            ],
            "helpers": [],
        },
        200,
    )
    cp_dep, cp_arr, cp_bus, cp_ret = [cp["id"] for cp in plan["checkpoints"]]
    now = datetime.now(UTC)
    t0, t1, t2, t3, t4, t5 = (
        iso(now - timedelta(minutes=60)),
        iso(now - timedelta(minutes=50)),
        iso(now - timedelta(minutes=40)),
        iso(now - timedelta(minutes=30)),
        iso(now - timedelta(minutes=20)),
        iso(now - timedelta(minutes=10)),
    )

    # 1. Mark lrn2 not_travelling at departure -> departure expects 3 (lrn1, staff1, staff2), not 4.
    nt_client = str(uuid4())
    nt_body = {
        "tripId": trip_id,
        "tripVersion": 1,
        "checkpointId": cp_dep,
        "personKind": "learner",
        "personRefId": lrn2,
        "kind": "not_travelling",
        "recordedAt": t0,
        "clientId": nt_client,
        "deviceId": "dev-1",
    }
    post(client, "trip-movements", nt_body, 201)
    # Idempotent replay returns 200; altered device returns 409.
    post(client, "trip-movements", nt_body, 200)
    post(client, "trip-movements", {**nt_body, "deviceId": "dev-2"}, 409)

    jv = client.get(API + f"trips/{trip_id}/journey").json()
    assert jv["checkpoints"][0]["expectedCount"] == 3
    assert all(p["refId"] != lrn2 for p in jv["checkpoints"][0]["people"])

    # Clear departure with the 3 expected people and start trip.
    for kind, ref in (("learner", ids["learner"]), ("staff", ids["staff1"]), ("staff", ids["staff2"])):
        post(
            client,
            "trip-journey-marks",
            {
                "tripId": trip_id,
                "tripVersion": 1,
                "checkpointId": cp_dep,
                "personKind": kind,
                "personRefId": ref,
                "status": "present",
                "recordedAt": t0,
                "clientId": str(uuid4()),
                "deviceId": "dev-1",
            },
            201,
        )
    post(
        client,
        "trip-journey-clearances",
        {
            "tripId": trip_id,
            "tripVersion": 1,
            "checkpointId": cp_dep,
            "clearedAt": t0,
            "exceptedPeople": [],
            "reason": None,
            "clientId": str(uuid4()),
            "deviceId": "dev-1",
        },
        201,
    )
    record_consent(trips_db, trip_id)
    post(client, f"trips/{trip_id}/status", {"action": "start"}, 200)

    # 2. lrn2 joins at Museum arrival -> departure still expects 3, Museum arrival & later expect 4!
    post(
        client,
        "trip-movements",
        {
            "tripId": trip_id,
            "tripVersion": 1,
            "checkpointId": cp_arr,
            "personKind": "learner",
            "personRefId": lrn2,
            "kind": "joined",
            "recordedAt": t1,
            "clientId": str(uuid4()),
            "deviceId": "dev-1",
        },
        201,
    )
    jv = client.get(API + f"trips/{trip_id}/journey").json()
    assert jv["checkpoints"][0]["expectedCount"] == 3
    assert jv["checkpoints"][1]["expectedCount"] == 4
    assert any(p["refId"] == lrn2 for p in jv["checkpoints"][1]["people"])

    # Clear Museum arrival with all 4 present.
    for kind, ref in (
        ("learner", ids["learner"]),
        ("learner", lrn2),
        ("staff", ids["staff1"]),
        ("staff", ids["staff2"]),
    ):
        post(
            client,
            "trip-journey-marks",
            {
                "tripId": trip_id,
                "tripVersion": 1,
                "checkpointId": cp_arr,
                "personKind": kind,
                "personRefId": ref,
                "status": "present",
                "recordedAt": t1,
                "clientId": str(uuid4()),
                "deviceId": "dev-1",
            },
            201,
        )
    post(
        client,
        "trip-journey-clearances",
        {
            "tripId": trip_id,
            "tripVersion": 1,
            "checkpointId": cp_arr,
            "clearedAt": t1,
            "exceptedPeople": [],
            "reason": None,
            "clientId": str(uuid4()),
            "deviceId": "dev-1",
        },
        201,
    )

    # 3. Collector refusals for handover (court-restricted, expired, future, other child's collector, minor self).
    try:
        with trips_db.begin() as conn:
            conn.execute(
                text("""
                    INSERT INTO authorised_pickups
                    (id, tenant_id, learner_person_id, name, phone, relationship_label,
                     valid_from, valid_to, added_by_person_id)
                    VALUES
                    ('m66-exp-pu', :t, :p1, 'Expired Aunt', '+447700900111', 'Aunt', '2020-01-01', '2020-12-31', :g),
                    ('m66-fut-pu', :t, :p1, 'Future Uncle', '+447700900222', 'Uncle', '2099-01-01', NULL, :g),
                    ('m66-oth-pu', :t, :p2, 'Other Child Collector', '+447700900333', 'Friend', '2020-01-01', NULL, :g)
                """),
                {"t": TENANT_A, "p1": lrn1_person, "p2": lrn2_person, "g": guardian_person},
            )
            conn.execute(
                text("""
                    INSERT INTO guardian_relationships
                    (id, tenant_id, guardian_person_id, learner_person_id, kind, parental_responsibility,
                     lives_with_learner, contact_priority, pickup_right, court_order_note, effective_from)
                    VALUES
                    ('m66-court-rel', :t, :og, :p1, 'other', false, false, 9, 'court_restricted',
                     :note, '2020-01-01')
                """),
                {"t": TENANT_A, "og": other_guardian, "p1": lrn1_person, "note": "v1:1:YQ==:YQ=="},
            )

        for bad_kind, bad_ref, ver in (
            ("guardian", other_guardian, "photo_id"),
            ("authorised_person", "m66-exp-pu", "photo_id"),
            ("authorised_person", "m66-fut-pu", "photo_id"),
            ("authorised_person", "m66-oth-pu", "photo_id"),
            ("self", None, "self_confirmed"),
        ):
            r = post(
                client,
                "trip-movements",
                {
                    "tripId": trip_id,
                    "tripVersion": 1,
                    "checkpointId": cp_arr,
                    "personKind": "learner",
                    "personRefId": ids["learner"],
                    "kind": "handed_over",
                    "collectorKind": bad_kind,
                    "collectorRefId": bad_ref,
                    "verification": ver,
                    "recordedAt": t2,
                    "clientId": str(uuid4()),
                    "deviceId": "dev-1",
                },
                422,
            )
            text_err = str(r).lower()
            assert "court" not in text_err and "expired" not in text_err and "future" not in text_err

        # A learner who left school with the trip cannot be written off as "not travelling".
        gone = {
            "tripId": trip_id,
            "tripVersion": 1,
            "checkpointId": cp_arr,
            "personKind": "learner",
            "personRefId": ids["learner"],
            "kind": "not_travelling",
            "recordedAt": t2,
            "clientId": str(uuid4()),
            "deviceId": "dev-1",
        }
        post(client, "trip-movements", gone, 409)

        # A handover dated before a court restriction is refused once that restriction exists.
        with trips_db.begin() as conn:
            conn.execute(
                text("""
                    INSERT INTO guardian_relationships
                    (id, tenant_id, guardian_person_id, learner_person_id, kind, parental_responsibility,
                     lives_with_learner, contact_priority, pickup_right, court_order_note, effective_from)
                    VALUES ('m66-new-court', :t, :g, :p1, 'parent', false, false, 9, 'court_restricted',
                     :note, CURRENT_DATE - 1)
                """),
                {"t": TENANT_A, "g": guardian_person, "p1": lrn1_person, "note": "v1:1:YQ==:YQ=="},
            )
        back_dated = {
            **gone,
            "kind": "handed_over",
            "collectorKind": "guardian",
            "collectorRefId": guardian_person,
            "verification": "photo_id",
            "recordedAt": iso(now - timedelta(days=2)),
        }
        post(client, "trip-movements", back_dated, 422)
        with trips_db.begin() as conn:
            conn.execute(text("DELETE FROM guardian_relationships WHERE id = 'm66-new-court'"))

        # Valid guardian handover at Museum arrival -> Return bus expects 3, Museum arrival stays 4!
        post(
            client,
            "trip-movements",
            {
                "tripId": trip_id,
                "tripVersion": 1,
                "checkpointId": cp_arr,
                "personKind": "learner",
                "personRefId": ids["learner"],
                "kind": "handed_over",
                "collectorKind": "guardian",
                "collectorRefId": guardian_person,
                "verification": "photo_id",
                "recordedAt": t2,
                "clientId": str(uuid4()),
                "deviceId": "dev-1",
            },
            201,
        )
        jv = client.get(API + f"trips/{trip_id}/journey").json()
        assert jv["checkpoints"][1]["expectedCount"] == 4
        assert jv["checkpoints"][2]["expectedCount"] == 3
        assert all(p["refId"] != ids["learner"] for p in jv["checkpoints"][2]["people"])

        # The learner has already left with a guardian; a second handover is refused.
        post(client, "trip-movements", {**back_dated, "clientId": str(uuid4()), "recordedAt": t3}, 409)

        # 4. Hospital with staff2 removes BOTH lrn2 and staff2 from Return bus (only staff1 left -> 1)!
        post(
            client,
            "trip-movements",
            {
                "tripId": trip_id,
                "tripVersion": 1,
                "checkpointId": cp_bus,
                "personKind": "learner",
                "personRefId": lrn2,
                "kind": "hospital",
                "accompanyingStaffProfileId": ids["staff2"],
                "recordedAt": t3,
                "clientId": str(uuid4()),
                "deviceId": "dev-1",
            },
            201,
        )
        jv = client.get(API + f"trips/{trip_id}/journey").json()
        assert jv["checkpoints"][2]["expectedCount"] == 1
        assert [p["refId"] for p in jv["checkpoints"][2]["people"]] == [ids["staff1"]]

        # 5. Returned at Back at school brings lrn2 & staff2 back on expected list (3 expected at cp_ret).
        post(
            client,
            "trip-movements",
            {
                "tripId": trip_id,
                "tripVersion": 1,
                "checkpointId": cp_ret,
                "personKind": "learner",
                "personRefId": lrn2,
                "kind": "returned",
                "recordedAt": t4,
                "clientId": str(uuid4()),
                "deviceId": "dev-1",
            },
            201,
        )
        post(
            client,
            "trip-movements",
            {
                "tripId": trip_id,
                "tripVersion": 1,
                "checkpointId": cp_ret,
                "personKind": "staff",
                "personRefId": ids["staff2"],
                "kind": "returned",
                "recordedAt": t4,
                "clientId": str(uuid4()),
                "deviceId": "dev-1",
            },
            201,
        )
        jv = client.get(API + f"trips/{trip_id}/journey").json()
        assert jv["checkpoints"][2]["expectedCount"] == 1
        assert jv["checkpoints"][3]["expectedCount"] == 3

        # 6. Adult learner self-leave is permitted when is_minor = False.
        with trips_db.begin() as conn:
            conn.execute(text("UPDATE people SET is_minor = false WHERE id = :p"), {"p": lrn2_person})
        post(
            client,
            "trip-movements",
            {
                "tripId": trip_id,
                "tripVersion": 1,
                "checkpointId": cp_ret,
                "personKind": "learner",
                "personRefId": lrn2,
                "kind": "handed_over",
                "collectorKind": "self",
                "collectorRefId": None,
                "verification": "self_confirmed",
                "recordedAt": t5,
                "clientId": str(uuid4()),
                "deviceId": "dev-1",
            },
            201,
        )

        # 7. Append-only DB enforcement & audit check (zero person names in audit values).
        with pytest.raises(ProgrammingError, match="append-only"), trips_db.begin() as conn:
            conn.execute(text("UPDATE trip_movements SET kind = 'joined' WHERE trip_id = :id"), {"id": trip_id})
        with trips_db.connect() as conn:
            audits = conn.execute(
                text("SELECT action, changes FROM audit_events WHERE target_type = 'tripMovement'")
            ).all()
            assert audits
            for _, ch in audits:
                assert "Expired" not in str(ch) and "court" not in str(ch).lower()

        # 8. Families cannot read movements/cases (404).
        sign_in(client, kc, **GUARDIAN)
        assert client.get(API + f"trips/{trip_id}/movements").status_code == 404
        sign_in(client, kc, **PRIYA)
        assert client.get(API + f"trips/{trip_id}/movements").status_code == 404
    finally:
        with trips_db.begin() as conn:
            conn.execute(text("UPDATE people SET is_minor = :m WHERE id = :p"), {"m": orig_minor1, "p": lrn1_person})
            conn.execute(text("UPDATE people SET is_minor = :m WHERE id = :p"), {"m": orig_minor2, "p": lrn2_person})
            conn.execute(text("DELETE FROM authorised_pickups WHERE id IN ('m66-exp-pu','m66-fut-pu','m66-oth-pu')"))
            conn.execute(
                text("DELETE FROM guardian_relationships WHERE id IN ('m66-court-rel','m66-allow-rel','m66-new-court')")
            )
