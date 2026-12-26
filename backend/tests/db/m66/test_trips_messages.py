"""M66 family messages: a completed count tells the right families once, in words that name nobody (NEX-837)."""

from datetime import UTC, datetime, timedelta
from typing import Any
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
from tests.db.m52 import manager, post
from tests.db.m60 import API, GUARDIAN, TENANT_A, tenant_ids
from tests.db.m64 import activities_db as activities_db
from tests.db.m66 import minor_participant as minor_participant
from tests.db.m66 import record_consent, trip_input, version_input
from tests.db.m66 import trips_db as trips_db
from tests.db.m66.test_trips_groups import ensure_second_learner
from tests.db.m66.test_trips_journey import iso, sample_plan, sign_as
from tests.db.m66.test_trips_readiness import approve_risk, link, person_of
from tests.fake_keycloak import FakeKeycloak


async def dispatch(test_db: DbUrls) -> None:
    engine = create_async_engine(test_db.app_url)
    try:
        await run_once(
            async_sessionmaker(engine),
            Settings(environment="test", region="in"),
            notifications(dev_channels(LogChannel())),
        )
    finally:
        await engine.dispose()


def sent(db: Engine) -> list[tuple[str, str]]:
    with db.connect() as conn:
        rows = conn.execute(text("SELECT learner_id, kind FROM trip_messages ORDER BY created_at, learner_id"))
        return [(row.learner_id, row.kind) for row in rows]


@pytest.mark.anyio
async def test_a_completed_count_tells_the_right_families_once(
    client: TestClient, kc: FakeKeycloak, trips_db: Engine, test_db: DbUrls, minor_participant: None
) -> None:
    manager(client, kc)
    with trips_db.begin() as conn:
        ids = tenant_ids(conn, TENANT_A)
        child, late = ids["learner"], ensure_second_learner(conn)
        people = {learner: person_of(conn, learner) for learner in (child, late)}
        was_minor = conn.scalar(text("SELECT is_minor FROM people WHERE id=:p"), {"p": people[late]})
        conn.execute(text("UPDATE people SET is_minor=true WHERE id=:p"), {"p": people[late]})
        conn.execute(text("DELETE FROM guardian_relationships WHERE id LIKE 'm66-%'"))
        mother = str(conn.scalar(text("SELECT person_id FROM users WHERE email=:e"), {"e": GUARDIAN["email"]}))
        others = conn.scalars(
            text("SELECT id FROM people WHERE tenant_id=:t AND id<>:m AND NOT is_minor ORDER BY id LIMIT 2"),
            {"t": TENANT_A, "m": mother},
        ).all()
        leader = conn.execute(
            text("SELECT u.id, u.email FROM users u JOIN role_profiles rp ON rp.person_id=u.person_id WHERE rp.id=:rp"),
            {"rp": ids["staff1"]},
        ).one()
        link(conn, "mother", mother, child)
        link(conn, "barred", others[0], child)
        link(conn, "other", others[1], late)
        conn.execute(
            text(
                "UPDATE guardian_relationships SET pickup_right='court_restricted', court_order_note='v1:1:AAAA:AAAA' "
                "WHERE id='m66-consent-barred'"
            )
        )
    try:
        body = {**trip_input(ids), "learnerIds": [child, late]}
        trip_id = str(post(client, "trips", {"trip": body, "version": version_input()}, 201)["id"])
        approve_risk(client, trip_id)
        post(client, f"trips/{trip_id}/status", {"action": "open_consent"}, 200)
        record_consent(trips_db, trip_id)
        post(client, f"trips/{trip_id}/status", {"action": "confirm"}, 200)
        view: Any = post(client, f"trips/{trip_id}/journey/plan", sample_plan(1), 200)
        points = {cp["kind"]: cp["id"] for cp in view["checkpoints"]}
        at = datetime.now(UTC) - timedelta(minutes=10)

        def mark(point: str, kind: str, ref: str, expected: int = 201) -> dict[str, object]:
            row: dict[str, object] = {
                "tripId": trip_id,
                "tripVersion": 1,
                "checkpointId": points[point],
                "personKind": kind,
                "personRefId": ref,
                "status": "present",
                "recordedAt": iso(at),
                "clientId": str(uuid4()),
                "deviceId": "dev-1",
            }
            post(client, "trip-journey-marks", row, expected)
            return row

        def clear(point: str, missing: list[str]) -> dict[str, object]:
            row: dict[str, object] = {
                "tripId": trip_id,
                "tripVersion": 1,
                "checkpointId": points[point],
                "clearedAt": iso(at + timedelta(seconds=1)),
                "exceptedPeople": [{"kind": "learner", "refId": ref} for ref in missing],
                "reason": "Comes later" if missing else None,
                "clientId": str(uuid4()),
                "deviceId": "dev-1",
            }
            if missing:  # only the trip leader may close a count with a gap
                sign_as(client, kc, tenant=TENANT_A, email=leader.email, sub=f"kc-{leader.id}")
            post(client, "trip-journey-clearances", row, 201)
            post(client, "trip-journey-clearances", row, 200)
            manager(client, kc)
            return row

        def count(point: str, learners: list[str], missing: list[str]) -> dict[str, object]:
            for person in view["participants"]:
                if person["kind"] != "learner":
                    mark(point, person["kind"], person["refId"])
            for learner in learners:
                mark(point, "learner", learner)
            return clear(point, missing)

        # A mark alone says nothing; a short count tells only the family of the learner who was counted.
        mark("departure", "learner", child)
        assert sent(trips_db) == []
        count("departure", [], [late])
        assert sent(trips_db) == [(child, "left")]
        mark("departure", "learner", child)
        assert sent(trips_db) == [(child, "left")]
        # The late learner's own mark completes the count for that family.
        replay = mark("departure", "learner", late)
        post(client, "trip-journey-marks", replay, 200)
        assert sent(trips_db) == [(child, "left"), (late, "left")]

        with trips_db.connect() as conn:
            events = conn.execute(
                text("SELECT payload FROM domain_events_outbox WHERE event_type='m66.tripMessage.left'")
            ).all()
            bodies = conn.scalars(
                text("SELECT body FROM notification_templates WHERE event_type='m66.tripMessage.left'")
            ).all()
        told = [person for event in events for person in event.payload["recipientPersonIds"]]
        assert sorted(told) == sorted([mother, others[1]])
        assert all(set(event.payload) == {"recipientPersonIds", "channels", "institutionId"} for event in events)
        assert len(bodies) == 3 and "A school trip has left. Open Trips for details." in bodies

        # The link of the other family ends while the message waits, so only one is delivered.
        with trips_db.begin() as conn:
            conn.execute(
                text("UPDATE guardian_relationships SET effective_to='2001-01-01' WHERE id='m66-consent-other'")
            )
        await dispatch(test_db)
        with trips_db.connect() as conn:
            delivered = conn.scalars(
                text("SELECT recipient_person_id FROM notification_deliveries WHERE event_id LIKE 'tmg%'")
            ).all()
        assert set(delivered) == {mother}

        # A rest stop is not the place; the activity is. An adult learner's family hears nothing.
        with trips_db.begin() as conn:
            conn.execute(text("UPDATE people SET is_minor=false WHERE id=:p"), {"p": people[late]})
        count("stop", [child, late], [])
        assert len(sent(trips_db)) == 2
        count("activity", [child, late], [])
        count("return", [child, late], [])
        assert sent(trips_db)[2:] == [(child, "arrived"), (child, "returned")]

        # The family reads the time of the count, for its own child only.
        path = API + f"trips/{trip_id}/messages"
        assert client.get(path).json()["items"] == []
        sign_in(client, kc, **GUARDIAN)
        items = client.get(path).json()["items"]
        assert [i["kind"] for i in items] == ["left", "arrived", "returned"]
        assert {i["learnerId"] for i in items} == {child}
        assert all(i["countedAt"][:19] == iso(at)[:19] for i in items)
        with trips_db.begin() as conn:
            conn.execute(
                text("UPDATE guardian_relationships SET parental_responsibility=false WHERE id='m66-consent-mother'")
            )
        gone = client.get(path)
        assert gone.status_code == 404 or gone.json()["items"] == []
    finally:
        with trips_db.begin() as conn:
            conn.execute(text("UPDATE people SET is_minor=:m WHERE id=:p"), {"m": was_minor, "p": people[late]})


def test_messages_are_append_only(trips_db: Engine) -> None:
    with trips_db.connect() as conn:
        for right in ("UPDATE", "DELETE"):
            allowed = text("SELECT has_table_privilege('nexus_app', 'trip_messages', :right)")
            assert not conn.scalar(allowed, {"right": right})
        with pytest.raises(ProgrammingError):
            conn.execute(text("TRUNCATE trip_messages"))
