"""M66 missing-learner cases: short count, replay, family call, close and M85 escalation (NEX-834)."""

from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from sqlalchemy.exc import ProgrammingError

from tests.db.auth_fixtures import sign_in
from tests.db.m52 import manager, post
from tests.db.m60 import API, GUARDIAN, TENANT_A, grant_role_permission, revoke_role_permission, tenant_ids
from tests.db.m64 import activities_db as activities_db
from tests.db.m66 import trips_db as trips_db
from tests.db.m66.test_trips_groups import ensure_second_learner
from tests.db.m66.test_trips_journey import iso, jpost, sign_as
from tests.db.m66.test_trips_movements import _setup_confirmed_trip
from tests.fake_keycloak import FakeKeycloak


def test_missing_case_replay_family_call_close_and_m85_escalation(
    client: TestClient, kc: FakeKeycloak, trips_db: Engine
) -> None:
    manager(client, kc)
    with trips_db.begin() as conn:
        ids = tenant_ids(conn, TENANT_A)
        lrn2 = ensure_second_learner(conn)
        staff2_user = conn.execute(
            text("SELECT u.id, u.email FROM users u JOIN role_profiles rp ON rp.person_id=u.person_id WHERE rp.id=:rp"),
            {"rp": ids["staff2"]},
        ).one()
        lrn1_name = str(
            conn.scalar(
                text(
                    "SELECT COALESCE(preferred_name, legal_name) "
                    "FROM people p JOIN learners l ON l.person_id=p.id WHERE l.id=:l"
                ),
                {"l": ids["learner"]},
            )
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
                {"kind": "stop", "name": "Park stop", "place": "City Park"},
            ],
            "helpers": [],
        },
        200,
    )
    cp_dep, cp_stop = plan["checkpoints"][0]["id"], plan["checkpoints"][1]["id"]

    # Per-trip timer setting (5-120, default 15).
    mv = client.get(API + f"trips/{trip_id}/movements").json()
    assert mv["missingAlertMinutes"] == 15
    assert len(mv["steps"]) >= 3
    assert len(mv["staffCallList"]) == 2
    post(client, f"trips/{trip_id}/missing-setting", {"missingAlertMinutes": 4}, 422)
    post(client, f"trips/{trip_id}/missing-setting", {"missingAlertMinutes": 121}, 422)
    mv = post(client, f"trips/{trip_id}/missing-setting", {"missingAlertMinutes": 20}, 200)
    assert mv["missingAlertMinutes"] == 20

    now = datetime.now(UTC)
    t0, t1, t2, t3 = (
        iso(now - timedelta(minutes=45)),
        iso(now - timedelta(minutes=25)),
        iso(now - timedelta(minutes=20)),
        iso(now - timedelta(minutes=15)),
    )

    # Confirm lrn1 at departure so last_confirmed_checkpoint is School gate.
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

    # Mark lrn1 missing at Park stop (simulating offline capture + replay) -> makes ONE case, not two.
    short_client = str(uuid4())
    short_mark = {
        "tripId": trip_id,
        "tripVersion": 1,
        "checkpointId": cp_stop,
        "personKind": "learner",
        "personRefId": ids["learner"],
        "status": "missing",
        "recordedAt": t1,
        "clientId": short_client,
        "deviceId": "dev-1",
    }
    post(client, "trip-journey-marks", short_mark, 201)
    post(client, "trip-journey-marks", short_mark, 200)
    # Even a second missing mark for the same learner reuses the single open case.
    post(client, "trip-journey-marks", {**short_mark, "clientId": str(uuid4()), "recordedAt": t2}, 201)

    mv = client.get(API + f"trips/{trip_id}/movements").json()
    assert len(mv["missingCases"]) == 1
    case = mv["missingCases"][0]
    case_id = case["id"]
    assert case["status"] == "open"
    assert case["lastConfirmedCheckpointId"] == cp_dep
    assert case["lastConfirmedAt"] is not None

    # Family call: one named staff claims, another cannot overwrite, claimer marks made.
    post(
        client,
        f"trip-missing-cases/{case_id}/actions",
        {"kind": "family_call_claimed", "at": t2, "clientId": str(uuid4()), "deviceId": "dev-1"},
        201,
    )
    sign_as(client, kc, tenant=TENANT_A, email=str(staff2_user.email), sub=str(staff2_user.id))
    post(
        client,
        f"trip-missing-cases/{case_id}/actions",
        {"kind": "family_call_claimed", "at": t2, "clientId": str(uuid4()), "deviceId": "dev-2"},
        409,
    )
    post(
        client,
        f"trip-missing-cases/{case_id}/actions",
        {"kind": "family_call_made", "at": t3, "clientId": str(uuid4()), "deviceId": "dev-2"},
        409,
    )

    # Without m85.emergency.manage, staff2 sees canStartEmergency=False and escalation is 403.
    mv_s2 = client.get(API + f"trips/{trip_id}/movements").json()
    assert mv_s2["canStartEmergency"] is False
    post(
        client,
        f"trip-missing-cases/{case_id}/escalate",
        {"confirmedTwice": True, "clientId": str(uuid4()), "deviceId": "dev-2"},
        403,
    )

    # Manager completes family call and closes case as found -> checkpoint mark stays 'missing' (never auto-'present').
    manager(client, kc)
    made_body = {"kind": "family_call_made", "at": t3, "clientId": str(uuid4()), "deviceId": "dev-1"}
    post(client, f"trip-missing-cases/{case_id}/actions", made_body, 201)
    post(client, f"trip-missing-cases/{case_id}/actions", made_body, 200)
    mv = post(
        client,
        f"trip-missing-cases/{case_id}/actions",
        {"kind": "closed_found", "at": t3, "checkpointId": cp_stop, "clientId": str(uuid4()), "deviceId": "dev-1"},
        201,
    )
    assert mv["missingCases"][0]["status"] == "found"
    assert mv["missingCases"][0]["foundCheckpointId"] == cp_stop
    jv = client.get(API + f"trips/{trip_id}/journey").json()
    stop_person = next(p for p in jv["checkpoints"][1]["people"] if p["refId"] == ids["learner"])
    assert stop_person["status"] == "missing"

    # An offline "missing" mark made before the case was closed joins that case; it does not start a new alert.
    post(
        client,
        "trip-journey-marks",
        {
            "tripId": trip_id,
            "tripVersion": 1,
            "checkpointId": cp_stop,
            "personKind": "learner",
            "personRefId": ids["learner"],
            "status": "missing",
            "recordedAt": t2,
            "clientId": str(uuid4()),
            "deviceId": "dev-9",
        },
        201,
    )
    mv = client.get(API + f"trips/{trip_id}/movements").json()
    assert [c["status"] for c in mv["missingCases"]] == ["found"]

    # Second missing case (lrn2): test two-confirmation M85 escalation & linking active campus emergency.
    post(
        client,
        "trip-journey-marks",
        {
            "tripId": trip_id,
            "tripVersion": 1,
            "checkpointId": cp_stop,
            "personKind": "learner",
            "personRefId": lrn2,
            "status": "missing",
            "recordedAt": t2,
            "clientId": str(uuid4()),
            "deviceId": "dev-1",
        },
        201,
    )
    mv = client.get(API + f"trips/{trip_id}/movements").json()
    case2 = next(c for c in mv["missingCases"] if c["personRefId"] == lrn2)
    case2_id = case2["id"]
    # Single confirmation (confirmedTwice=False) refused.
    post(
        client,
        f"trip-missing-cases/{case2_id}/escalate",
        {"confirmedTwice": False, "clientId": str(uuid4()), "deviceId": "dev-1"},
        422,
    )
    # With M85 enabled & m85.emergency.manage, double confirmation starts real M85 event with no learner name.
    with trips_db.begin() as conn:
        m85_prev = conn.scalar(
            text("SELECT enabled FROM entitlements WHERE tenant_id = :t AND module_id = 'M85'"), {"t": TENANT_A}
        )
        conn.execute(
            text("""
                INSERT INTO entitlements
                SELECT (jsonb_populate_record(NULL::entitlements,
                    to_jsonb(e) || jsonb_build_object('module_id', 'M85', 'enabled', true))).*
                FROM entitlements e WHERE tenant_id = :t AND module_id = 'M66'
                ON CONFLICT (tenant_id, module_id) DO UPDATE SET enabled = true
            """),
            {"t": TENANT_A},
        )
        grant_role_permission(conn, TENANT_A, "role-nb-admin", "m85.emergency.manage")
    try:
        mv = post(
            client,
            f"trip-missing-cases/{case2_id}/escalate",
            {"confirmedTwice": True, "clientId": str(uuid4()), "deviceId": "dev-1"},
            200,
        )
        em_id = next(c["emergencyEventId"] for c in mv["missingCases"] if c["id"] == case2_id)
        assert em_id is not None
        with trips_db.connect() as conn:
            em = conn.execute(
                text("SELECT mode, status, title FROM emergency_events WHERE id = :id"), {"id": em_id}
            ).one()
            assert em.mode == "real" and em.status == "active"
            assert lrn1_name not in em.title

        # Close case2 as handed to emergency.
        mv = post(
            client,
            f"trip-missing-cases/{case2_id}/actions",
            {"kind": "closed_emergency", "at": iso(now), "clientId": str(uuid4()), "deviceId": "dev-1"},
            201,
        )
        assert next(c["status"] for c in mv["missingCases"] if c["id"] == case2_id) == "handed_to_emergency"

        # Append-only DB triggers & families 404 & no names in audit.
        for tbl in ("trip_missing_cases", "trip_missing_case_actions"):
            with pytest.raises(ProgrammingError, match="append-only"), trips_db.begin() as conn:
                conn.execute(text(f"DELETE FROM {tbl} WHERE tenant_id = :t"), {"t": TENANT_A})  # noqa: S608
        with trips_db.connect() as conn:
            audits = conn.execute(
                text(
                    "SELECT changes FROM audit_events WHERE target_type IN ('tripMissingCase','tripMissingCaseAction')"
                )
            ).all()
            assert audits and all(lrn1_name not in str(ch) for (ch,) in audits)
        sign_in(client, kc, **GUARDIAN)
        assert client.get(API + f"trips/{trip_id}/movements").status_code == 404
    finally:
        with trips_db.begin() as conn:
            revoke_role_permission(conn, TENANT_A, "role-nb-admin", "m85.emergency.manage")
            if m85_prev is None:
                conn.execute(
                    text("DELETE FROM entitlements WHERE tenant_id = :t AND module_id = 'M85'"), {"t": TENANT_A}
                )
            else:
                conn.execute(
                    text("UPDATE entitlements SET enabled = :en WHERE tenant_id = :t AND module_id = 'M85'"),
                    {"en": m85_prev, "t": TENANT_A},
                )
            conn.execute(
                text("UPDATE emergency_events SET status = 'cancelled', ended_at = now() WHERE status = 'active'")
            )
