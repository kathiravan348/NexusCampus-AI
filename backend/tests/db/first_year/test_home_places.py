"""Needs-attention list and first figures (NEX-852 to 856) at the places of a right, in schools set up from nothing."""

import json
from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text

from nexus.modules.m28.home_leader import months_back
from tests.db.conftest import DbUrls
from tests.db.first_year.school import School, provision, set_up
from tests.db.first_year.test_places import reader
from tests.db.first_year.test_year import admit
from tests.db.m28.test_attention import URL as ATTENTION
from tests.db.m28.test_attention import listed
from tests.db.m28.test_figures import URL, home_of
from tests.fake_keycloak import FakeKeycloak

READS = ["m12.admissions.read", "m13.learner.read", "m17.attendance.read", "m18.fees.read", "m28.dashboards.read"]


def test_attention_places(client: TestClient, kc: FakeKeycloak, test_db: DbUrls) -> None:
    provision(client, test_db, "k12")
    s = School(client, kc, "k12")
    s.enter("head")
    ids = set_up(s)
    admit(s, ids)
    address = {"line1": "2 North Road", "city": "Chennai", "countryCode": "IN"}
    campus = {"institutionId": s.id, "code": "NORTH", "name": "North", "timeZone": None, "address": address}
    north = s.post("campuses", campus)["id"]
    rights = ["m17.attendance.mark", "m17.attendance.read", "m17.leave.decide", "m18.fees.read", "m28.dashboards.read"]
    role = s.post("roles", {"name": "Lead", "permissions": rights, "allowedScopeKinds": ["campus", "class"]})["id"]
    for who, kind, target in (
        ("main", "campus", ids["campus"]),
        ("north", "campus", north),
        ("class", "class", ids["class"]),
        ("other", "class", ids["target"]),
    ):
        reader(s, who, kind, target, role)
    day = datetime.now(UTC).date() - timedelta(days=3)
    engine = create_engine(test_db.owner_url)
    invoice = (
        "INSERT INTO fee_invoices (id, tenant_id, learner_id, invoice_number, currency, issued_on, due_on, lines, "
        "total, paid, status) SELECT 'att-inv', tenant_id, id, 'ATT-1', 'INR', :d, :d, CAST(:lines AS jsonb), 100, 0, "
        "'issued' FROM learners WHERE id = :l"
    )
    session = (
        "INSERT INTO attendance_sessions (id, tenant_id, institution_id, mode, date, class_group_id, status) "
        "SELECT 'att-ses', tenant_id, institution_id, 'daily', :d, id, 'open' FROM class_groups WHERE id = :c"
    )
    lines = json.dumps([{"feeHeadId": "h", "description": "Fee", "amount": 100, "discount": 0, "tax": 0}])
    with engine.begin() as conn:
        conn.execute(text(invoice), {"d": day, "l": ids["a"], "lines": lines})
        conn.execute(text(session), {"d": day, "c": ids["class"]})
    engine.dispose()
    for who in ("main", "class"):
        s.enter(who)
        found = listed(client)
        assert found["overdueFees"]["count"] == 1 and found["registers"]["count"] == 1, who
        assert found["overdueFees"]["oldestOn"] == str(day), who
    for who in ("north", "other"):
        s.enter(who)
        body = client.get(ATTENTION).json()
        assert body["entries"] == [] and "overdueFees" in body["checked"], who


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


def test_leader_places(client: TestClient, kc: FakeKeycloak, test_db: DbUrls) -> None:
    provision(client, test_db, "he")
    s = School(client, kc, "he")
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


def test_money_of_today_and_the_next_days(client: TestClient, kc: FakeKeycloak, test_db: DbUrls) -> None:
    provision(client, test_db, "voc")
    s = School(client, kc, "voc")
    s.enter("head")
    ids = set_up(s)
    admit(s, ids)
    address = {"line1": "2 North Road", "city": "Chennai", "countryCode": "IN"}
    campus = {"institutionId": s.id, "code": "NORTH", "name": "North", "timeZone": None, "address": address}
    north = s.post("campuses", campus)["id"]
    rights = ["m18.fees.read", "m18.fees.manage"]
    role = s.post("roles", {"name": "Accounts", "permissions": rights, "allowedScopeKinds": ["campus"]})["id"]
    clerk = s.post("roles", {"name": "Clerk", "permissions": rights[:1], "allowedScopeKinds": ["campus"]})["id"]
    reader(s, "main", "campus", ids["campus"], role)
    reader(s, "north", "campus", north, role)
    reader(s, "clerk", "campus", ids["campus"], clerk)

    engine = create_engine(test_db.owner_url)
    with engine.begin() as conn:
        zone = ZoneInfo(str(conn.scalar(text("SELECT time_zone FROM institutions WHERE id = :i"), {"i": s.id})))
        now = datetime.now(UTC).astimezone(zone)
        lines = json.dumps([{"feeHeadId": "h", "description": "Fee", "amount": 9, "discount": 0, "tax": 0}])
        for n, days in enumerate((-1, 0, 7, 8)):
            conn.execute(
                text(
                    "INSERT INTO fee_invoices (id, tenant_id, learner_id, invoice_number, currency, issued_on, due_on, "
                    "lines, total, paid, status) SELECT :id, tenant_id, id, :id, 'INR', :i, :d, "
                    "CAST(:lines AS jsonb), :t, 0, 'issued' FROM learners WHERE id = :l"
                ),
                {
                    "id": f"off-{n}",
                    "i": now.date() - timedelta(days=30),
                    "d": now.date() + timedelta(days=days),
                    "t": 10**n,
                    "l": ids["a"],
                    "lines": lines,
                },
            )
        start = now.replace(hour=0, minute=0, second=0, microsecond=0)
        for n, at in enumerate((start, start - timedelta(seconds=1))):
            conn.execute(
                text(
                    "INSERT INTO fee_payments (id, tenant_id, invoice_ids, payer_person_id, currency, amount, method, "
                    "receipt_number, received_at, status) SELECT :id, tenant_id, ARRAY['off-0'], person_id, 'INR', "
                    "7, 'cash', :id, :at, 'succeeded' FROM learners WHERE id = :l"
                ),
                {"id": f"off-p{n}", "at": at, "l": ids["a"]},
            )
    engine.dispose()

    s.enter("main")
    found = home_of(client, "accounts")
    assert list(found) == ["feesToday", "feesMonth", "feesOverdue", "feesWeek", "feesMonths"]
    assert (found["feesToday"]["value"], found["feesOverdue"]["value"], found["feesWeek"]["value"]) == (7, 1, 110)
    assert home_of(client, "leader") == {}
    s.enter("north")
    assert {row["value"] for row in home_of(client, "accounts").values()} == {0}
    s.enter("clerk")
    assert home_of(client, "accounts") == {}
