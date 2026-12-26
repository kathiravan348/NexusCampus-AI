"""The first figures of a home (NEX-853) and the older totals: module rights, places, periods and missing registers."""

import json
from datetime import UTC, date, datetime, time, timedelta
from typing import Any

from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, text

from nexus.modules.m28.home_leader import months_back
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.db.first_year.school import School, provision, set_up
from tests.db.first_year.test_places import reader
from tests.db.first_year.test_year import admit
from tests.db.m28.test_homes import TEACHER, guardian, homes, m13_vault
from tests.fake_keycloak import FakeKeycloak

__all__ = ["homes", "m13_vault"]
URL = "/api/v1/me/figures"
READS = ["m12.admissions.read", "m13.learner.read", "m17.attendance.read", "m18.fees.read", "m28.dashboards.read"]


def home_of(client: TestClient, code: str) -> dict[str, dict[str, Any]]:
    answer = client.get(URL)
    assert answer.status_code == 200, answer.text
    found = next((home for home in answer.json()["homes"] if home["home"] == code), None)
    return {} if found is None else {row["code"]: row for row in found["figures"] + found["series"]}


def test_months_back() -> None:
    assert months_back(date(2026, 1, 31), 0) == date(2026, 1, 1)
    assert months_back(date(2026, 1, 31), 1) == date(2025, 12, 1)
    assert months_back(date(2026, 3, 31), 14) == date(2025, 1, 1)


def test_only_leaders_get_the_leader_home(client: TestClient, kc: FakeKeycloak, homes: Engine) -> None:
    assert client.get(URL).status_code == 401
    guardian(client, kc, homes)
    assert client.get(URL).json()["homes"] == []
    sign_in(client, kc, **TEACHER)
    assert home_of(client, "leader") == {}
    sign_in(client, kc)
    figures = home_of(client, "leader")
    assert figures["feesOverdue"] | {"value": 100, "currency": "INR"} == figures["feesOverdue"]
    assert figures["applications"]["unit"] == "count" and figures["applications"]["currency"] is None

    switch = "UPDATE entitlements SET enabled = :e, source = :s WHERE tenant_id = 'ten-ls' AND module_id = 'M18'"
    with homes.begin() as conn:
        row = conn.execute(
            text("SELECT enabled, source FROM entitlements WHERE tenant_id = 'ten-ls' AND module_id = 'M18'")
        ).one()
        conn.execute(text(switch), {"e": False, "s": "plan"})
    try:
        assert not {"feesMonth", "feesOverdue", "feesMonths"} & set(home_of(client, "leader"))
        totals = [kpi["code"] for kpi in client.get("/api/v1/dashboards/kpis").json()]
        assert totals == ["attendance", "admissions", "learners"]
    finally:
        with homes.begin() as conn:
            conn.execute(text(switch), {"e": row.enabled, "s": row.source})


def fill(db: DbUrls, ids: dict[str, str]) -> date:
    """Two school days, an open register, an overdue invoice and a payment in each of two months."""
    day = datetime.now(UTC).date() - timedelta(days=3)
    lines = json.dumps([{"feeHeadId": "h", "description": "Fee", "amount": 100, "discount": 0, "tax": 0}])
    session = (
        "INSERT INTO attendance_sessions (id, tenant_id, institution_id, mode, date, class_group_id, status, "
        "submitted_at) SELECT :id, tenant_id, institution_id, 'daily', :d, id, CAST(:s AS varchar), "
        "CASE WHEN :s = 'submitted' THEN now() END FROM class_groups WHERE id = :c"
    )
    mark = (
        "INSERT INTO attendance_marks (id, tenant_id, session_id, learner_id, status, method) "
        "SELECT :id || '-m', tenant_id, :id, id, :s, 'manual' FROM learners WHERE id = :l"
    )
    invoice = (
        "INSERT INTO fee_invoices (id, tenant_id, learner_id, invoice_number, currency, issued_on, due_on, lines, "
        "total, paid, status) SELECT 'fig-inv', tenant_id, id, 'FIG-1', 'INR', :d, :d, CAST(:lines AS jsonb), 100, "
        "30, 'part_paid' FROM learners WHERE id = :l"
    )
    payment = (
        "INSERT INTO fee_payments (id, tenant_id, invoice_ids, payer_person_id, currency, amount, method, "
        "receipt_number, received_at, status) SELECT :id, tenant_id, ARRAY['fig-inv'], person_id, 'INR', :a, 'cash', "
        ":id, :at, 'succeeded' FROM learners WHERE id = :l"
    )
    before = datetime.combine(months_back(datetime.now(UTC).date(), 1), time(8), UTC)
    engine = create_engine(db.owner_url)
    with engine.begin() as conn:
        for id_, on, group, status in (
            ("fig-1", day - timedelta(days=1), ids["class"], "submitted"),
            ("fig-2", day, ids["class"], "submitted"),
            ("fig-3", day, ids["target"], "open"),
        ):
            conn.execute(text(session), {"id": id_, "d": on, "c": group, "s": status})
        conn.execute(text(mark), {"id": "fig-1", "s": "absent", "l": ids["a"]})
        conn.execute(text(mark), {"id": "fig-2", "s": "present", "l": ids["a"]})
        conn.execute(text(invoice), {"d": day, "l": ids["a"], "lines": lines})
        conn.execute(text(payment), {"id": "fig-p1", "a": 10, "at": before, "l": ids["a"]})
        conn.execute(text(payment), {"id": "fig-p2", "a": 20, "at": datetime.now(UTC), "l": ids["a"]})
    engine.dispose()
    return day


def test_only_the_places_of_the_right(client: TestClient, kc: FakeKeycloak, test_db: DbUrls) -> None:
    provision(client, test_db, "k12")
    s = School(client, kc, "k12")
    s.enter("head")
    ids = set_up(s)
    admit(s, ids)
    address = {"line1": "2 North Road", "city": "Chennai", "countryCode": "IN"}
    campus = {"institutionId": s.id, "code": "NORTH", "name": "North", "timeZone": None, "address": address}
    north = s.post("campuses", campus)["id"]
    kinds = ["campus", "class"]
    role = s.post("roles", {"name": "Lead", "permissions": READS, "allowedScopeKinds": kinds})["id"]
    bare = s.post("roles", {"name": "Bare", "permissions": READS[-1:], "allowedScopeKinds": kinds})["id"]
    reader(s, "main", "campus", ids["campus"], role)
    reader(s, "north", "campus", north, role)
    reader(s, "class", "class", ids["class"], role)
    reader(s, "bare", "campus", ids["campus"], bare)
    day = fill(test_db, ids)

    for who, missing in (("main", 1), ("class", 0)):
        s.enter(who)
        found = home_of(client, "leader")
        attendance = found["attendance"]
        assert (attendance["value"], attendance["previous"], attendance["on"]) == (100, 0, str(day)), who
        assert attendance["missing"] == missing, who
        assert (found["feesMonth"]["value"], found["feesMonth"]["previous"]) == (20, 10), who
        assert found["feesOverdue"]["value"] == 70, who
        assert [point["value"] for point in found["attendanceDays"]["points"]] == [0, 100], who
        assert [point["value"] for point in found["feesMonths"]["points"]] == [0, 0, 0, 0, 10, 20], who
        totals = {kpi["code"]: kpi["value"] for kpi in client.get("/api/v1/dashboards/kpis").json()}
        assert (totals["attendance"], totals["collected"], totals["outstanding"]) == (50, 30, 70), who
        assert totals["learners"] >= 1, who

    s.enter("north")
    found = home_of(client, "leader")
    assert "attendance" not in found and "feesMonths" not in found
    assert (found["feesMonth"]["value"], found["feesOverdue"]["value"], found["applications"]["value"]) == (0, 0, 0)
    totals = {kpi["code"]: kpi["value"] for kpi in client.get("/api/v1/dashboards/kpis").json()}
    assert set(totals.values()) == {0}

    s.enter("bare")
    assert client.get(URL).json()["homes"] == [] and client.get("/api/v1/dashboards/kpis").json() == []
