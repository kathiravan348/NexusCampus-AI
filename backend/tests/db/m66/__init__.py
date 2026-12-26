"""M66 isolated trip test data."""

from collections.abc import Iterator

import pytest
from sqlalchemy import Connection, Engine, text

from tests.db.m64 import activities_db as activities_db


@pytest.fixture
def trips_db(activities_db: Engine) -> Iterator[Engine]:
    with activities_db.begin() as conn:
        enabled = conn.scalar(text("SELECT enabled FROM entitlements WHERE tenant_id = 'ten-nb' AND module_id = 'M66'"))
        conn.execute(
            text("""
                INSERT INTO entitlements
                SELECT (jsonb_populate_record(NULL::entitlements,
                    to_jsonb(e) || jsonb_build_object('module_id', 'M66', 'enabled', true))).*
                FROM entitlements e WHERE tenant_id = 'ten-nb' AND module_id = 'M64'
                ON CONFLICT (tenant_id, module_id) DO UPDATE SET enabled = true
            """)
        )
    try:
        yield activities_db
    finally:
        with activities_db.begin() as conn:
            if enabled is None:
                conn.execute(text("DELETE FROM entitlements WHERE tenant_id = 'ten-nb' AND module_id = 'M66'"))
            else:
                conn.execute(
                    text("UPDATE entitlements SET enabled = :enabled WHERE tenant_id = 'ten-nb' AND module_id = 'M66'"),
                    {"enabled": enabled},
                )
            append_only = (
                "trip_consents",
                "trip_payments",
                "trip_roll_calls",
                "trip_roll_call_marks",
                "trip_journey_marks",
                "trip_journey_clearances",
                "trip_placements",
                "trip_student_leader_marks",
                "trip_room_placements",
                "trip_movements",
                "trip_missing_cases",
                "trip_missing_case_actions",
                "trip_messages",
            )
            for table in append_only:
                conn.execute(text(f"ALTER TABLE {table} DISABLE TRIGGER {table}_append_only"))
            conn.execute(text("DELETE FROM guardian_relationships WHERE id LIKE 'm66-consent-%'"))
            for table in (
                "trip_messages",
                "trip_bus_papers",
                "trip_hired_buses",
                "trip_bus_drivers",
                "trip_bus_stops",
                "institution_driving_rules",
                "trip_missing_case_actions",
                "trip_missing_cases",
                "trip_movements",
                "trip_movement_settings",
                "trip_journey_clearances",
                "trip_journey_marks",
                "trip_student_leader_marks",
                "trip_room_placements",
                "trip_night_duties",
                "trip_stay_rooms",
                "trip_placements",
                "trip_groups",
                "trip_buses",
                "trip_journey_helpers",
                "trip_journey_checkpoints",
                "trip_roll_call_marks",
                "trip_roll_calls",
                "trip_consents",
                "trip_payments",
                "trip_consent_files",
                "risk_assessments",
                "trip_ai_drafts",
                "trip_versions",
                "trip_staff",
                "trip_learners",
                "trips",
            ):
                conn.execute(text(f"DELETE FROM {table}"))  # noqa: S608
            conn.execute(text("DELETE FROM learners WHERE id = 'm66-lrn-2'"))
            conn.execute(text("DELETE FROM vehicles WHERE id LIKE 'm66-veh-%'"))
            conn.execute(text("DELETE FROM notification_deliveries WHERE event_id LIKE 'tmg%'"))
            conn.execute(text("DELETE FROM domain_events_outbox WHERE event_type LIKE 'm66.tripMessage.%'"))
            conn.execute(text("DELETE FROM notification_templates WHERE event_type LIKE 'm66.tripMessage.%'"))
            for table in append_only:
                conn.execute(text(f"ALTER TABLE {table} ENABLE TRIGGER {table}_append_only"))


def school_vehicles(conn: Connection) -> tuple[str, str]:
    """Two own buses whose fitness runs past every trip in these tests."""
    ids = ("m66-veh-1", "m66-veh-2")
    for i, vehicle in enumerate(ids, start=1):
        conn.execute(
            text(
                "INSERT INTO vehicles (id, tenant_id, plate, seats, kind, fitness_certificate_expires_on, active) "
                "VALUES (:id, 'ten-nb', :plate, 50, 'bus', '2099-12-31', true) ON CONFLICT (id) DO NOTHING"
            ),
            {"id": vehicle, "plate": f"M66 {i}"},
        )
    return ids


def record_consent(db: Engine, trip_id: str) -> None:
    """Every signer of every learner says yes to the current version; a minor without a guardian gets one."""
    with db.begin() as conn:
        conn.execute(
            text("""
                INSERT INTO guardian_relationships
                    (id, tenant_id, guardian_person_id, learner_person_id, kind, parental_responsibility,
                     lives_with_learner, contact_priority, pickup_right, effective_from)
                SELECT 'm66-consent-' || l.id, l.tenant_id,
                    (SELECT min(person_id) FROM role_profiles WHERE tenant_id=l.tenant_id AND kind='guardian'),
                    l.person_id, 'parent', true, true, 1, 'allowed', '2000-01-01'
                FROM trip_learners tl JOIN learners l ON l.id=tl.learner_id JOIN people p ON p.id=l.person_id
                WHERE tl.trip_id=:trip AND p.is_minor AND NOT EXISTS (
                    SELECT 1 FROM guardian_relationships g WHERE g.learner_person_id=l.person_id
                    AND current_date BETWEEN g.effective_from AND coalesce(g.effective_to,'infinity'::date))
            """),
            {"trip": trip_id},
        )
        conn.execute(
            text("""
                INSERT INTO trip_consents (id, tenant_id, trip_id, trip_version, learner_id, guardian_person_id,
                    decision, medical_note_shared, at, signature_method)
                SELECT gen_random_uuid()::text, t.tenant_id, t.id, t.current_version, l.id,
                    coalesce(g.guardian_person_id, l.person_id), 'given', false, now(), 'portal_click'
                FROM trips t JOIN trip_learners tl ON tl.trip_id=t.id JOIN learners l ON l.id=tl.learner_id
                JOIN people p ON p.id=l.person_id
                LEFT JOIN guardian_relationships g ON p.is_minor AND g.learner_person_id=l.person_id
                    AND current_date BETWEEN g.effective_from AND coalesce(g.effective_to,'infinity'::date)
                WHERE t.id=:trip
            """),
            {"trip": trip_id},
        )


def trip_input(ids: dict[str, str]) -> dict[str, object]:
    return {
        "campusId": ids["campus"],
        "title": "Museum",
        "leaderStaffProfileId": ids["staff1"],
        "staffStaffProfileIds": [],
        "learnerIds": [ids["learner"]],
    }


def version_input() -> dict[str, object]:
    return {
        "departsAt": "2026-12-20T07:00:00Z",
        "returnsAt": "2026-12-20T12:00:00Z",
        "destination": "Museum",
        "itinerary": [{"at": "2026-12-20T09:00:00Z", "place": "Museum", "activity": "Visit"}],
        "costPerLearner": 100,
        "currency": "INR",
        "changeSummary": None,
    }


@pytest.fixture
def minor_participant(trips_db: Engine) -> Iterator[None]:
    from tests.db.m60 import TENANT_A, tenant_ids

    with trips_db.begin() as conn:
        ids = tenant_ids(conn, TENANT_A)
        person = conn.scalar(text("SELECT person_id FROM learners WHERE id=:learner"), ids)
        original = conn.scalar(text("SELECT is_minor FROM people WHERE id=:p"), {"p": person})
        conn.execute(text("UPDATE people SET is_minor=true WHERE id=:p"), {"p": person})
    try:
        yield
    finally:
        with trips_db.begin() as conn:
            conn.execute(text("UPDATE people SET is_minor=:flag WHERE id=:p"), {"flag": original, "p": person})
