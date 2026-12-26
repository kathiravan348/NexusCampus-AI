"""My numbers and the weekly summary (NEX-864, D344): own choice, present rights, and a message without numbers."""

import asyncio
from datetime import UTC, date, datetime
from typing import Any
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from nexus.modules.m28.weekly import EVENT, due_week, summarise_all
from nexus.settings import Settings
from tests.db.conftest import DbUrls
from tests.db.first_year.school import School, provision, set_up
from tests.db.first_year.test_places import reader
from tests.db.first_year.test_year import admit
from tests.fake_keycloak import FakeKeycloak

URL = "/api/v1/me/numbers"
READS = ["m12.admissions.read", "m13.learner.read"]
CODES = ["learnersEnrolled", "enquiriesOpen"]
# Far enough ahead for the clock of the test school, in every time zone the middle of a Monday or Tuesday.
MONDAY = datetime(2027, 1, 4, 8, tzinfo=UTC)


def work(urls: DbUrls, now: datetime) -> int:
    async def run() -> int:
        engine = create_async_engine(urls.app_url)
        try:
            settings = Settings(environment="test", region="in", database_url=urls.app_url)  # type: ignore[arg-type]
            return await summarise_all(async_sessionmaker(engine, expire_on_commit=False), settings, now)
        finally:
            await engine.dispose()

    return asyncio.run(run(), loop_factory=asyncio.SelectorEventLoop)


def mine(client: TestClient) -> dict[str, Any]:
    answer = client.get(URL)
    assert answer.status_code == 200, answer.text
    found: dict[str, Any] = answer.json()
    return found


def save(client: TestClient, codes: list[str], weekly: bool, expected: int = 200) -> None:
    headers = {"Idempotency-Key": str(uuid4()), CSRF_HEADER: client.cookies[CSRF_COOKIE]}
    answer = client.put(URL, json={"codes": codes, "weekly": weekly}, headers=headers)
    assert answer.status_code == expected, answer.text


def told(engine: Engine, tenant: str) -> list[dict[str, Any]]:
    query = "SELECT payload FROM domain_events_outbox WHERE event_type = :e AND tenant_id = :t"
    with engine.connect() as conn:
        return list(conn.scalars(text(query), {"e": EVENT, "t": tenant}))


def test_the_day_of_the_summary() -> None:
    monday = date(2027, 1, 4)
    assert due_week(datetime(2027, 1, 4, 5, 59, tzinfo=UTC)) is None
    assert due_week(datetime(2027, 1, 4, 6, tzinfo=UTC)) == monday
    assert due_week(datetime(2027, 1, 5, 23, 59, tzinfo=UTC)) == monday
    assert due_week(datetime(2027, 1, 6, tzinfo=UTC)) is None


def test_my_numbers(client: TestClient, kc: FakeKeycloak, test_db: DbUrls) -> None:
    provision(client, test_db, "k12")
    s = School(client, kc, "k12")
    assert client.get(URL).status_code == 401
    s.enter("head")
    ids = set_up(s)
    admit(s, ids)
    kinds = ["institution", "campus"]
    role = s.post("roles", {"name": "Look", "permissions": READS, "allowedScopeKinds": kinds})["id"]
    reader(s, "main", "campus", ids["campus"], role)
    engine = create_engine(test_db.owner_url)
    try:
        save(client, ["learnersEnrolled"], False)
        s.enter("main")
        assert mine(client)["codes"] == []  # the head's choice stays the head's
        offered = {row["code"] for row in mine(client)["choices"]}
        assert set(CODES) <= offered and "feesMonth" not in offered

        save(client, ["feesMonth"], False, 400)  # a right this person does not hold
        save(client, ["nothing"], False, 400)
        save(client, [CODES[0], CODES[0]], False, 400)
        save(client, [], True, 400)
        assert mine(client)["codes"] == []

        save(client, CODES, True)
        now = mine(client)
        assert now["codes"] == CODES and now["weekly"] is True and now["week"] is None
        assert [row["code"] for row in now["figures"]] == CODES
        enrolled = now["figures"][0]["value"]
        assert enrolled > 0

        # Once a week, only for who asked for it, and the message says nothing about the numbers.
        assert work(test_db, MONDAY.replace(day=7)) == 0
        assert work(test_db, MONDAY) == 1 and work(test_db, MONDAY) == 0
        assert work(test_db, MONDAY.replace(day=5)) == 0
        sent = told(engine, s.tenant)
        assert len(sent) == 1 and sent[0]["values"] == {} and len(sent[0]["recipientPersonIds"]) == 1
        week = mine(client)["week"]
        assert week["startsOn"] == "2027-01-04"
        first = {row["code"]: (row["value"], row["previous"]) for row in week["figures"]}
        assert first["learnersEnrolled"] == (enrolled, None)

        # A week later the value of the week before is there; after a gap it is not.
        assert work(test_db, MONDAY.replace(day=11)) == 1
        assert mine(client)["week"]["figures"][0]["previous"] == enrolled
        assert work(test_db, MONDAY.replace(day=25)) == 1
        assert mine(client)["week"]["figures"][0]["previous"] is None

        # A right taken away hides the number at once, also in the summary that was already made.
        gone = {"r": role, "p": "m13.learner.read"}
        with engine.begin() as conn:
            conn.execute(text("DELETE FROM role_permissions WHERE role_id = :r AND permission_code = :p"), gone)
        after = mine(client)
        assert after["codes"] == ["enquiriesOpen"]
        assert [row["code"] for row in after["week"]["figures"]] == ["enquiriesOpen"]
        assert work(test_db, datetime(2027, 2, 1, 8, tzinfo=UTC)) == 1
        with engine.connect() as conn:
            kept = conn.scalar(text("SELECT summary FROM home_views WHERE weekly AND tenant_id = :t"), {"t": s.tenant})
        assert [row["code"] for row in kept] == ["enquiriesOpen"]

        # Switched off: the last summary goes too, and nothing more is sent.
        save(client, ["enquiriesOpen"], False)
        assert mine(client)["week"] is None
        assert work(test_db, datetime(2027, 2, 8, 8, tzinfo=UTC)) == 0 and len(told(engine, s.tenant)) == 4
    finally:
        engine.dispose()
