"""Live bus map: who sees which bus, arrival times, silence and the end of the trip."""

from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from nexus.modules.m52.arrivals import Planned, Point, progress
from tests.db.auth_fixtures import sign_in
from tests.db.m52 import manager
from tests.db.m52 import transport_db as transport_db
from tests.db.m60 import API, GUARDIAN, TENANT_A, tenant_ids
from tests.fake_keycloak import FakeKeycloak

START = datetime(2026, 1, 5, 8, tzinfo=UTC)
TRIP = "trip-ten-nb"


def at(minutes: float) -> datetime:
    return START + timedelta(minutes=minutes)


STOPS = [Planned(at(10 * i), 10 + 0.05 * i, 20.0) for i in range(4)]


def test_estimates_follow_the_bus() -> None:
    assert progress(STOPS, []) == (0, [None] * 4, None)
    # Before the first stop only the timetable is known, and never a time that is already over.
    assert progress(STOPS, [Point(at(-5), 9.9, 20.0)]).arrivals[0] == at(0)
    waiting = progress(STOPS, [Point(at(4), 9.9, 20.0)])
    assert waiting.arrivals == [at(4), at(14), at(24), at(34)] and waiting.delay == 4
    # Six minutes late at the first stop, then half way to the second.
    half = progress(STOPS, [Point(at(6), 10.0, 20.0), Point(at(11), 10.025, 20.0)])
    assert half.passed == 1 and half.arrivals[0] is None and half.delay == 6
    assert half.arrivals[1] is not None and abs(half.arrivals[1] - at(16)) < timedelta(seconds=1)
    # A stop between two positions counts, and so does one the bus did not go to.
    assert progress(STOPS, [Point(at(0), 10.0, 20.0), Point(at(12), 10.06, 20.0)]).passed == 2
    assert progress(STOPS, [Point(at(0), 10.0, 20.0), Point(at(20), 10.1, 20.0)]).passed == 3
    assert progress([STOPS[0], Planned(at(10), 10.0, 21.0), STOPS[2]], [Point(at(21), 10.1, 20.0)]).passed == 0
    # Passing the last stop on the way out does not finish the route.
    assert progress(STOPS, [Point(at(-20), 10.15, 20.0)]).passed == 0
    done = progress(STOPS, [Point(at(0), 10.0, 20.0), Point(at(33), 10.15, 20.0)])
    assert done.passed == 4 and done.delay == 3 and done.arrivals == [None] * 4


@pytest.fixture
def running(transport_db: Engine) -> Engine:
    with transport_db.begin() as conn:
        conn.execute(text("ALTER TABLE transport_trips DISABLE TRIGGER USER"))
        conn.execute(
            text("""UPDATE transport_trips t SET status='running', started_at=now()-interval '20 minutes',
                date=(now() AT TIME ZONE i.time_zone)::date
                FROM transport_routes r JOIN campuses c ON c.id=r.campus_id
                JOIN institutions i ON i.id=c.institution_id WHERE r.id=t.route_id""")
        )
        conn.execute(text("ALTER TABLE transport_trips ENABLE TRIGGER USER"))
        conn.execute(
            text("""UPDATE transport_route_stops s SET scheduled_time=to_char((now() AT TIME ZONE i.time_zone)
                - interval '15 minutes', 'HH24:MI')
                FROM transport_routes r JOIN campuses c ON c.id=r.campus_id
                JOIN institutions i ON i.id=c.institution_id WHERE r.id=s.route_id AND s.id='a'""")
        )
    return transport_db


def test_who_sees_which_bus(client: TestClient, kc: FakeKeycloak, running: Engine) -> None:
    path, points = API + "bus-map", API + f"transport-trips/{TRIP}/positions"
    assert client.get(path).status_code == 401
    manager(client, kc)
    page = client.get(path).json()
    assert page["total"] == 1  # the other institution's running bus is not there
    bus = page["items"][0]
    assert bus["tripId"] == TRIP and bus["plate"] == "AB12" and bus["latitude"] == 10 and not bus["silent"]
    assert [stop["passed"] for stop in bus["stops"]] == [True, False]
    assert client.get(points).json()["total"] == 1

    sign_in(client, kc, **GUARDIAN)
    assert client.get(path).json()["total"] == 0
    assert client.get(points).status_code == 404
    with running.begin() as conn:
        learner = tenant_ids(conn, TENANT_A)["learner"]
        conn.execute(
            text("""INSERT INTO guardian_relationships
                (id, tenant_id, guardian_person_id, learner_person_id, kind, parental_responsibility,
                 lives_with_learner, contact_priority, pickup_right, effective_from)
                SELECT 'm52-trip-relationship', l.tenant_id, u.person_id, l.person_id, 'parent', true, true, 1,
                 'not_allowed', '2000-01-01' FROM learners l
                JOIN users u ON u.tenant_id=l.tenant_id AND u.email=:email WHERE l.id=:learner"""),
            {"email": GUARDIAN["email"], "learner": learner},
        )
        conn.execute(
            text("""INSERT INTO stop_assignments (id, tenant_id, learner_id, route_id, stop_id, valid_from, created_at)
                VALUES ('m52-map-stop', 'ten-nb', :learner, 'route-ten-nb', 'b', '2000-01-01', now())"""),
            {"learner": learner},
        )
    own = client.get(path).json()["items"]
    assert [stop["id"] for stop in own[0]["stops"]] == ["b"]  # only the child's own stop
    assert client.get(points).json()["total"] == 1

    def hidden(change: str, back: str) -> None:
        for sql, seen in ((change, 0), (back, 1)):
            with running.begin() as conn:
                conn.execute(text("ALTER TABLE transport_trips DISABLE TRIGGER USER"))
                conn.execute(text(sql))
                conn.execute(text("ALTER TABLE transport_trips ENABLE TRIGGER USER"))
            assert client.get(path).json()["total"] == seen, sql
            assert client.get(points).status_code == (200 if seen else 404), sql

    link = "UPDATE guardian_relationships SET {} WHERE id='m52-trip-relationship'"
    hidden(
        link.format("pickup_right='court_restricted', court_order_note='v1:1:AAAA:AAAA'"),
        link.format("pickup_right='not_allowed', court_order_note=NULL"),
    )
    hidden(link.format("parental_responsibility=false"), link.format("parental_responsibility=true"))
    stop = "UPDATE stop_assignments SET valid_from={} WHERE id='m52-map-stop'"
    hidden(stop.format("current_date + 5"), stop.format("'2000-01-01'"))
    trip = "UPDATE transport_trips SET status={}, ended_at={} WHERE id='trip-ten-nb'"
    hidden(trip.format("'completed'", "now()"), trip.format("'running'", "NULL"))


def test_a_silent_bus_has_no_arrival_times(client: TestClient, kc: FakeKeycloak, running: Engine) -> None:
    with running.begin() as conn:
        conn.execute(text("UPDATE vehicle_positions SET at=now()-interval '10 minutes'"))
        conn.execute(text("UPDATE transport_route_stops SET latitude=0, longitude=0 WHERE id='b'"))
    manager(client, kc)
    bus = client.get(API + "bus-map").json()["items"][0]
    assert bus["silent"] and bus["at"] and [stop["id"] for stop in bus["stops"]] == ["a"]
    assert all(stop["arrival"] is None for stop in bus["stops"])
