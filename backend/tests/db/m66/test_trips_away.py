"""M17 class attendance days-away suggestions from M66 trips (NEX-836, ENH-M17-007)."""

from datetime import UTC, date, datetime
from uuid import uuid4
from zoneinfo import ZoneInfo

from fastapi.testclient import TestClient
from sqlalchemy import Connection, Engine, text

from tests.db.m52 import manager, post
from tests.db.m60 import API, TENANT_A, TENANT_B, tenant_ids
from tests.db.m64 import activities_db as activities_db
from tests.db.m66 import minor_participant as minor_participant
from tests.db.m66 import record_consent, trip_input, version_input
from tests.db.m66 import trips_db as trips_db
from tests.db.m66.test_trips_groups import ensure_second_learner
from tests.db.m66.test_trips_journey import iso, jpost
from tests.fake_keycloak import FakeKeycloak


def _seed_sessions(conn: Connection, ids: dict[str, str], ids_b: dict[str, str], day: date) -> dict[str, str]:
    cal_id = str(
        conn.scalar(
            text("SELECT id FROM academic_calendars WHERE tenant_id = :t AND institution_id = :i LIMIT 1"),
            {"t": TENANT_A, "i": ids["institution"]},
        )
    )
    conn.execute(
        text(
            "INSERT INTO programs (id, tenant_id, institution_id, code, name, kind, active) "
            "VALUES ('m66-away-pr', :t, :i, 'AWY', 'Away Program', 'course', true) ON CONFLICT (id) DO NOTHING"
        ),
        {"t": TENANT_A, "i": ids["institution"]},
    )
    conn.execute(
        text(
            "INSERT INTO class_groups (id, tenant_id, institution_id, campus_id, academic_year_id, program_id, "
            "kind, code, name) VALUES ('m66-away-cg', :t, :i, :c, :cal, 'm66-away-pr', 'group', 'AWY1', 'Away Class') "
            "ON CONFLICT (id) DO NOTHING"
        ),
        {"t": TENANT_A, "i": ids["institution"], "c": ids["campus"], "cal": cal_id},
    )
    conn.execute(
        text(
            "INSERT INTO subjects (id, tenant_id, institution_id, code, name, kind, active) "
            "VALUES ('m66-away-sub', :t, :i, 'AWYS', 'Away Subject', 'core', true) ON CONFLICT (id) DO NOTHING"
        ),
        {"t": TENANT_A, "i": ids["institution"]},
    )
    conn.execute(
        text(
            "INSERT INTO subject_offerings (id, tenant_id, academic_year_id, class_group_id, subject_id, "
            "staff_profile_ids) VALUES ('m66-away-so', :t, :cal, 'm66-away-cg', 'm66-away-sub', ARRAY[:st]) "
            "ON CONFLICT (id) DO NOTHING"
        ),
        {"t": TENANT_A, "cal": cal_id, "st": ids["staff1"]},
    )
    # Two learners enrolled in m66-away-cg: learner 1 (existing) and shared second learner.
    lrn2 = ensure_second_learner(conn)
    for idx, lid in enumerate((ids["learner"], lrn2), start=1):
        conn.execute(
            text(
                "INSERT INTO enrolments (id, tenant_id, learner_id, program_id, class_group_id, academic_year_id, "
                "status, effective_from, roll_number) VALUES (:id, :t, :l, 'm66-away-pr', 'm66-away-cg', :cal, "
                "'active', '2025-01-01', :r) ON CONFLICT (id) DO NOTHING"
            ),
            {"id": f"m66-away-enr-{idx}", "t": TENANT_A, "l": lid, "cal": cal_id, "r": str(idx)},
        )

    weekday = day.isoweekday()
    # Period slots in campus local time: 08:00-09:00 (before), 10:30-11:30 (during), 16:00-17:00 (after).
    for sid, start_t, end_t in (
        ("m66-slot-before", "08:00", "09:00"),
        ("m66-slot-during", "10:30", "11:30"),
        ("m66-slot-after", "16:00", "17:00"),
    ):
        conn.execute(
            text(
                "INSERT INTO timetable_slots (id, tenant_id, academic_year_id, subject_offering_id, weekday, "
                '"start", "end", published, staff_profile_ids, effective_from) '
                "VALUES (:id, :t, :cal, 'm66-away-so', :wd, :st, :en, true, ARRAY[:staff], '2025-01-01') "
                "ON CONFLICT (id) DO NOTHING"
            ),
            {
                "id": sid,
                "t": TENANT_A,
                "cal": cal_id,
                "wd": weekday,
                "st": start_t,
                "en": end_t,
                "staff": ids["staff1"],
            },
        )

    for ses_id, mode, slot_id in (
        ("m66-ses-daily", "daily", None),
        ("m66-ses-before", "period", "m66-slot-before"),
        ("m66-ses-during", "period", "m66-slot-during"),
        ("m66-ses-after", "period", "m66-slot-after"),
    ):
        conn.execute(
            text(
                "INSERT INTO attendance_sessions (id, tenant_id, institution_id, mode, date, class_group_id, "
                "timetable_slot_id, status) VALUES (:id, :t, :i, :m, :d, 'm66-away-cg', :slot, 'open') "
                "ON CONFLICT (id) DO NOTHING"
            ),
            {"id": ses_id, "t": TENANT_A, "i": ids["institution"], "m": mode, "d": day, "slot": slot_id},
        )

    # Another tenant's session to prove 404 isolation.
    conn.execute(
        text(
            "INSERT INTO attendance_sessions (id, tenant_id, institution_id, mode, date, class_group_id, "
            "timetable_slot_id, status) VALUES ('m66-ses-other', :tb, :ib, 'daily', :d, NULL, NULL, 'open') "
            "ON CONFLICT (id) DO NOTHING"
        ),
        {"tb": TENANT_B, "ib": ids_b["institution"], "d": day},
    )
    return {
        "daily": "m66-ses-daily",
        "before": "m66-ses-before",
        "during": "m66-ses-during",
        "after": "m66-ses-after",
        "other": "m66-ses-other",
    }


def _guardian(conn: Connection, rel_id: str, guardian: str, learner_person: str) -> None:
    conn.execute(
        text(
            "INSERT INTO guardian_relationships (id, tenant_id, guardian_person_id, learner_person_id, kind, "
            "parental_responsibility, lives_with_learner, contact_priority, pickup_right, effective_from) "
            "VALUES (:id, :t, :g, :lp, 'parent', true, false, 8, 'allowed', '2020-01-01')"
        ),
        {"id": rel_id, "t": TENANT_A, "g": guardian, "lp": learner_person},
    )


def _cleanup_sessions(conn: Connection) -> None:
    for stmt in (
        "DELETE FROM guardian_relationships WHERE id LIKE 'm66-away-rel-%'",
        "DELETE FROM attendance_marks WHERE session_id LIKE 'm66-ses-%'",
        "DELETE FROM attendance_sessions WHERE id LIKE 'm66-ses-%'",
        "DELETE FROM timetable_slots WHERE id LIKE 'm66-slot-%'",
        "DELETE FROM enrolments WHERE id LIKE 'm66-away-enr-%'",
        "DELETE FROM subject_offerings WHERE id = 'm66-away-so'",
        "DELETE FROM subjects WHERE id = 'm66-away-sub'",
        "DELETE FROM class_groups WHERE id = 'm66-away-cg'",
        "DELETE FROM programs WHERE id = 'm66-away-pr'",
    ):
        conn.execute(text(stmt))


def test_days_away_suggestions_rules_privacy_and_isolation(
    client: TestClient, kc: FakeKeycloak, trips_db: Engine, minor_participant: None
) -> None:
    manager(client, kc)
    day = date(2026, 12, 20)
    with trips_db.begin() as conn:
        ids = tenant_ids(conn, TENANT_A)
        ids_b = tenant_ids(conn, TENANT_B)
        ids["institution"] = str(
            conn.scalar(text("SELECT institution_id FROM campuses WHERE id = :c"), {"c": ids["campus"]})
        )
        ids_b["institution"] = str(
            conn.scalar(text("SELECT institution_id FROM campuses WHERE id = :c"), {"c": ids_b["campus"]})
        )
        zone = str(
            conn.scalar(
                text(
                    "SELECT COALESCE(c.time_zone, i.time_zone) "
                    "FROM campuses c JOIN institutions i ON i.id = c.institution_id WHERE c.id = :c"
                ),
                {"c": ids["campus"]},
            )
        )
        ses = _seed_sessions(conn, ids, ids_b, day)
        for mod in ("M17", "M66"):
            conn.execute(
                text("UPDATE entitlements SET enabled = true WHERE tenant_id = :t AND module_id = :m"),
                {"t": TENANT_A, "m": mod},
            )

    tz = ZoneInfo(zone)
    departs = datetime(2026, 12, 20, 10, 0, tzinfo=tz).astimezone(UTC)
    returns = datetime(2026, 12, 20, 15, 0, tzinfo=tz).astimezone(UTC)

    try:
        # Build a running trip with both learner 1 and learner 2.
        trip = jpost(
            client,
            "trips",
            {
                "trip": {
                    **trip_input(ids),
                    "learnerIds": [ids["learner"], "m66-lrn-2"],
                    "staffStaffProfileIds": [ids["staff2"]],
                },
                "version": {
                    **version_input(),
                    "departsAt": iso(departs),
                    "returnsAt": iso(returns),
                    "destination": "Secret Botanical Gardens",
                    "itinerary": [{"at": iso(departs), "place": "Gate", "activity": "Leave"}],
                },
            },
            201,
        )
        trip_id = str(trip["id"])
        risk = jpost(
            client,
            "risk-assessments",
            {
                "tripId": trip_id,
                "hazards": [{"hazard": "Road", "likelihood": 2, "severity": 2, "controls": "Seatbelts"}],
            },
            201,
        )
        post(client, f"risk-assessments/{risk['id']}/approve", {}, 200)
        post(client, f"trips/{trip_id}/status", {"action": "open_consent"}, 200)

        # Guardian (or adult learner) gives consent ONLY for learner 1 (learner 2 has NO consent).
        with trips_db.begin() as conn:
            learner_person = conn.execute(
                text("SELECT p.id, p.is_minor FROM people p JOIN learners l ON l.person_id = p.id WHERE l.id = :l"),
                {"l": ids["learner"]},
            ).one()
            signer_person_id, other = conn.scalars(
                text(
                    "SELECT DISTINCT person_id FROM role_profiles WHERE tenant_id = :t AND kind = 'guardian' "
                    "ORDER BY person_id LIMIT 2"
                ),
                {"t": TENANT_A},
            ).all()
            _guardian(conn, "m66-away-rel-1", signer_person_id, learner_person[0])
            conn.execute(
                text(
                    "INSERT INTO trip_consents (id, tenant_id, trip_id, trip_version, learner_id, "
                    "guardian_person_id, decision, medical_note_shared, at, signature_method, paper_file_id) "
                    "VALUES (:id, :t, :trip, 1, :l, :gp, 'given', false, now(), 'portal_click', NULL)"
                ),
                {
                    "id": f"tc-{uuid4()}",
                    "t": TENANT_A,
                    "trip": trip_id,
                    "l": ids["learner"],
                    "gp": signer_person_id,
                },
            )

        # Manager confirms, plans checkpoints, confirms learner 1 & 2 present, clears departure, starts.
        # The trip waits for learner 2, whose family then says yes and takes it back once the trip runs.
        post(client, f"trips/{trip_id}/status", {"action": "confirm"}, 409)
        record_consent(trips_db, trip_id)
        post(client, f"trips/{trip_id}/status", {"action": "confirm"}, 200)
        plan = jpost(
            client,
            f"trips/{trip_id}/journey/plan",
            {
                "tripVersion": 1,
                "checkpoints": [
                    {"kind": "departure", "name": "School gate", "place": "Gate", "plannedAt": iso(departs)},
                    {"kind": "stop", "name": "Midway stop", "place": "Rest area", "plannedAt": iso(departs)},
                    {"kind": "activity", "name": "Garden walk", "place": "Gardens", "plannedAt": iso(departs)},
                ],
                "helpers": [],
            },
            200,
        )
        dep_cp = plan["checkpoints"][0]["id"]
        stop_cp = plan["checkpoints"][1]["id"]
        next_cp = plan["checkpoints"][2]["id"]
        now_iso = iso(datetime.now(UTC))
        for kind, ref in (
            ("learner", ids["learner"]),
            ("learner", "m66-lrn-2"),
            ("staff", ids["staff1"]),
            ("staff", ids["staff2"]),
        ):
            jpost(
                client,
                "trip-journey-marks",
                {
                    "tripId": trip_id,
                    "tripVersion": 1,
                    "checkpointId": dep_cp,
                    "personKind": kind,
                    "personRefId": ref,
                    "status": "present",
                    "recordedAt": now_iso,
                    "clientId": str(uuid4()),
                    "deviceId": "dev-away-1",
                },
                201,
            )
        jpost(
            client,
            "trip-journey-clearances",
            {
                "tripId": trip_id,
                "tripVersion": 1,
                "checkpointId": dep_cp,
                "clearedAt": now_iso,
                "exceptedPeople": [],
                "reason": None,
                "clientId": str(uuid4()),
                "deviceId": "dev-away-1",
            },
            201,
        )
        post(client, f"trips/{trip_id}/status", {"action": "start"}, 200)
        with trips_db.begin() as conn:
            conn.execute(
                text(
                    "INSERT INTO trip_consents (id, tenant_id, trip_id, trip_version, learner_id, "
                    "guardian_person_id, decision, medical_note_shared, at, signature_method) "
                    "SELECT gen_random_uuid()::text, tenant_id, trip_id, trip_version, learner_id, "
                    "guardian_person_id, 'withdrawn', false, now(), 'portal_click' FROM trip_consents "
                    "WHERE trip_id=:trip AND learner_id<>:l"
                ),
                {"trip": trip_id, "l": ids["learner"]},
            )

        # 1. During-period session suggests ONLY learner 1 (consented, present), not learner 2 (withdrawn).
        # Privacy check: only learnerId and suggestedStatus ('excused'), no destination/health/consent/payment.
        during = client.get(f"{API}attendance-sessions/{ses['during']}/days-away")
        assert during.status_code == 200, during.text
        items = during.json()["items"]
        assert items == [{"learnerId": ids["learner"], "suggestedStatus": "excused"}]
        assert "Secret Botanical Gardens" not in during.text
        assert set(items[0].keys()) == {"learnerId", "suggestedStatus"}

        # Suggestion NEVER writes an attendance mark automatically.
        marks = client.get(f"{API}attendance-sessions/{ses['during']}/marks")
        assert marks.status_code == 200
        assert marks.json()["items"] == []

        # 2. Periods before departure (08:00-09:00) and after return (16:00-17:00) in campus TZ give NO suggestion!
        assert client.get(f"{API}attendance-sessions/{ses['before']}/days-away").json()["items"] == []
        assert client.get(f"{API}attendance-sessions/{ses['after']}/days-away").json()["items"] == []
        # Daily session covering that date includes learner 1.
        assert client.get(f"{API}attendance-sessions/{ses['daily']}/days-away").json()["items"] == [
            {"learnerId": ids["learner"], "suggestedStatus": "excused"}
        ]

        # 3. Another tenant's session returns 404.
        assert client.get(f"{API}attendance-sessions/{ses['other']}/days-away").status_code == 404

        # 4. Marking learner 1 missing at stop_cp removes them from suggestions!
        jpost(
            client,
            "trip-journey-marks",
            {
                "tripId": trip_id,
                "tripVersion": 1,
                "checkpointId": stop_cp,
                "personKind": "learner",
                "personRefId": ids["learner"],
                "status": "missing",
                "recordedAt": iso(datetime.now(UTC)),
                "clientId": str(uuid4()),
                "deviceId": "dev-away-1",
            },
            201,
        )
        assert client.get(f"{API}attendance-sessions/{ses['during']}/days-away").json()["items"] == []

        # Close missing case as found and mark learner 1 present again -> returns to suggestions.
        mv_view = client.get(f"{API}trips/{trip_id}/movements").json()
        case_id = mv_view["missingCases"][0]["id"]
        jpost(
            client,
            f"trip-missing-cases/{case_id}/actions",
            {
                "kind": "closed_found",
                "checkpointId": stop_cp,
                "at": iso(datetime.now(UTC)),
                "clientId": str(uuid4()),
                "deviceId": "dev-away-1",
            },
            201,
        )
        # Still NOT suggested until re-marked present!
        assert client.get(f"{API}attendance-sessions/{ses['during']}/days-away").json()["items"] == []
        jpost(
            client,
            "trip-journey-marks",
            {
                "tripId": trip_id,
                "tripVersion": 1,
                "checkpointId": stop_cp,
                "personKind": "learner",
                "personRefId": ids["learner"],
                "status": "present",
                "recordedAt": iso(datetime.now(UTC)),
                "clientId": str(uuid4()),
                "deviceId": "dev-away-1",
            },
            201,
        )
        assert client.get(f"{API}attendance-sessions/{ses['during']}/days-away").json()["items"] == [
            {"learnerId": ids["learner"], "suggestedStatus": "excused"}
        ]

        # A later count that was cleared without this learner takes the suggestion away until they are seen again.
        with trips_db.begin() as conn:
            conn.execute(
                text(
                    "INSERT INTO trip_journey_clearances (id, tenant_id, trip_id, trip_version, checkpoint_id, "
                    "cleared_by_staff_profile_id, cleared_at, excepted_people, client_id, device_id) "
                    "VALUES ('m66-away-clear', :t, :trip, 1, :cp, :st, now(), '[]', :client, 'dev-9')"
                ),
                {"t": TENANT_A, "trip": trip_id, "cp": next_cp, "st": ids["staff1"], "client": str(uuid4())},
            )
        assert client.get(f"{API}attendance-sessions/{ses['during']}/days-away").json()["items"] == []
        jpost(
            client,
            "trip-journey-marks",
            {
                "tripId": trip_id,
                "tripVersion": 1,
                "checkpointId": next_cp,
                "personKind": "learner",
                "personRefId": ids["learner"],
                "status": "present",
                "recordedAt": iso(datetime.now(UTC)),
                "clientId": str(uuid4()),
                "deviceId": "dev-away-1",
            },
            201,
        )
        assert len(client.get(f"{API}attendance-sessions/{ses['during']}/days-away").json()["items"]) == 1

        # One guardian's refusal counts as no, even when the other guardian said yes later.
        with trips_db.begin() as conn:
            _guardian(conn, "m66-away-rel-2", other, learner_person[0])
            conn.execute(
                text(
                    "INSERT INTO trip_consents (id, tenant_id, trip_id, trip_version, learner_id, "
                    "guardian_person_id, decision, medical_note_shared, at, signature_method, paper_file_id) "
                    "VALUES ('m66-away-no', :t, :trip, 1, :l, :gp, 'refused', false, now() - interval '1 day', "
                    "'portal_click', NULL)"
                ),
                {"t": TENANT_A, "trip": trip_id, "l": ids["learner"], "gp": other},
            )
        assert client.get(f"{API}attendance-sessions/{ses['during']}/days-away").json()["items"] == []
        with trips_db.begin() as conn:
            conn.execute(text("DELETE FROM guardian_relationships WHERE id = 'm66-away-rel-2'"))

        # 5. Going to hospital removes learner 1 from suggestions.
        jpost(
            client,
            "trip-movements",
            {
                "tripId": trip_id,
                "tripVersion": 1,
                "checkpointId": stop_cp,
                "personKind": "learner",
                "personRefId": ids["learner"],
                "kind": "hospital",
                "accompanyingStaffProfileId": ids["staff2"],
                "recordedAt": iso(datetime.now(UTC)),
                "clientId": str(uuid4()),
                "deviceId": "dev-away-1",
            },
            201,
        )
        assert client.get(f"{API}attendance-sessions/{ses['during']}/days-away").json()["items"] == []

        # Return learner to trip -> suggested again; then cancel trip -> suggestion disappears!
        jpost(
            client,
            "trip-movements",
            {
                "tripId": trip_id,
                "tripVersion": 1,
                "checkpointId": stop_cp,
                "personKind": "learner",
                "personRefId": ids["learner"],
                "kind": "returned",
                "recordedAt": iso(datetime.now(UTC)),
                "clientId": str(uuid4()),
                "deviceId": "dev-away-1",
            },
            201,
        )
        assert client.get(f"{API}attendance-sessions/{ses['during']}/days-away").json()["items"] == [
            {"learnerId": ids["learner"], "suggestedStatus": "excused"}
        ]
        post(client, f"trips/{trip_id}/status", {"action": "cancel"}, 200)
        assert client.get(f"{API}attendance-sessions/{ses['during']}/days-away").json()["items"] == []
    finally:
        with trips_db.begin() as conn:
            _cleanup_sessions(conn)
