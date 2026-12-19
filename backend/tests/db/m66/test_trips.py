"""M66 read filters and database protections."""

from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, inspect, text
from sqlalchemy.exc import DBAPIError, IntegrityError

from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls, create_test_database, downgrade, drop_test_database, migrate
from tests.db.m52 import manager, post
from tests.db.m60 import API, TEACHER, TENANT_A, TENANT_B, grant_role_permission, revoke_role_permission, tenant_ids
from tests.db.m64 import activities_db as activities_db
from tests.db.m66 import trip_input, version_input
from tests.db.m66 import trips_db as trips_db
from tests.fake_keycloak import FakeKeycloak


def test_reads(client: TestClient, kc: FakeKeycloak, trips_db: Engine) -> None:
    manager(client, kc)
    with trips_db.begin() as conn:
        ids = tenant_ids(conn, TENANT_A)
        other = tenant_ids(conn, TENANT_B)
        conn.execute(
            text("""
                INSERT INTO trips (id, tenant_id, campus_id, title, leader_staff_profile_id, current_version,
                    status, created_at, updated_at)
                VALUES ('m66-other-trip', :tenant, :campus, 'Other trip', :staff1, 1, 'planning', now(), now())
            """),
            {"tenant": TENANT_B, **other},
        )
    trip = post(client, "trips", {"trip": trip_input(ids), "version": version_input()}, 201)
    for path, count in (
        ("trips?status=planning", 1),
        (f"trip-versions?tripId={trip['id']}", 1),
        (f"risk-assessments?tripId={trip['id']}", 0),
        (f"trip-consents?tripId={trip['id']}", 0),
        (f"trip-payments?tripId={trip['id']}", 0),
        (f"trip-roll-calls?tripId={trip['id']}", 0),
        (f"trip-ai-drafts?tripId={trip['id']}", 0),
        ("trip-consents?learnerId=unknown", 0),
    ):
        response = client.get(API + path)
        assert response.status_code == 200, response.text
        assert response.json()["total"] == count
    for path in (
        "trip-versions",
        "risk-assessments",
        "trip-roll-calls",
        "trip-consents",
        "trip-payments",
        "trip-ai-drafts",
    ):
        assert client.get(API + path + "?tripId=unknown").status_code == 404
        assert client.get(API + path + "?tripId=m66-other-trip").status_code == 404
    for path in (
        "trip-versions",
        "risk-assessments",
        "trip-roll-calls",
        "trip-ai-drafts?decision=bad",
        "trips?status=bad",
    ):
        assert client.get(API + path).status_code == 422
    with trips_db.begin() as conn:
        conn.execute(text("UPDATE entitlements SET enabled = false WHERE tenant_id = 'ten-nb' AND module_id = 'M66'"))
    try:
        response = client.get(API + "trips")
        assert response.status_code == 403
        assert response.json()["error"]["code"] == "module_disabled"
    finally:
        with trips_db.begin() as conn:
            conn.execute(
                text("UPDATE entitlements SET enabled = true WHERE tenant_id = 'ten-nb' AND module_id = 'M66'")
            )


def test_trip_version_constraints(client: TestClient, kc: FakeKeycloak, trips_db: Engine) -> None:
    manager(client, kc)
    with trips_db.begin() as conn:
        ids = tenant_ids(conn, TENANT_A)
    trip = post(client, "trips", {"trip": trip_input(ids), "version": version_input()}, 201)
    for change in (
        "current_version = 0",
        "status = 'bad'",
        "title = ' '",
        "updated_at = created_at - interval '1 day'",
    ):
        with pytest.raises(IntegrityError), trips_db.begin() as conn:
            conn.execute(text(f"UPDATE trips SET {change} WHERE id = :id"), {"id": trip["id"]})  # noqa: S608
    for change in (
        "version = 0",
        "version = 2",
        "returns_at = departs_at",
        "destination = ' '",
        "cost_per_learner = -1",
        "currency = 'inr'",
        "itinerary = '[]'::jsonb",
        "change_summary = 'Unexpected'",
    ):
        with pytest.raises(IntegrityError), trips_db.begin() as conn:
            conn.execute(
                text(f"UPDATE trip_versions SET {change} WHERE trip_id = :id"),  # noqa: S608
                {"id": trip["id"]},
            )
    with pytest.raises(IntegrityError), trips_db.begin() as conn:
        conn.execute(
            text("""
                INSERT INTO trip_payments (id, tenant_id, trip_id, learner_id, amount, currency, method, at)
                VALUES ('m66-bad-payment', 'ten-nb', :trip, :learner, 100, 'INR', 'wallet', now())
            """),
            {"trip": trip["id"], "learner": ids["learner"]},
        )
    with pytest.raises(IntegrityError), trips_db.begin() as conn:
        conn.execute(
            text("""
                INSERT INTO trip_consents (id, tenant_id, trip_id, trip_version, learner_id, guardian_person_id,
                    decision, medical_note_shared, at, signature_method)
                VALUES ('m66-bad-consent', 'ten-nb', :trip, 1, :learner, 'guardian', 'given',
                    false, now(), 'paper_scan')
            """),
            {"trip": trip["id"], "learner": ids["learner"]},
        )


def test_grants(test_db: DbUrls, trips_db: Engine) -> None:
    engine = create_engine(test_db.app_url)
    try:
        for table in ("trip_consents", "trip_payments", "trip_roll_calls", "trip_roll_call_marks"):
            statements = (
                f"UPDATE {table} SET tenant_id = tenant_id",  # noqa: S608
                f"DELETE FROM {table}",  # noqa: S608
                f"TRUNCATE {table}",
            )
            for sql in statements:
                with pytest.raises(DBAPIError), engine.begin() as conn:
                    conn.execute(text("SELECT set_config('app.tenant_id', 'ten-nb', true)"))
                    conn.execute(text(sql))
        for table in ("trips", "trip_versions", "risk_assessments", "trip_ai_drafts", "trip_consent_files"):
            with pytest.raises(DBAPIError), engine.begin() as conn:
                conn.execute(text("SELECT set_config('app.tenant_id', 'ten-nb', true)"))
                conn.execute(text(f"DELETE FROM {table}"))  # noqa: S608
        with pytest.raises(DBAPIError), engine.begin() as conn:
            conn.execute(text("INSERT INTO trip_ai_drafts SELECT * FROM trip_ai_drafts"))
    finally:
        engine.dispose()


def test_staff_scope(client: TestClient, kc: FakeKeycloak, trips_db: Engine) -> None:
    manager(client, kc)
    role = "role-nb-teacher"
    with trips_db.begin() as conn:
        ids = tenant_ids(conn, TENANT_A)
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
                    DELETE FROM role_permissions WHERE tenant_id = 'ten-nb' AND role_id = 'role-nb-teacher'
                        AND permission_code LIKE 'm66.%' RETURNING permission_code
                """)
            )
        )
    try:
        trip = post(
            client,
            "trips",
            {"trip": {**trip_input(ids), "leaderStaffProfileId": teacher}, "version": version_input()},
            201,
        )
        other_staff = next(staff for staff in (ids["staff1"], ids["staff2"]) if staff != teacher)
        other = post(
            client,
            "trips",
            {"trip": {**trip_input(ids), "leaderStaffProfileId": other_staff}, "version": version_input()},
            201,
        )
        post(
            client,
            "trip-payments",
            {"tripId": trip["id"], "learnerId": ids["learner"], "method": "waived", "providerReference": None},
            201,
        )
        sign_in(client, kc, **TEACHER)
        assert client.get(API + "trips").status_code == 403
        with trips_db.begin() as conn:
            grant_role_permission(conn, TENANT_A, role, "m66.trips.read")
        sign_in(client, kc, **TEACHER)
        visible = client.get(API + "trips")
        assert visible.status_code == 200
        assert [row["id"] for row in visible.json()["items"]] == [trip["id"]]
        assert visible.json()["items"][0]["learnerIds"] == [ids["learner"]]
        assert client.get(API + f"risk-assessments?tripId={trip['id']}").status_code == 200
        assert client.get(API + f"risk-assessments?tripId={other['id']}").status_code == 404
        assert client.get(API + "trip-payments").json()["total"] == 0
        assert client.get(API + "trip-ai-drafts").status_code == 403
    finally:
        with trips_db.begin() as conn:
            revoke_role_permission(conn, TENANT_A, role, "m66.trips.read")
            for permission in held:
                grant_role_permission(conn, TENANT_A, role, permission)


def test_migration_round_trip(postgres: None) -> None:
    name = f"nexus_test_{uuid4().hex[:8]}"
    owner_url, password = create_test_database(name)
    try:
        migrate(owner_url, password)
        engine = create_engine(owner_url)
        try:
            assert "trip_consents" in inspect(engine).get_table_names()
            downgrade(owner_url, password, "0110_sports")
            assert "trip_consents" not in inspect(engine).get_table_names()
            migrate(owner_url, password)
            assert "trip_consents" in inspect(engine).get_table_names()
        finally:
            engine.dispose()
    finally:
        drop_test_database(name)
