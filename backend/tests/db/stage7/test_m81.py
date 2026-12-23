"""M81 sustainability (D247, D278, D304): the server calculates, a person approves, and nobody's trips are stored."""

import asyncio
from collections.abc import Awaitable, Callable
from datetime import UTC, date, datetime, timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

from nexus.modules.m81.carbon import cents
from nexus.modules.m81.jobs import take_month
from tests.db.conftest import DbUrls
from tests.db.stage7 import OTHER, SCHOOL, TENANT, audited, insert, owner, person, read, send, staff_of
from tests.db.stage7 import stage7_db as stage7_db
from tests.db.stage7.test_m79 import TOM
from tests.db.stage7.test_m80 import device
from tests.fake_keycloak import FakeKeycloak

AT = datetime(2026, 4, 1, 6, tzinfo=UTC)
OCTOBER = {"periodStart": "2026-10-01", "periodEnd": "2026-10-31"}
USAGE = {"institutionId": SCHOOL, "activity": "electricity", "quantity": 1000.5, "participantCount": None, **OCTOBER}
FACTOR = {"activity": "electricity", "kgCo2ePerUnit": 0.5, "sourceLabel": " Our supplier ", "validFrom": "2026-08-01"}
REPORT = {"institutionId": SCHOOL, **OCTOBER}


def factor(engine: Engine, row_id: str, activity: str, kg: float, tenant: str | None = None, unit: str = "kwh") -> None:
    with engine.begin() as conn:
        insert(conn, "esg_emission_factors", id=row_id, tenant_id=tenant, activity=activity, unit=unit,
               kg_co2e_per_unit=kg, source_label="Demo", valid_from=date(2026, 4, 1), created_at=AT)  # fmt: skip


@pytest.fixture
def platform(stage7_db: Engine) -> Engine:
    factor(stage7_db, "f-electricity", "electricity", 0.7)
    factor(stage7_db, "f-bus", "bus", 0.1, unit="km")
    factor(stage7_db, "f-far", "electricity", 9, tenant=OTHER)
    return stage7_db


def test_entering_usage(client: TestClient, kc: FakeKeycloak, stage7_db: Engine) -> None:
    owner(client, kc)
    made = send(client, "POST", "esg-resource-records", USAGE, 201)
    assert (made["category"], made["unit"], made["source"], made["meterId"]) == ("energy", "kwh", "manual", None)
    assert made["quantity"] == 1000.5
    overlap = {**USAGE, "periodStart": "2026-10-31", "periodEnd": "2026-11-02"}
    send(client, "POST", "esg-resource-records", overlap, 409)
    bus = {**USAGE, "activity": "bus", "participantCount": 5}
    for wrong in ({**bus, "participantCount": 4}, {**bus, "participantCount": None}, {**USAGE, "participantCount": 9},
                  {**USAGE, "institutionId": "ins-nb"}, {**USAGE, "quantity": -1}, {**USAGE, "source": "meter"},
                  {**USAGE, "periodEnd": "2026-09-30"}, {**USAGE, "periodEnd": "2027-10-02"},
                  {**USAGE, "periodEnd": "2027-09-30"}, {**bus, "personId": "per-1"}):  # fmt: skip
        send(client, "POST", "esg-resource-records", wrong, 422)
    send(client, "POST", "esg-resource-records", bus, 201)
    assert [row["activity"] for row in read(client, "esg-resource-records?category=travel")] == ["bus"]
    assert read(client, "esg-resource-records?category=fuel", 400) == "invalid_request"
    assert send(client, "DELETE", f"esg-resource-records/{made['id']}", None, 200)["id"] == made["id"]
    send(client, "DELETE", f"esg-resource-records/{made['id']}", None, 404)
    with stage7_db.connect() as conn:
        assert audited(conn, made["id"]) == ["removed"]
    person(client, kc, TOM)
    send(client, "POST", "esg-resource-records", USAGE, 403)


def test_factors(client: TestClient, kc: FakeKeycloak, platform: Engine, test_db: DbUrls) -> None:
    owner(client, kc)
    assert {row["id"] for row in read(client, "esg-emission-factors")} == {"f-electricity", "f-bus"}
    first = send(client, "POST", "esg-emission-factors", FACTOR, 201)
    assert (first["kgCo2ePerUnit"], first["sourceLabel"], first["unit"]) == (0.5, "Our supplier", "kwh")
    send(client, "POST", "esg-emission-factors", FACTOR, 409)
    second = send(client, "POST", "esg-emission-factors", {**FACTOR, "validFrom": "2026-11-01"}, 201)
    own = [row for row in read(client, "esg-emission-factors?activity=electricity") if row["tenantId"]]
    assert [(row["validFrom"], row["validTo"]) for row in own] == [("2026-11-01", None), ("2026-08-01", "2026-10-31")]
    send(client, "DELETE", f"esg-emission-factors/{first['id']}", None, 409)  # not the newest
    for foreign in ("f-electricity", "f-far"):
        send(client, "DELETE", f"esg-emission-factors/{foreign}", None, 404)
    send(client, "DELETE", f"esg-emission-factors/{second['id']}", None, 200)
    (open_again,) = [row for row in read(client, "esg-emission-factors?activity=electricity") if row["tenantId"]]
    assert open_again["validTo"] is None

    async def tamper(statement: str) -> int:
        engine = create_async_engine(test_db.app_url)
        try:
            async with engine.begin() as conn:
                await conn.execute(text(f"SELECT set_config('app.tenant_id', '{TENANT}', true)"))
                return (await conn.execute(text(statement))).rowcount
        finally:
            await engine.dispose()

    for statement in ("DELETE FROM esg_emission_factors WHERE id = 'f-bus'",
                      "UPDATE esg_emission_factors SET valid_to = '2026-05-01' WHERE id = 'f-bus'"):  # fmt: skip
        assert asyncio.run(tamper(statement), loop_factory=asyncio.SelectorEventLoop) == 0


def test_a_report(client: TestClient, kc: FakeKeycloak, platform: Engine) -> None:
    owner(client, kc)
    send(client, "POST", "esg-carbon-reports", REPORT, 409)  # nothing to count
    entry = send(client, "POST", "esg-resource-records", USAGE, 201)
    send(client, "POST", "esg-resource-records", {**USAGE, "activity": "bus", "participantCount": 40}, 201)
    outside = {**USAGE, "periodStart": "2026-11-01", "periodEnd": "2026-11-30"}
    send(client, "POST", "esg-resource-records", outside, 201)
    own = send(client, "POST", "esg-emission-factors", FACTOR, 201)
    report = send(client, "POST", "esg-carbon-reports", REPORT, 201)
    lines = {line["activity"]: (line["factorId"], line["kgCo2e"]) for line in report["lines"]}
    assert lines == {"electricity": (own["id"], 500.25), "bus": ("f-bus", 100.05)}
    assert report["totalKgCo2e"] == 600.3 and report["status"] == "draft"
    send(client, "POST", "esg-carbon-reports", REPORT, 409)
    send(client, "POST", "esg-carbon-reports", {**REPORT, "totalKgCo2e": 1}, 422)
    send(client, "DELETE", f"esg-emission-factors/{own['id']}", None, 409)  # in use
    path = f"esg-carbon-reports/{report['id']}"
    assert send(client, "PATCH", path, {"narrative": " Less than last year. "}, 200)["narrative"]
    send(client, "PATCH", path, {"narrative": "x", "totalKgCo2e": 0}, 422)

    send(client, "DELETE", f"esg-resource-records/{entry['id']}", None, 200)
    send(client, "POST", f"{path}/approve", None, 409)  # the numbers are no longer true
    send(client, "DELETE", path, None, 200)
    again = send(client, "POST", "esg-carbon-reports", REPORT, 201)
    path = f"esg-carbon-reports/{again['id']}"
    send(client, "POST", f"{path}/withdraw", None, 409)
    approved = send(client, "POST", f"{path}/approve", None, 200)
    assert approved["approvedByStaffProfileId"] and approved["approvedAt"]
    for method, tail, body in (("PATCH", "", {"narrative": "x"}), ("DELETE", "", None), ("POST", "/approve", None)):
        send(client, method, path + tail, body, 409)
    for change in ("UPDATE esg_carbon_reports SET total_kg_co2e = 1", "DELETE FROM esg_carbon_reports"):
        with pytest.raises(DBAPIError, match="only be withdrawn"), platform.begin() as conn:
            conn.execute(text(change))
    assert send(client, "POST", f"{path}/withdraw", None, 200)["status"] == "withdrawn"
    send(client, "POST", f"{path}/withdraw", None, 409)
    send(client, "POST", "esg-carbon-reports", {**REPORT, "institutionId": None}, 201)


def test_ai_texts_never_approve(client: TestClient, kc: FakeKeycloak, platform: Engine) -> None:
    owner(client, kc)
    send(client, "POST", "esg-resource-records", USAGE, 201)
    report = send(client, "POST", "esg-carbon-reports", REPORT, 201)["id"]
    with platform.begin() as conn:
        for name in ("one", "two", "three"):
            insert(conn, "esg_report_drafts", id=name, tenant_id=TENANT, report_id=report, locale="en-IN",
                   proposed_narrative=f"Text {name}", highlights=["Mostly electricity"], reasons=["Totals only"],
                   decision="pending", created_at=AT)  # fmt: skip
    assert len(read(client, f"esg-report-drafts?reportId={report}&decision=pending")) == 3
    assert read(client, "esg-report-drafts?reportId=nobody", 404) == "not_found"
    assert send(client, "POST", "esg-report-drafts/one/decision", {"decision": "accepted"}, 200)["decidedAt"]
    (row,) = read(client, "esg-carbon-reports")
    assert (row["narrative"], row["status"]) == ("Text one", "draft")
    send(client, "POST", "esg-report-drafts/one/decision", {"decision": "dismissed"}, 409)
    send(client, "POST", "esg-report-drafts/two/decision", {"decision": "pending"}, 422)
    send(client, "POST", f"esg-carbon-reports/{report}/approve", None, 200)
    send(client, "POST", "esg-report-drafts/two/decision", {"decision": "accepted"}, 409)
    send(client, "POST", "esg-report-drafts/two/decision", {"decision": "dismissed"}, 200)
    person(client, kc, TOM)
    read(client, "esg-report-drafts", 403)


def month(engine: Engine, name: str, figures: list[tuple[datetime, float]]) -> None:
    device(engine, name, kind="energy_meter")
    with engine.begin() as conn:
        insert(conn, "iot_energy_meters", id=f"m-{name}", tenant_id=TENANT, device_id=name, utility="electricity",
               unit="kwh", facility_id=None)  # fmt: skip
        for number, (at, value) in enumerate(figures):
            insert(conn, "iot_readings", id=f"{name}-{number}", tenant_id=TENANT, device_id=name, metric="energy_kwh",
                   value=value, recorded_at=at, received_at=at)  # fmt: skip


@pytest.fixture
def take(client: TestClient, test_db: DbUrls) -> Callable[[datetime], int]:
    async def work(now: datetime) -> int:
        engine = create_async_engine(test_db.app_url)
        try:
            async with AsyncSession(engine) as session, session.begin():
                await session.execute(text(f"SELECT set_config('app.tenant_id', '{TENANT}', true)"))
                return await take_month(session, TENANT, now)
        finally:
            await engine.dispose()

    def run(now: datetime) -> int:
        job: Awaitable[int] = work(now)
        return asyncio.run(job, loop_factory=asyncio.SelectorEventLoop)  # type: ignore[arg-type]

    return run


def test_meters_bring_whole_months(
    client: TestClient, kc: FakeKeycloak, stage7_db: Engine, take: Callable[[datetime], int]
) -> None:
    with stage7_db.connect() as conn:
        zone = conn.scalar(text("SELECT time_zone FROM institutions WHERE id = :i"), {"i": SCHOOL})
    assert zone == "Europe/London"  # the clocks change within the month
    start, end = datetime(2026, 9, 30, 23, tzinfo=UTC), datetime(2026, 11, 1, tzinfo=UTC)
    hour = timedelta(hours=1)
    good: list[tuple[datetime, float]] = [(start - 30 * hour, 5), (start + hour, 100), (start + 300 * hour, 700),
                                          (end - hour, 1100.5), (end + 40 * hour, 1200)]  # fmt: skip
    month(stage7_db, "good", good)
    month(stage7_db, "swapped", [(start, 900), (start + 200 * hour, 3), (end, 1000)])
    month(stage7_db, "silent", [(start, 900), (end - 100 * hour, 1000)])
    assert take(end + 47 * hour) == 0  # late figures may still come
    now = end + 49 * hour
    assert take(now) == 1 and take(now) == 0
    owner(client, kc)
    (row,) = read(client, "esg-resource-records")
    assert (row["source"], row["meterId"], row["quantity"]) == ("meter", "m-good", 1000.5)
    assert (row["periodStart"], row["periodEnd"]) == ("2026-10-01", "2026-10-31")
    assert row["recordedByStaffProfileId"] is None
    send(client, "DELETE", f"esg-resource-records/{row['id']}", None, 409)
    send(client, "POST", "esg-resource-records", USAGE, 409)


def test_what_a_person_entered_wins(
    client: TestClient, kc: FakeKeycloak, stage7_db: Engine, take: Callable[[datetime], int]
) -> None:
    owner(client, kc)
    send(client, "POST", "esg-resource-records", USAGE, 201)
    month(stage7_db, "good", [(datetime(2026, 9, 30, 18, tzinfo=UTC), 1), (datetime(2026, 10, 31, 18, tzinfo=UTC), 9)])
    assert take(datetime(2026, 11, 5, tzinfo=UTC)) == 0


def test_only_approved_reports_for_readers(client: TestClient, kc: FakeKeycloak, stage7_db: Engine) -> None:
    """Someone who may only read never sees a draft, not even by asking for one."""
    line = '[{"activity":"bus","quantity":1,"unit":"km","factorId":"f","kgCo2e":1}]'
    right = "m81.sustainability.read"
    with stage7_db.begin() as conn:
        for name, status, staff in (("rep-draft", "draft", None), ("rep-done", "approved", staff_of(conn))):
            month = date(2026, 4 if staff else 5, 1)
            insert(conn, "esg_carbon_reports", id=name, tenant_id=TENANT, institution_id=SCHOOL, period_start=month,
                   period_end=month, lines=line, total_kg_co2e=1, status=status, created_at=AT,
                   approved_by_staff_profile_id=staff, approved_at=AT if staff else None)  # fmt: skip
        role = conn.scalar(
            text(
                "SELECT a.role_id FROM role_assignments a JOIN users u ON u.id = a.user_id WHERE u.email = :e LIMIT 1"
            ),
            {"e": TOM},
        )
        insert(conn, "role_permissions", role_id=role, permission_code=right, tenant_id=TENANT)
    try:
        person(client, kc, TOM)
        assert [row["id"] for row in read(client, "esg-carbon-reports")] == ["rep-done"]
        assert read(client, "esg-carbon-reports?status=draft") == []
        read(client, "esg-report-drafts", 403)
        send(client, "POST", "esg-carbon-reports/rep-done/withdraw", None, 403)
    finally:
        with stage7_db.begin() as conn:
            conn.execute(
                text("DELETE FROM role_permissions WHERE role_id = :r AND permission_code = :c"),
                {"r": role, "c": right},
            )


@pytest.mark.parametrize(("value", "expected"), [(0.125, 0.13), (2.675, 2.68), (1.005, 1.0), (8176.75, 8176.75)])
def test_rounding_is_the_one_of_the_screens(value: float, expected: Any) -> None:
    assert cents(value) == expected
