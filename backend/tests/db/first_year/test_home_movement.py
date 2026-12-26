"""The homes of transport and gate staff (NEX-856): today only, at their campus, also on the needs-attention list."""

from datetime import UTC, date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

from fastapi.testclient import TestClient
from sqlalchemy import Connection, create_engine, text

from tests.db.conftest import DbUrls
from tests.db.first_year.school import School, provision, set_up
from tests.db.first_year.test_places import reader
from tests.db.first_year.test_year import admit
from tests.db.m28.test_attention import listed
from tests.db.m28.test_figures import home_of
from tests.fake_keycloak import FakeKeycloak

GATE = ["m60.gate.record", "m60.pickup.verify", "m60.visitor.manage", "m60.visitor.read"]


def trips(conn: Connection, s: School, ids: dict[str, str], day: date) -> None:
    keys = {"t": s.tenant, "c": ids["campus"], "staff": ids["head"]}
    conn.execute(
        text(
            "INSERT INTO transport_routes (id, tenant_id, campus_id, code, name, direction, active) "
            "VALUES ('mv-r', :t, :c, 'R1', 'Route', 'to_campus', true)"
        ),
        keys,
    )
    conn.execute(
        text(
            "INSERT INTO vehicles (id, tenant_id, plate, seats, kind, active) "
            "VALUES ('mv-v', :t, 'MV1', 9, 'bus', true)"
        ),
        keys,
    )
    rows: tuple[tuple[str, int, str | None, int | None], ...] = (
        ("scheduled", 0, None, None),
        ("scheduled", 0, ids["head"], None),
        ("running", 0, ids["head"], 12),
        ("running", 0, None, 0),
        ("cancelled", 0, None, None),
        ("scheduled", 1, None, None),
        ("scheduled", -1, None, None),
    )
    for n, (status, days, taker, delay) in enumerate(rows):
        conn.execute(
            text(
                "INSERT INTO transport_trips (id, tenant_id, route_id, vehicle_id, date, status, started_at, "
                "delay_minutes, taker_id) VALUES (:id, :t, 'mv-r', 'mv-v', :d, CAST(:s AS varchar), "
                "CASE WHEN :s = 'running' THEN now() END, :delay, :taker)"
            ),
            keys | {"id": f"mv-t{n}", "d": day + timedelta(days=days), "s": status, "delay": delay, "taker": taker},
        )


def visitors(conn: Connection, s: School, ids: dict[str, str], now: datetime) -> None:
    hour = timedelta(hours=1)
    rows = (
        ("in", "checked_in", now - 2 * hour, now + hour),
        ("late", "checked_in", now - 3 * hour, now - hour),
        ("soon", "pre_registered", now - hour, now + hour),
        ("missed", "pre_registered", now - 3 * hour, now - 2 * hour),
        ("later", "pre_registered", now + 48 * hour, now + 49 * hour),
        ("gone", "checked_out", now - 3 * hour, now + hour),
    )
    for name, status, start, end in rows:
        conn.execute(
            text(
                "INSERT INTO visitor_passes (id, tenant_id, campus_id, visitor_name, kind, purpose, expected_from, "
                "expected_to, status, checked_in_at, checked_out_at, created_by_staff_profile_id, created_at, "
                "updated_at) VALUES (:id, :t, :c, 'Guest', 'guest', 'Tour', :f, :e, CAST(:s AS varchar), "
                "CASE WHEN :s LIKE 'checked%' THEN CAST(:f AS timestamptz) END, "
                "CASE WHEN :s = 'checked_out' THEN now() END, "
                ":staff, :f, greatest(now(), CAST(:f AS timestamptz)))"
            ),
            {"id": f"mv-{name}", "t": s.tenant, "c": ids["campus"], "f": start, "e": end, "s": status}
            | {"staff": ids["head"]},
        )


def values(found: dict[str, dict[str, Any]]) -> list[float]:
    return [row["value"] for row in found.values()]


def test_today_at_the_own_campus(client: TestClient, kc: FakeKeycloak, test_db: DbUrls) -> None:
    provision(client, test_db, "k12")
    s = School(client, kc, "k12")
    s.enter("head")
    ids = set_up(s)
    admit(s, ids)
    address = {"line1": "2 North Road", "city": "Chennai", "countryCode": "IN"}
    campus = {"institutionId": s.id, "code": "NORTH", "name": "North", "timeZone": None, "address": address}
    north = s.post("campuses", campus)["id"]
    kinds = ["campus"]
    bus = ["m52.transport.manage", "m52.transport.read"]
    fleet = s.post("roles", {"name": "Fleet", "permissions": bus, "allowedScopeKinds": kinds})["id"]
    guard = s.post("roles", {"name": "Guard", "permissions": GATE, "allowedScopeKinds": kinds})["id"]
    for who, place, role in (
        ("fleet", ids["campus"], fleet),
        ("fleetnorth", north, fleet),
        ("guard", ids["campus"], guard),
        ("guardnorth", north, guard),
    ):
        reader(s, who, "campus", place, role)
    engine = create_engine(test_db.owner_url)
    s.enter("fleet")
    assert home_of(client, "transport") == {}  # the module is not in the plan of a new school
    with engine.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO entitlements (tenant_id, module_id, enabled, source) SELECT :t, m, true, 'plan' "
                "FROM unnest(ARRAY['M52','M60']) m ON CONFLICT (tenant_id, module_id) DO UPDATE SET enabled = true"
            ),
            {"t": s.tenant},
        )
        zone = ZoneInfo(str(conn.scalar(text("SELECT time_zone FROM institutions WHERE id = :i"), {"i": s.id})))
        now = datetime.now(UTC)
        today = now.astimezone(zone).date()
        trips(conn, s, ids, today)
        visitors(conn, s, ids, now)
        for n, days in enumerate((0, 1)):
            conn.execute(
                text(
                    "INSERT INTO gate_pickups (id, tenant_id, learner_id, staff_id, guardian_id, device_id, day, "
                    "client_id, at) SELECT :id, tenant_id, id, :staff, person_id, 'dev', :d, gen_random_uuid(), now() "
                    "FROM learners WHERE id = :l"
                ),
                {"id": f"mv-p{n}", "staff": ids["head"], "d": today - timedelta(days=days), "l": ids["a"]},
            )
    engine.dispose()

    s.enter("fleet")
    found = home_of(client, "transport")
    assert list(found) == ["tripsToday", "tripsRunning", "tripsDelayed", "tripsNoTaker"]
    assert values(found) == [4, 2, 1, 1]
    assert home_of(client, "gate") == {} and listed(client)["tripsNoTaker"]["count"] == 1
    s.enter("fleetnorth")
    assert values(home_of(client, "transport")) == [0, 0, 0, 0] and listed(client) == {}

    s.enter("guard")
    found = home_of(client, "gate")
    assert list(found) == ["visitorsInside", "visitorsExpected", "visitorsLate", "childrenCollected"]
    assert values(found) == [2, 1, 1, 1]
    late = listed(client)["visitorsLate"]
    assert (late["count"], late["late"], late["urgency"]) == (1, 1, "warning")
    s.enter("guardnorth")
    assert values(home_of(client, "gate")) == [0, 0, 0, 0] and listed(client) == {}
    s.enter("head")
    assert home_of(client, "gate") == {} and home_of(client, "transport") == {}
