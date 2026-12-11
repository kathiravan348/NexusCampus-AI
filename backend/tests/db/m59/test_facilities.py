"""Database and HTTP checks for the M59 read surface."""

import secrets
from collections.abc import Iterator
from datetime import date, timedelta
from uuid import UUID

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, Table, create_engine, inspect, select, text
from sqlalchemy.exc import IntegrityError

from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls, create_test_database, downgrade, drop_test_database, migrate
from tests.db.m59 import (
    ARJUN,
    BOOKINGS,
    NOW,
    PHOTOS,
    PLANS,
    REASONS,
    TABLES,
    TICKETS,
    TRIAGES,
    seed,
    seed_other_institution,
)
from tests.fake_keycloak import FakeKeycloak

API = "/api/v1/"
TICKET = "maintenance-tickets/m59-ls-ticket-a"
TRIAGE = "maintenance-ai-triages"
ROUTES = ("facility-bookings", "maintenance-tickets", TICKET, "maintenance-plans", TRIAGE)


@pytest.fixture
def facilities(test_db: DbUrls) -> Iterator[Engine]:
    engine = create_engine(test_db.owner_url)
    try:
        with engine.begin() as conn:
            seed(conn, "ls", ("per-ls-arjun", "per-ls-priya"))
            seed(conn, "rv", ("per-rv-helen",))
            seed_other_institution(conn)
        yield engine
    finally:
        with engine.begin() as conn:
            for table in reversed(TABLES):
                conn.execute(table.delete().where(table.c.id.like("m59-%")))
            conn.execute(text("DELETE FROM rooms WHERE id IN ('m59-ls-room', 'm59-rv-room', 'm59-other-room')"))
            conn.execute(text("DELETE FROM assets WHERE id = 'm59-other-asset'"))
            conn.execute(text("DELETE FROM institutions WHERE id = 'm59-other-ins'"))
        engine.dispose()


@pytest.mark.usefixtures("facilities")
def test_manager_reads(client: TestClient, kc: FakeKeycloak) -> None:
    sign_in(client, kc)
    response = client.get(API + "facility-bookings", params={"page": 2, "pageSize": 1})
    assert response.status_code == 200
    page = response.json()
    assert (page["page"], page["pageSize"], page["total"]) == (2, 1, 2)
    [booking] = page["items"]
    assert booking["id"] == "m59-ls-booking-b"
    assert booking["endsAt"] == "2026-12-25T09:00:00Z"
    assert booking["attendees"] is booking["decidedAt"] is booking["rejectionNote"] is None
    response = client.get(API + "facility-bookings", params={"page": 1, "pageSize": 1})
    assert response.status_code == 200
    assert response.json()["items"][0]["endsAt"] == "2026-12-11T09:00:00.000001Z"

    response = client.get(API + "maintenance-tickets")
    assert response.status_code == 200
    tickets = response.json()["items"]
    assert [item["id"] for item in tickets] == ["m59-ls-ticket-a", "m59-ls-ticket-b"]
    response = client.get(API + TICKET)
    assert response.status_code == 200 and response.json() == tickets[0]
    assert tickets[0]["photoFileIds"] == PHOTOS
    assert tickets[0]["clientId"] == str(UUID(int=1, version=4))

    response = client.get(API + "maintenance-plans")
    assert response.status_code == 200
    [plan] = response.json()["items"]
    assert plan["roomId"] == "m59-ls-room" and plan["nextDueOn"] == "2027-01-01"
    assert plan["active"] is True and plan["assetId"] is None

    for filter_value in (None, " ", " m59-ls-ticket-a "):
        params = {} if filter_value is None else {"ticketId": filter_value}
        response = client.get(API + TRIAGE, params=params)
        assert response.status_code == 200
        [triage] = response.json()["items"]
        assert triage["ticketId"] == "m59-ls-ticket-a" and triage["aiGenerated"] is True
        assert triage["reasons"] == REASONS and "updatedAt" not in triage
    assert client.get(API + TRIAGE, params={"ticketId": "m59-ls-ticket-b"}).json()["total"] == 0

    for ticket_id in ("missing", "m59-rv-ticket-a"):
        for response in (
            client.get(API + f"maintenance-tickets/{ticket_id}"),
            client.get(API + TRIAGE, params={"ticketId": ticket_id}),
        ):
            assert response.status_code == 404 and response.json()["error"]["code"] == "not_found"


def test_read_scope_and_entitlement(client: TestClient, kc: FakeKeycloak, facilities: Engine) -> None:
    sign_in(client, kc, email="arjun.mehta@littlesteps.example.edu", sub="kc-arjun")
    for route, expected in (("facility-bookings", "m59-ls-booking-a"), ("maintenance-tickets", "m59-ls-ticket-a")):
        response = client.get(API + route)
        assert response.status_code == 200
        assert [item["id"] for item in response.json()["items"]] == [expected]
        assert response.json()["total"] == 1
    assert client.get(API + TICKET).status_code == 200
    response = client.get(API + "maintenance-tickets/m59-ls-ticket-b")
    assert response.status_code == 404 and response.json()["error"]["code"] == "not_found"
    for route in ("maintenance-plans", TRIAGE):
        assert client.get(API + route).status_code == 403

    sign_in(client, kc, email="sunita.rao@family.test", sub="kc-sunita")
    for route in ROUTES:
        assert client.get(API + route).status_code == 403

    sign_in(client, kc)
    switch = text("UPDATE entitlements SET enabled = :enabled WHERE tenant_id = 'ten-ls' AND module_id = 'M59'")
    with facilities.begin() as conn:
        enabled = conn.scalar(text("SELECT enabled FROM entitlements WHERE tenant_id = 'ten-ls' AND module_id = 'M59'"))
        conn.execute(switch, {"enabled": False})
    try:
        for route in ROUTES:
            response = client.get(API + route)
            assert response.status_code == 403 and response.json()["error"]["code"] == "module_disabled"
    finally:
        with facilities.begin() as conn:
            conn.execute(switch, {"enabled": enabled})


@pytest.mark.usefixtures("facilities")
def test_forced_rls_and_grants(test_db: DbUrls) -> None:
    engine = create_engine(test_db.app_url)
    try:
        with engine.connect() as conn:
            for tenant in ("", "ten-ls", "ten-rv"):
                conn.execute(text("SELECT set_config('app.tenant_id', :tenant, true)"), {"tenant": tenant})
                for table in TABLES:
                    assert conn.scalars(select(table.c.tenant_id).distinct()).all() == ([tenant] if tenant else [])
            for table in TABLES:
                flags = conn.execute(
                    text(
                        "SELECT relrowsecurity, relforcerowsecurity, has_table_privilege(oid, 'SELECT'), "
                        "has_table_privilege(oid, 'INSERT'), has_table_privilege(oid, 'UPDATE'), "
                        "has_table_privilege(oid, 'DELETE') FROM pg_class WHERE oid = to_regclass(:name)"
                    ),
                    {"name": table.name},
                ).one()
                assert tuple(flags) == (True, True, True, table in (BOOKINGS, TICKETS), table is not PLANS, False)
            # The location CHECK also works under the application role and its RLS context.
            conn.execute(text("SELECT set_config('app.tenant_id', 'ten-ls', true)"))
            assert (
                conn.execute(TICKETS.update().where(TICKETS.c.id == "m59-ls-ticket-a").values(priority="high")).rowcount
                == 1
            )
    finally:
        engine.dispose()


def test_constraints(facilities: Engine) -> None:
    late = NOW + timedelta(seconds=1)
    early = NOW - timedelta(seconds=1)
    confirmed = {"status": "confirmed", "decided_at": NOW, "decided_by_staff_profile_id": ARJUN}
    resolved = {
        "status": "resolved",
        "assigned_to_staff_profile_id": ARJUN,
        "resolved_at": late,
        "resolution_note": "Replaced lamp",
    }
    edited = {
        "decision": "edited",
        "decided_at": late,
        "decided_by_staff_profile_id": ARJUN,
        "final_category": "other",
        "final_priority": "normal",
    }
    invalid: tuple[tuple[Table, str, list[dict[str, object]]], ...] = (
        (
            BOOKINGS,
            "booking-a",
            [
                {"room_id": "m59-rv-room"},
                {"purpose": "\t "},
                {"attendees": 5001},
                {"ends_at": NOW},
                {"ends_at": NOW + timedelta(days=14, microseconds=1)},
                {"decided_at": NOW},
                {"decided_by_staff_profile_id": ARJUN},
                {"rejection_note": "Unexpected note"},
                {**confirmed, "decided_at": None},
                {**confirmed, "decided_by_staff_profile_id": None},
                {**confirmed, "status": "rejected"},
            ],
        ),
        (
            TICKETS,
            "ticket-a",
            [
                {"room_id": None},
                {"room_id": "m59-other-room"},
                {"asset_id": "m59-other-asset"},
                {"description": ""},
                {"status": "assigned"},
                {"status": "in_progress"},
                {"client_id": UUID(int=2, version=4)},
                {"resolved_at": NOW},
                {"resolution_note": "Unexpected note"},
                {**resolved, "assigned_to_staff_profile_id": None},
                {**resolved, "resolved_at": None},
                {**resolved, "resolution_note": None},
                {**resolved, "resolved_at": early},
                {"created_at": early},
                {"updated_at": early},
                {"photo_file_ids": ["file"] * 2},
                {"photo_file_ids": list(map(str, range(6)))},
                {"photo_file_ids": [None]},
                {"photo_file_ids": [""]},
            ],
        ),
        (
            PLANS,
            "plan",
            [
                {"room_id": None},
                {"asset_id": "m59-other-asset"},
                {"every_days": 1096},
                {"last_done_on": date(2027, 1, 2)},
            ],
        ),
        (
            TRIAGES,
            "triage",
            [
                {"ticket_id": "m59-rv-ticket-a"},
                {"ai_generated": False},
                {"reasons": []},
                {"reasons": ["Reason"] * 6},
                {"reasons": [" "]},
                {"reasons": [None]},
                {"reasons": ["x" * 301]},
                {"final_category": "other"},
                {"final_priority": "normal"},
                {"decided_at": NOW},
                {"decided_by_staff_profile_id": ARJUN},
                {**edited, "final_category": None},
                {**edited, "final_priority": None},
                {**edited, "decided_at": None},
                {**edited, "decided_by_staff_profile_id": None},
                {**edited, "decided_at": early},
            ],
        ),
    )
    for table, suffix, cases in invalid:
        for values in cases:
            with pytest.raises(IntegrityError), facilities.begin() as conn:
                conn.execute(table.update().where(table.c.id == f"m59-ls-{suffix}").values(values))
    with facilities.begin() as conn:
        for table, suffix, valid in (
            (BOOKINGS, "booking-a", {**confirmed, "status": "rejected", "rejection_note": "Room booked"}),
            (TICKETS, "ticket-a", {**resolved, "photo_file_ids": []}),
            (TRIAGES, "triage", edited),
        ):
            conn.execute(table.update().where(table.c.id == f"m59-ls-{suffix}").values(valid))


def test_migration_round_trip(postgres: None) -> None:
    name = f"nexus_test_{secrets.token_hex(4)}"
    url, password = create_test_database(name)
    engine = create_engine(url)
    try:
        tables = {table.name for table in TABLES}
        migrate(url, password)
        downgrade(url, password, "0083_procurement_orders")
        assert tables.isdisjoint(inspect(engine).get_table_names())
        migrate(url, password)
        assert tables <= set(inspect(engine).get_table_names())
    finally:
        engine.dispose()
        drop_test_database(name)
