"""Trips started and ended on a device without a signal, and delay alerts that reach the guardians."""

from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from sqlalchemy.exc import ProgrammingError
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from nexus.modules.m07.channels import LogChannel, dev_channels
from nexus.settings import Settings
from nexus.workers.outbox import notifications, run_once
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.db.m52 import manager, post, tap
from tests.db.m52 import transport_db as transport_db
from tests.db.m60 import API, GUARDIAN, OTHER_STAFF, TENANT_A, TENANT_B, tenant_ids
from tests.fake_keycloak import FakeKeycloak

TRIP = "transport-trips/trip-ten-nb/status"
EVENT = "m52.delayAlert.sent"


def instant(value: object) -> datetime:
    return datetime.fromisoformat(str(value).replace("Z", "+00:00"))


def second_trip(engine: Engine) -> str:
    with engine.begin() as conn:
        conn.execute(
            text("""
            INSERT INTO transport_trips (id, tenant_id, route_id, vehicle_id, date, status)
            VALUES ('trip-second', 'ten-nb', 'route-ten-nb', 'vehicle-ten-nb', current_date, 'scheduled')
            """)
        )
    return "transport-trips/trip-second/status"


def test_replay_and_device_time(client: TestClient, kc: FakeKeycloak, transport_db: Engine) -> None:
    manager(client, kc)
    other = second_trip(transport_db)
    tapped = datetime.now(UTC).replace(microsecond=0) - timedelta(minutes=50)
    start = tap("start", at=tapped)
    started = post(client, TRIP, start, 200)
    assert instant(started["startedAt"]) == tapped
    assert not {"startedClientId", "startedDeviceId", "startedByStaffProfileId"} & set(started)
    assert post(client, TRIP, start, 200) == started
    post(client, TRIP, {**start, "deviceId": "other-device"}, 409)
    post(client, TRIP, tap("start"), 409)
    post(client, other, start, 409)

    end = tap("end", at=tapped - timedelta(hours=3), delayMinutes=5)
    ended = post(client, TRIP, end, 200)
    assert ended["endedAt"] == ended["startedAt"] == started["startedAt"]
    assert post(client, TRIP, end, 200) == ended
    assert post(client, TRIP, start, 200) == ended
    post(client, TRIP, tap("end", delayMinutes=5), 409)

    post(client, other, tap("start", at=datetime.now(UTC) - timedelta(days=4)), 422)
    ahead = post(client, other, tap("start", at=datetime.now(UTC) + timedelta(hours=2), device=None), 200)
    assert instant(ahead["startedAt"]) <= datetime.now(UTC)
    for body in ({"action": "start"}, {**tap("start"), "clientId": "x"}, {"action": "cancel", "clientId": "x"}):
        post(client, other, body, 422)
    with transport_db.begin() as conn:
        rows = conn.scalars(
            text("SELECT changes::text FROM audit_events WHERE target_id = 'trip-ten-nb' AND tenant_id = 'ten-nb'")
        ).all()
        assert len(rows) >= 2
        assert not any("bus-device" in row or str(start["clientId"]) in row for row in rows)
        conn.execute(text("SET LOCAL ROLE nexus_app"))
        conn.execute(text("SELECT set_config('app.tenant_id', 'ten-nb', true)"))
        with pytest.raises(ProgrammingError), conn.begin_nested():
            conn.execute(text("UPDATE transport_trips SET vehicle_id = vehicle_id WHERE id = 'trip-ten-nb'"))


def test_scan_arrives_after_the_end(client: TestClient, kc: FakeKeycloak, transport_db: Engine) -> None:
    manager(client, kc)
    with transport_db.begin() as conn:
        learner = tenant_ids(conn, TENANT_A)["learner"]
    stop = {"learnerId": learner, "routeId": "route-ten-nb", "stopId": "a", "validFrom": "2000-01-01", "validTo": None}
    post(client, "stop-assignments", stop, 201)
    now = datetime.now(UTC)
    post(client, TRIP, tap("start", at=now - timedelta(minutes=40)), 200)
    post(client, TRIP, tap("end", at=now - timedelta(minutes=10), delayMinutes=None), 200)
    for minutes, expected in ((20, 201), (5, 409), (50, 409)):
        at = (now - timedelta(minutes=minutes)).isoformat().replace("+00:00", "Z")
        body = {"tripId": "trip-ten-nb", "learnerId": learner, "stopId": "a", "event": "alighted", "method": "manual"}
        post(client, "boarding-scans", {**body, "at": at, "clientId": str(uuid4()), "deviceId": "bus-device"}, expected)


def test_replay_by_someone_else(client: TestClient, kc: FakeKeycloak, transport_db: Engine) -> None:
    manager(client, kc)
    start = tap("start")
    post(client, TRIP, start, 200)
    with transport_db.begin() as conn:
        another = tenant_ids(conn, TENANT_A)["staff2"]
        conn.execute(
            text("UPDATE transport_trips SET started_by_staff_profile_id = :s WHERE id = 'trip-ten-nb'"),
            {"s": another},
        )
    post(client, TRIP, start, 409)


@pytest.mark.anyio
async def test_alert_reaches_guardians(
    client: TestClient, kc: FakeKeycloak, transport_db: Engine, test_db: DbUrls
) -> None:
    manager(client, kc)
    with transport_db.begin() as conn:
        learner = tenant_ids(conn, TENANT_A)["learner"]
        conn.execute(
            text("""
                INSERT INTO guardian_relationships
                    (id, tenant_id, guardian_person_id, learner_person_id, kind, parental_responsibility,
                     lives_with_learner, contact_priority, pickup_right, effective_from)
                SELECT 'm52-trip-relationship', l.tenant_id, u.person_id, l.person_id, 'parent', true,
                    true, 1, 'not_allowed', '2000-01-01'
                FROM learners l JOIN users u ON u.tenant_id = l.tenant_id AND u.email = :email
                WHERE l.id = :learner ON CONFLICT DO NOTHING
            """),
            {"email": GUARDIAN["email"], "learner": learner},
        )
    stop = {"learnerId": learner, "routeId": "route-ten-nb", "stopId": "a", "validFrom": "2000-01-01", "validTo": None}
    post(client, "stop-assignments", stop, 201)
    body = {"tripId": "trip-ten-nb", "delayMinutes": 10, "message": "Heavy traffic"}
    sent = post(client, "delay-alerts", body, 201)
    assert sent["delivered"] == sent["failed"] == 0
    with transport_db.begin() as conn:
        payload = conn.scalar(text("SELECT payload FROM domain_events_outbox WHERE event_id = :e"), {"e": sent["id"]})
        assert payload == {
            "recipientPersonIds": payload["recipientPersonIds"],
            "values": {"minutes": 10, "message": "Heavy traffic"},
            "channels": ["push", "sms", "email"],
        }
        assert len(payload["recipientPersonIds"]) == sent["recipients"]
        assert payload["recipientPersonIds"]
        templates = text("SELECT count(*) FROM notification_templates WHERE event_type = :e")
        assert conn.scalar(templates, {"e": EVENT}) == 9
        user, person = conn.execute(
            text("SELECT id, person_id FROM users WHERE email = :e AND tenant_id = 'ten-nb'"), {"e": GUARDIAN["email"]}
        ).one()
        # Quiet hours all day: a late bus must not ring at night, unlike an emergency (D279).
        conn.execute(
            text("""
                INSERT INTO notification_preferences
                    (id, tenant_id, user_id, channel, event_type, enabled, quiet_start, quiet_end, time_zone)
                VALUES ('m52-test-pref', 'ten-nb', :u, 'sms', :e, true, '00:00', '23:59', 'UTC')
            """),
            {"u": user, "e": EVENT},
        )
    engine = create_async_engine(test_db.app_url)
    sink = LogChannel()
    try:
        await run_once(
            async_sessionmaker(engine), Settings(environment="test", region="in"), notifications(dev_channels(sink))
        )
    finally:
        await engine.dispose()
        with transport_db.begin() as conn:
            conn.execute(text("DELETE FROM notification_preferences WHERE id = 'm52-test-pref'"))
    with transport_db.connect() as conn:
        rows = conn.execute(
            text(
                "SELECT channel, status FROM notification_deliveries WHERE event_id = :e AND recipient_person_id = :p"
            ),
            {"e": sent["id"], "p": person},
        ).all()
    assert {channel: status for channel, status in rows} == {"push": "failed", "sms": "suppressed", "email": "sent"}
    assert any("10" in message.body and "Heavy traffic" in message.body for message in sink.sent)
    found = client.get(API + "delay-alerts").json()["items"][0]
    assert (found["id"], found["delivered"], found["failed"]) == (sent["id"], sent["recipients"], 0)
    sign_in(client, kc, **OTHER_STAFF)
    assert str(sent["id"]) not in client.get(API + "delay-alerts").text
    with transport_db.begin() as conn:
        conn.execute(text("SET LOCAL ROLE nexus_app"))
        conn.execute(text("SELECT set_config('app.tenant_id', :t, true)"), {"t": TENANT_B})
        assert conn.scalar(text("SELECT count(*) FROM transport_trips WHERE id = 'trip-ten-nb'")) == 0
