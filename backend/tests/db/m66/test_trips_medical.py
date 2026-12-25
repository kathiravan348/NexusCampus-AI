"""Trip medical summary access and consent window."""

import asyncio
from datetime import UTC, datetime
from typing import cast

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.vault import key_name
from nexus.modules.m66 import medical
from tests.db.auth_fixtures import sign_in
from tests.db.m52 import manager, post
from tests.db.m60 import (
    API,
    GUARDIAN,
    TEACHER,
    TENANT_A,
    TENANT_B,
    grant_role_permission,
    revoke_role_permission,
    tenant_ids,
)
from tests.db.m64 import activities_db as activities_db
from tests.db.m66 import minor_participant as minor_participant
from tests.db.m66 import trip_input, version_input
from tests.db.m66 import trips_db as trips_db
from tests.fake_keycloak import FakeKeycloak


@pytest.mark.usefixtures("minor_participant")
def test_medical_summary(
    client: TestClient, kc: FakeKeycloak, trips_db: Engine, monkeypatch: pytest.MonkeyPatch
) -> None:
    manager(client, kc)
    role = "role-nb-teacher"
    permissions = ("m66.trips.read", "m66.rollcall.record")
    with trips_db.begin() as conn:
        ids = tenant_ids(conn, TENANT_A)
        other_ids = tenant_ids(conn, TENANT_B)
        conn.execute(
            text("""
            INSERT INTO trips (id, tenant_id, campus_id, title, leader_staff_profile_id, current_version,
                status, created_at, updated_at)
            VALUES ('med-foreign-trip', :tenant, :campus, 'Other trip', :staff1, 1, 'confirmed', now(), now())
        """),
            {"tenant": TENANT_B, **other_ids},
        )
        teacher = conn.scalar(
            text("""
            SELECT p.id FROM role_profiles p JOIN users u ON u.person_id = p.person_id
            WHERE u.email = :email AND p.kind = 'staff' AND p.status = 'active'
        """),
            {"email": TEACHER["email"]},
        )
        assert teacher is not None
        held = set(
            conn.scalars(
                text("""
            SELECT permission_code FROM role_permissions WHERE tenant_id = 'ten-nb' AND role_id = :role
        """),
                {"role": role},
            )
        )
        for permission in permissions:
            if permission not in held:
                grant_role_permission(conn, TENANT_A, role, permission)
    try:
        trip = post(
            client,
            "trips",
            {"trip": {**trip_input(ids), "leaderStaffProfileId": teacher}, "version": version_input()},
            201,
        )
        path = API + f"trip-medical-summaries?tripId={trip['id']}"
        cipher: FieldCipher = cast(FastAPI, client.app).state.field_cipher
        sealed = {
            field: asyncio.run(cipher.encrypt(key_name(TENANT_A, "field_health"), f"medication_orders.{field}", value))
            for field, value in {
                "name": "Sample medicine",
                "dose": "One tablet",
                "instructions": "With water",
                "stored_at": "Shelf",
            }.items()
        }
        allergen = asyncio.run(
            cipher.encrypt(key_name(TENANT_A, "field_health"), "allergies.allergen", "Sample pollen")
        )
        with trips_db.begin() as conn:
            for index, severity in enumerate(["mild"] * 20 + ["moderate", "severe"]):
                conn.execute(
                    text("""
                INSERT INTO allergies (id, tenant_id, learner_id, allergen, allergen_tags,
                    severity, created_at, updated_at)
                VALUES (:id, 'ten-nb', :learner, :allergen, ARRAY[]::text[], :severity, now(), now())
                """),
                    {
                        "id": f"med-allergy-{index:02}",
                        "learner": ids["learner"],
                        "allergen": allergen,
                        "severity": severity,
                    },
                )
            for order_id, ends_on in (("med-active", None), ("med-ended", "2026-12-19")):
                conn.execute(
                    text("""
                    INSERT INTO medication_orders (id, tenant_id, learner_id, name, dose, route, schedule,
                        instructions,
                        starts_on, ends_on, stored_at, created_by_staff_profile_id, created_at, updated_at)
                    VALUES (:id, 'ten-nb', :learner, :name, :dose, 'oral', 'daily', :instructions,
                        '2026-12-01', CAST(:ends_on AS date), :stored_at, :staff, now(), now())
                """),
                    {**sealed, "id": order_id, "learner": ids["learner"], "staff": teacher, "ends_on": ends_on},
                )
            conn.execute(text("UPDATE trips SET status = 'confirmed' WHERE id = :trip"), {"trip": trip["id"]})
            conn.execute(
                text("""
                INSERT INTO trip_consents (id, tenant_id, trip_id, trip_version, learner_id, guardian_person_id,
                    decision, medical_note_shared, at, signature_method)
                VALUES ('med-consent', 'ten-nb', :trip, 1, :learner, 'guardian', 'given', true,
                    '2026-12-19T10:00:00Z', 'portal_click')
            """),
                {"trip": trip["id"], "learner": ids["learner"]},
            )
        monkeypatch.setattr(medical, "now", lambda: datetime(2026, 12, 20, 10, tzinfo=UTC))
        assert client.get(path).status_code == 403
        sign_in(client, kc, **GUARDIAN)
        assert client.get(path).status_code == 403
        sign_in(client, kc, **TEACHER)
        result = client.get(path)
        assert result.status_code == 200, result.text
        assert result.headers["cache-control"] == "no-store"
        assert [row["learnerId"] for row in result.json()["items"]] == [ids["learner"]]
        row = result.json()["items"][0]
        assert row["allergies"] == [
            {"allergen": "Sample pollen", "severity": severity, "reaction": None}
            for severity in ["severe", "moderate"] + ["mild"] * 18
        ]
        assert row["medications"] == [
            {
                "name": "Sample medicine",
                "dose": "One tablet",
                "route": "oral",
                "schedule": "daily",
                "instructions": "With water",
            }
        ]
        with trips_db.begin() as conn:
            events = conn.execute(
                text("""
                SELECT changes FROM audit_events WHERE action = 'm66.medicalSummary.read' AND target_id = :trip
            """),
                {"trip": trip["id"]},
            ).all()
        assert len(events) == 1
        assert "Sample pollen" not in str(events) and "Sample medicine" not in str(events)
        assert client.get(API + "trip-medical-summaries").status_code == 422
        assert client.get(API + "trip-medical-summaries?tripId=unknown").status_code == 404
        assert client.get(API + "trip-medical-summaries?tripId=med-foreign-trip").status_code == 404
        for day in (19, 21):
            instant = datetime(2026, 12, day, 10, tzinfo=UTC)
            monkeypatch.setattr(medical, "now", lambda instant=instant: instant)
            refused = client.get(path)
            assert refused.status_code == 403
            assert refused.json()["error"]["details"][0]["path"] == "outside_trip_dates"
        monkeypatch.setattr(medical, "now", lambda: datetime(2026, 12, 20, 10, tzinfo=UTC))
        with trips_db.begin() as conn:
            conn.execute(
                text("""
                INSERT INTO trip_consents (id, tenant_id, trip_id, trip_version, learner_id, guardian_person_id,
                    decision, medical_note_shared, at, signature_method)
                SELECT 'med-other-guardian', tenant_id, trip_id, trip_version, learner_id, 'other-guardian',
                    'given', true, at, signature_method FROM trip_consents WHERE id = 'med-consent'
            """)
            )
        assert len(client.get(path).json()["items"]) == 1
        with trips_db.begin() as conn:
            conn.execute(
                text("""
                INSERT INTO trip_consents (id, tenant_id, trip_id, trip_version, learner_id, guardian_person_id,
                    decision, medical_note_shared, at, signature_method)
                SELECT 'med-withdrawal', tenant_id, trip_id, trip_version, learner_id, guardian_person_id,
                    'withdrawn', true, '2026-12-20T09:00:00Z', signature_method
                FROM trip_consents WHERE id = 'med-consent'
            """)
            )
        assert client.get(path).json()["items"] == []
        with trips_db.begin() as conn:
            conn.execute(
                text("""
                INSERT INTO trip_consents (id, tenant_id, trip_id, trip_version, learner_id, guardian_person_id,
                    decision, medical_note_shared, at, signature_method)
                SELECT 'med-other-unshared', tenant_id, trip_id, trip_version, learner_id, guardian_person_id,
                    'given', false, '2026-12-20T09:30:00Z', signature_method
                FROM trip_consents WHERE id = 'med-other-guardian'
            """)
            )
            conn.execute(
                text("""
                INSERT INTO trip_consents (id, tenant_id, trip_id, trip_version, learner_id, guardian_person_id,
                    decision, medical_note_shared, at, signature_method)
                SELECT 'med-unshared', tenant_id, trip_id, trip_version, learner_id, guardian_person_id,
                    'given', false, '2026-12-20T09:30:00Z', signature_method
                FROM trip_consents WHERE id = 'med-consent'
            """)
            )
        assert client.get(path).json()["items"] == []
        with trips_db.begin() as conn:
            conn.execute(
                text("""
                INSERT INTO trip_versions (id, tenant_id, trip_id, version, departs_at, returns_at, destination,
                    itinerary, overnight, cost_per_learner, currency, change_summary, created_at)
                SELECT 'med-version-2', tenant_id, trip_id, 2, departs_at, returns_at, destination,
                    itinerary, overnight, cost_per_learner, currency, 'Revised trip', now()
                FROM trip_versions WHERE trip_id = :trip
            """),
                {"trip": trip["id"]},
            )
            conn.execute(text("UPDATE trips SET current_version = 2 WHERE id = :trip"), {"trip": trip["id"]})
        assert client.get(path).json()["items"] == []
        with trips_db.begin() as conn:
            other = next(staff for staff in (ids["staff1"], ids["staff2"]) if staff != teacher)
            conn.execute(
                text("UPDATE trips SET leader_staff_profile_id = :staff WHERE id = :trip"),
                {"staff": other, "trip": trip["id"]},
            )
        assert client.get(path).status_code == 403
    finally:
        with trips_db.begin() as conn:
            conn.execute(text("DELETE FROM medication_orders WHERE id IN ('med-active', 'med-ended')"))
            conn.execute(text("DELETE FROM allergies WHERE id LIKE 'med-allergy-%'"))
            for permission in permissions:
                if permission not in held:
                    revoke_role_permission(conn, TENANT_A, role, permission)
