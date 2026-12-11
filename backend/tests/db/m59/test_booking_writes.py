"""Exercise booking writes against PostgreSQL under the application role."""

from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from threading import Barrier
from time import monotonic, sleep
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from httpx2 import Response
from sqlalchemy import Connection, Engine, text

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from tests.db.auth_fixtures import sign_in
from tests.db.m16.test_timetable import TEACHER
from tests.db.m16.test_timetable import timetable as timetable
from tests.db.m59 import ARJUN, BOOKINGS
from tests.db.m59.test_facilities import API
from tests.db.m59.test_facilities import facilities as facilities
from tests.fake_keycloak import FakeKeycloak

BOOK = "facility-bookings"
A = f"{BOOK}/m59-ls-booking-a"
B = f"{BOOK}/m59-ls-booking-b"
ROOM = "m59-ls-room"
CONFIRM = {"decision": "confirmed"}
PURPOSE = "NEX-475 test booking"


@pytest.fixture
def rooms(facilities: Engine) -> Iterator[Engine]:
    with facilities.begin() as conn:
        conn.execute(text("UPDATE rooms SET capacity = 8 WHERE id = :id"), {"id": ROOM})
        conn.execute(text("UPDATE institutions SET time_zone = 'America/New_York' WHERE id = 'm59-other-ins'"))
    try:
        yield facilities
    finally:
        with facilities.begin() as conn:
            conn.execute(BOOKINGS.delete().where(BOOKINGS.c.purpose == PURPOSE))


def iso(value: datetime) -> str:
    return value.isoformat().replace("+00:00", "Z")


@pytest.fixture
def start() -> datetime:
    return datetime.now(UTC).replace(second=0, microsecond=0) + timedelta(days=1)


def body(start: datetime, end: datetime, room: str = ROOM) -> dict[str, str | int]:
    return {"roomId": room, "purpose": PURPOSE, "startsAt": iso(start), "endsAt": iso(end), "attendees": 8}


def send(client: TestClient, path: str, data: object, key: str | None) -> Response:
    headers = {CSRF_HEADER: client.cookies[CSRF_COOKIE]}
    if key is not None:
        headers["Idempotency-Key"] = key
    return client.post(API + path, json=data, headers=headers)


def post(
    client: TestClient, path: str, data: object, status: int, *, field: str | None = None, key: str | None = None
) -> Response:
    response = send(client, path, data, key or str(uuid4()))
    assert response.status_code == status, response.text
    if field is not None:
        assert [detail["path"] for detail in response.json()["error"]["details"]] == [field]
    return response


def test_lifecycle_and_scope(client: TestClient, kc: FakeKeycloak, rooms: Engine, start: datetime) -> None:
    sign_in(client, kc, **TEACHER)
    data = body(start, start + timedelta(hours=1))
    key = str(uuid4())
    created = post(client, BOOK, data, 201, key=key).json()
    path = f"{BOOK}/{created['id']}"
    assert (created["bookedByPersonId"], created["status"]) == ("per-ls-arjun", "requested")
    replay = post(client, BOOK, data, 201, key=key)
    assert replay.headers["Idempotent-Replay"] == "true" and replay.json() == created
    post(client, BOOK, {**data, "attendees": 1}, 409, field="Idempotency-Key", key=key)
    post(client, path + "/decision", CONFIRM, 403)
    post(client, B + "/cancel", {}, 404)
    own = post(client, BOOK, data, 201).json()
    assert post(client, f"{BOOK}/{own['id']}/cancel", {}, 200).json()["status"] == "cancelled"

    sign_in(client, kc)
    different_user = post(client, BOOK, data, 201, key=key)
    assert different_user.json()["id"] != created["id"]
    decision_key = str(uuid4())
    confirmed = post(client, path + "/decision", CONFIRM, 200, key=decision_key).json()
    assert confirmed["status"] == "confirmed"
    assert confirmed["decidedByStaffProfileId"] == "rp-ls-priya-staff"
    assert confirmed["decidedAt"] == confirmed["updatedAt"]
    assert post(client, path + "/decision", CONFIRM, 200, key=decision_key).json() == confirmed
    post(client, path + "/decision", CONFIRM, 409)

    rejected = post(client, B + "/decision", {"decision": "rejected", "rejectionNote": "  Closed  "}, 200).json()
    assert (rejected["status"], rejected["rejectionNote"]) == ("rejected", "Closed")
    post(client, B + "/cancel", {}, 409)

    sign_in(client, kc, **TEACHER)
    post(client, path + "/cancel", [], 422, field="body")
    cancelled_booking = post(client, path + "/cancel", {}, 200).json()
    assert cancelled_booking["status"] == "cancelled"
    assert cancelled_booking["decidedAt"] is cancelled_booking["decidedByStaffProfileId"] is None
    assert cancelled_booking["rejectionNote"] is None
    post(client, path + "/cancel", {}, 409)
    with rooms.connect() as conn:
        audit = conn.execute(
            text("SELECT action, changes FROM audit_events WHERE target_id = :id"), {"id": created["id"]}
        ).all()
    assert sorted(action for action, _ in audit) == ["m59.booking.cancel", "m59.booking.decide", "m59.booking.request"]
    assert all(set(change) == {"field", "sensitive"} for _, fields in audit for change in fields)


def test_access_validation_and_order(client: TestClient, kc: FakeKeycloak, rooms: Engine, start: datetime) -> None:
    sign_in(client, kc)
    path = A + "/cancel"
    for route in (BOOK, A + "/decision", path):
        missing = send(client, route, {}, None)
        assert missing.status_code == 400 and missing.json()["error"]["details"][0]["path"] == "Idempotency-Key"
    for id_ in ("unknown", "m59-rv-booking-a"):
        for action in ("decision", "cancel"):
            post(client, f"{BOOK}/{id_}/{action}", {}, 404)

    data = body(start, start + timedelta(minutes=15))
    for changes, field in (
        ({"roomId": "m59-rv-room"}, "roomId"),
        ({"roomId": "unknown"}, "roomId"),
        ({"roomId": "m59-other-room", "purpose": " "}, "purpose"),
        ({"startsAt": iso(start - timedelta(days=2)), "endsAt": iso(start - timedelta(days=1))}, "startsAt"),
        ({"attendees": 9}, "attendees"),
        ({"attendees": True}, "attendees"),
        ({"startsAt": start.isoformat()}, "startsAt"),
        ({"endsAt": iso(start)}, "endsAt"),
        ({"endsAt": iso(start + timedelta(days=14, microseconds=1))}, "endsAt"),
        ({"extra": "test"}, "body"),
    ):
        post(client, BOOK, {**data, **changes}, 422, field=field)
    with rooms.begin() as conn:
        conn.execute(text("UPDATE rooms SET active = false WHERE id = :id"), {"id": ROOM})
        conn.execute(
            BOOKINGS.update()
            .where(BOOKINGS.c.id == "m59-ls-booking-a")
            .values(starts_at=start - timedelta(days=3), ends_at=start - timedelta(days=2))
        )
    post(client, BOOK, data, 422, field="roomId")
    post(client, path, {}, 409)
    post(client, path, {"unexpected": True}, 422, field="body")
    post(client, A + "/decision", {"decision": "rejected"}, 422, field="rejectionNote")
    post(client, A + "/decision", {**CONFIRM, "rejectionNote": "Invalid"}, 422, field="rejectionNote")

    sign_in(client, kc, **TEACHER)
    with rooms.begin() as conn:
        conn.execute(text("UPDATE role_profiles SET status = 'inactive' WHERE id = :id"), {"id": ARJUN})
    try:
        assert send(client, BOOK, {}, None).status_code == 403
        assert send(client, path, {}, None).status_code == 403
    finally:
        with rooms.begin() as conn:
            conn.execute(text("UPDATE role_profiles SET status = 'active' WHERE id = :id"), {"id": ARJUN})
    toggle = text("UPDATE entitlements SET enabled = :enabled WHERE tenant_id = 'ten-ls' AND module_id = 'M59'")
    with rooms.begin() as conn:
        conn.execute(toggle, {"enabled": False})
    try:
        sign_in(client, kc)
        for route in (BOOK, A + "/decision", path):
            response = post(client, route, {}, 403)
            assert response.json()["error"]["code"] == "module_disabled"
    finally:
        with rooms.begin() as conn:
            conn.execute(toggle, {"enabled": True})


@pytest.mark.usefixtures("rooms")
def test_concurrent_confirmations_and_overlap_edges(client: TestClient, kc: FakeKeycloak, start: datetime) -> None:
    sign_in(client, kc)
    end = start + timedelta(hours=1)
    data = body(start, end)
    ids = [post(client, BOOK, data, 201).json()["id"] for _ in range(2)]
    barrier = Barrier(2, timeout=10)

    def confirm(id_: str) -> int:
        barrier.wait()
        return send(client, f"{BOOK}/{id_}/decision", CONFIRM, str(uuid4())).status_code

    with ThreadPoolExecutor(max_workers=2) as executor:
        assert sorted(executor.map(confirm, ids)) == [200, 409]
    tick = timedelta(microseconds=1)
    post(client, BOOK, data, 409)
    post(client, BOOK, body(start - tick, start + tick), 409)
    post(client, BOOK, body(end - tick, end + tick), 409)
    post(client, BOOK, body(start - tick, start), 201)
    post(client, BOOK, body(end, end + tick), 201)


def await_room_waiters(conn: Connection, key: str, count: int) -> None:
    query = text("""
        SELECT count(*) FROM pg_locks
        WHERE locktype = 'advisory' AND objsubid = 1 AND NOT granted
            AND objid::bigint = (hashtext(:key)::bigint & 4294967295)
        """)
    deadline = monotonic() + 10
    while monotonic() < deadline:
        if conn.scalar(query, {"key": key}) == count:
            return
        sleep(0.01)
    pytest.fail(f"Expected {count} waiting room-lock transactions")


def test_request_waits_for_confirmation(client: TestClient, kc: FakeKeycloak, rooms: Engine, start: datetime) -> None:
    sign_in(client, kc)
    data = body(start, start + timedelta(hours=1))
    requested = post(client, BOOK, data, 201).json()["id"]
    key = f"m59.room:ten-ls:{ROOM}"
    with ThreadPoolExecutor(max_workers=2) as executor, rooms.connect() as conn:
        # Queue a confirmation and another request on the same room before allowing either to proceed.
        with conn.begin():
            conn.execute(text("SELECT pg_advisory_xact_lock(hashtext(:key))"), {"key": key})
            confirm = executor.submit(send, client, f"{BOOK}/{requested}/decision", CONFIRM, str(uuid4()))
            await_room_waiters(conn, key, 1)
            request = executor.submit(send, client, BOOK, data, str(uuid4()))
            await_room_waiters(conn, key, 2)
        assert confirm.result().status_code == 200
        assert request.result().status_code == 409


@pytest.mark.usefixtures("timetable")
def test_timetable_in_room_zone_on_dst_change(client: TestClient, kc: FakeKeycloak, rooms: Engine) -> None:
    sign_in(client, kc)
    november = datetime(datetime.now(UTC).year + 1, 11, 1, tzinfo=UTC)
    sunday = november + timedelta(days=(6 - november.weekday()) % 7)
    with rooms.begin() as conn:
        conn.execute(
            text("""
                INSERT INTO timetable_slots
                    (id, tenant_id, academic_year_id, subject_offering_id, weekday, start, "end",
                     room_id, staff_profile_ids, effective_from, effective_to)
                VALUES ('m59-dst', 'ten-ls', 'cal-ls-2026', 'm16-off', 7, '01:30', '01:45',
                        'm59-other-room', '{}', :day, :day)
                """),
            {"day": sunday.date()},
        )
    try:
        room = "m59-other-room"
        for utc_hour in (5, 6):
            start = sunday.replace(hour=utc_hour, minute=30)
            minute = timedelta(minutes=1)
            post(client, BOOK, body(start - minute, start, room), 201)
            post(client, BOOK, body(start - minute, start + timedelta(microseconds=1), room), 409)
            post(client, BOOK, body(start, start + minute, room), 409)
            post(client, BOOK, body(start + 15 * minute, start + 16 * minute, room), 201)
        start = sunday.replace(hour=5, minute=30) + timedelta(days=7)
        post(client, BOOK, body(start, start + timedelta(minutes=1), room), 201)
    finally:
        with rooms.begin() as conn:
            conn.execute(text("DELETE FROM timetable_slots WHERE id = 'm59-dst'"))
