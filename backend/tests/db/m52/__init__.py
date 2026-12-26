"""Shared M52 database test data."""

from collections.abc import Iterator, Mapping
from datetime import UTC, datetime
from typing import Any
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, text

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.db.m60 import API, MANAGER, TENANT_A, TENANT_B, tenant_ids
from tests.fake_keycloak import FakeKeycloak


@pytest.fixture
def transport_db(test_db: DbUrls) -> Iterator[Engine]:
    engine = create_engine(test_db.owner_url)
    with engine.begin() as conn:
        conn.execute(text("UPDATE tenants SET region = 'in' WHERE id = 'ten-nb'"))
        for tenant in (TENANT_A, TENANT_B):
            ids = tenant_ids(conn, tenant)
            params = {"t": tenant, "r": f"route-{tenant}", "v": f"vehicle-{tenant}", "trip": f"trip-{tenant}", **ids}
            conn.execute(
                text("""
                INSERT INTO transport_routes (id, tenant_id, campus_id, code, name, direction, active)
                VALUES (:r, :t, :campus, 'R1', 'Route one', 'to_campus', true)
                """),
                params,
            )
            conn.execute(
                text("""
                INSERT INTO transport_route_stops
                    (tenant_id, route_id, id, name, stop_order, scheduled_time, latitude, longitude)
                VALUES (:t, :r, 'a', 'Stop A', 1, '08:00', 10, 20), (:t, :r, 'b', 'Stop B', 2, '08:10', 11, 21)
                """),
                params,
            )
            conn.execute(
                text("""
                INSERT INTO vehicles (id, tenant_id, plate, seats, kind, active)
                VALUES (:v, :t, 'AB12', 40, 'bus', true)
                """),
                params,
            )
            conn.execute(
                text("""
                INSERT INTO transport_trips (id, tenant_id, route_id, vehicle_id, date, status)
                VALUES (:trip, :t, :r, :v, current_date, 'scheduled')
                """),
                params,
            )
            conn.execute(
                text("""
                INSERT INTO vehicle_positions (tenant_id, trip_id, vehicle_id, at, latitude, longitude)
                VALUES (:t, :trip, :v, now(), 10, 20)
                """),
                params,
            )
            conn.execute(
                text("""
                INSERT INTO route_suggestions (id, tenant_id, route_id, kind, summary, reasons, decision, created_at)
                VALUES (:r, :t, :r, 'reorder_stops', 'Change route', ARRAY['Traffic'], 'pending', now())
                """),
                params,
            )
    try:
        yield engine
    finally:
        with engine.begin() as conn:
            conn.execute(text("ALTER TABLE boarding_scans DISABLE TRIGGER boarding_scans_append_only"))
            for table in (
                "bus_transfers",
                "bus_replacements",
                "bus_pickup_actions",
                "boarding_scans",
                "delay_alerts",
                "vehicle_positions",
                "transport_trips",
                "route_suggestions",
                "stop_assignments",
                "driver_assignments",
                "transport_route_stops",
                "transport_routes",
                "vehicles",
            ):
                conn.execute(text(f"DELETE FROM {table}"))  # noqa: S608
            conn.execute(text("ALTER TABLE boarding_scans ENABLE TRIGGER boarding_scans_append_only"))
            conn.execute(
                text(
                    "DELETE FROM notification_deliveries WHERE event_id LIKE 'transfer-%' "
                    "OR event_id LIKE 'delay-alert-%' "
                    "OR event_id LIKE 'boarding-scan-%'"
                )
            )
            conn.execute(
                text(
                    "DELETE FROM domain_events_outbox "
                    "WHERE event_type IN ('m52.delayAlert.sent','m52.busMessage.sent', 'm52.busTransfer.sent')"
                )
            )
            conn.execute(
                text(
                    "DELETE FROM notification_templates "
                    "WHERE event_type IN ('m52.delayAlert.sent','m52.busMessage.sent', 'm52.busTransfer.sent')"
                )
            )
            conn.execute(text("DELETE FROM guardian_relationships WHERE id = 'm52-trip-relationship'"))
            conn.execute(text("DELETE FROM learners WHERE id LIKE 'm60-lrn-%'"))
            conn.execute(text("DELETE FROM idempotency_keys WHERE tenant_id IN ('ten-nb', 'ten-rv')"))
            conn.execute(text("UPDATE tenants SET region = 'us' WHERE id = 'ten-nb'"))
        engine.dispose()


def manager(client: TestClient, kc: FakeKeycloak) -> None:
    sign_in(client, kc, **MANAGER)
    client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]


def key() -> dict[str, str]:
    return {"Idempotency-Key": str(uuid4())}


def tap(
    action: str, *, at: datetime | None = None, device: str | None = "bus-device", **more: object
) -> dict[str, object]:
    """A start or end as the bus device sends it."""
    when = (at or datetime.now(UTC)).isoformat().replace("+00:00", "Z")
    return {"action": action, "at": when, "clientId": str(uuid4()), "deviceId": device, **more}


def post(client: TestClient, path: str, body: Mapping[str, object], expected: int) -> dict[str, Any]:
    response = client.post(API + path, json=body, headers=key())
    assert response.status_code == expected, response.text
    result: dict[str, object] = response.json()
    return result
