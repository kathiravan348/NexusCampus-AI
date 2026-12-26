"""Reports on real rows: totals, filters, split of money and the rights of the viewer (NEX-688)."""

import json
from collections.abc import Iterator
from typing import Any
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Connection, Engine, text

from nexus.modules.m74 import engine as report_engine
from nexus.modules.m74.sources import QUERIES
from tests.db.stage7 import TENANT, audited, insert, owner, person, send, staff_of
from tests.db.stage7 import stage7_db as stage7_db
from tests.db.stage7.test_m74 import TOM, without
from tests.fake_keycloak import FakeKeycloak

EMPTY: dict[str, Any] = {"filters": [], "groupBy": [], "aggregates": [], "sort": []}
ROWS = {"tenant_id": TENANT}
TABLES: tuple[str, ...] = ("fee_payment_allocations", "fee_payments", "fee_invoices", "fee_heads", "attendance_marks")
TABLES += ("attendance_sessions", "enrolments", "learners", "class_groups", "programs", "staff_attendance_days")


def _learners(conn: Connection) -> None:
    conn.execute(
        text("""
            INSERT INTO learners (id, tenant_id, institution_id, campus_id, person_id, role_profile_id, learner_number,
                admission_date, status, custom_fields, retention_state)
            SELECT 'lrn-' || n, tenant_id, institution_id, campus_id, person_id, id, 'lrn-' || n, '2026-01-15',
                'enrolled', '{}', 'active'
            FROM (SELECT *, row_number() OVER (ORDER BY id) AS n FROM role_profiles
                WHERE tenant_id = :t AND kind = 'learner') r WHERE n <= 2
        """),
        {"t": TENANT},
    )


def _invoice(conn: Connection, name: str, due: str, paid: int, *nets: tuple[str, int]) -> None:
    lines = [{"feeHeadId": h, "description": h, "amount": n + 10, "discount": 15, "tax": 5} for h, n in nets]
    total = sum(net for _, net in nets)
    status = "issued" if paid == 0 else "paid" if paid == total else "part_paid"
    conn.execute(
        text("""
            INSERT INTO fee_invoices (id, tenant_id, learner_id, invoice_number, currency, issued_on, due_on, lines,
                total, paid, status) VALUES (:i, :t, 'lrn-1', :i, 'GBP', '2026-05-01', :d, CAST(:l AS jsonb), :n, :p,
                :s)
        """),
        {"i": name, "t": TENANT, "d": due, "l": json.dumps(lines), "n": total, "p": paid, "s": status},
    )


def _payment(conn: Connection, name: str, at: str, amount: int, split: dict[str, int], *invoices: str) -> None:
    conn.execute(
        text("""
            INSERT INTO fee_payments (id, tenant_id, invoice_ids, payer_person_id, currency, amount, method,
                receipt_number, received_at, status) SELECT :i, :t, :v, person_id, 'GBP', :a, 'cash', :i, :r,
                'succeeded' FROM learners WHERE id = 'lrn-1'
        """),
        {"i": name, "t": TENANT, "v": list(invoices), "a": amount, "r": at},
    )
    for invoice, part in split.items():
        insert(conn, "fee_payment_allocations", payment_id=name, invoice_id=invoice, amount=part, **ROWS)


@pytest.fixture
def school(stage7_db: Engine) -> Iterator[Engine]:
    with stage7_db.begin() as conn:
        _learners(conn)
        year = conn.scalar(
            text("SELECT id FROM academic_calendars WHERE institution_id = 'ins-rv' ORDER BY id LIMIT 1")
        )
        place = {**ROWS, "institution_id": "ins-rv"}
        insert(conn, "programs", id="prg", code="P", name="Program", kind="course", active=True, **place)
        for name in ("A", "B"):
            group = {"academic_year_id": year, "program_id": "prg", "kind": "section", "capacity": 30}
            insert(conn, "class_groups", id=f"cg-{name}", code=name, name=f"Class {name}", **group, **place)
        for name, day, room, status in (
            ("s1", "2026-12-01", "cg-A", "submitted"),
            ("s2", "2026-12-02", "cg-B", "locked"),
            ("s3", "2026-12-03", "cg-B", "open"),
        ):
            done = None if status == "open" else "2026-12-04T00:00:00Z"
            session = {"mode": "daily", "date": day, "class_group_id": room, "status": status, "submitted_at": done}
            insert(conn, "attendance_sessions", id=name, **session, **place)
        for name, learner, status in (
            ("s1", 1, "present"),
            ("s1", 2, "absent"),
            ("s2", 1, "remote"),
            ("s3", 1, "present"),
        ):
            mark = {"session_id": name, "learner_id": f"lrn-{learner}", "status": status, "method": "manual"}
            insert(conn, "attendance_marks", id=f"{name}-{learner}", **mark, **ROWS)
        for head in ("Tuition", "Bus"):
            insert(
                conn,
                "fee_heads",
                id=f"h-{head}",
                code=head,
                name=head,
                tax_rate_basis_points=0,
                refundable=True,
                active=True,
                **place,
            )
        _invoice(conn, "i1", "2026-06-01", 100, ("h-Tuition", 70), ("h-Bus", 30))
        _invoice(conn, "i2", "2026-07-01", 60, ("h-Tuition", 50), ("h-Bus", 50))
        # Late on 30 June in London is 1 July on the server clock of the payment.
        _payment(conn, "p1", "2026-06-30T23:30:00Z", 80, {"i1": 80}, "i1")
        _payment(conn, "p2", "2026-07-02T09:00:00Z", 80, {}, "i2", "i1")
        for name, day, status in (
            ("tom", "2026-12-01", "present"),
            ("helen", "2026-12-01", "absent"),
            ("helen", "2026-12-02", "weekly_off"),
        ):
            member = staff_of(conn, TOM) if name == "tom" else staff_of(conn)
            worked = {"worked_minutes": 0, "late_minutes": 0}
            insert(conn, "staff_attendance_days", staff_profile_id=member, date=day, status=status, **worked, **ROWS)
    try:
        yield stage7_db
    finally:
        with stage7_db.begin() as conn:
            for table in TABLES:
                conn.execute(text(f"DELETE FROM {table} WHERE tenant_id = :t"), {"t": TENANT})  # noqa: S608


def _run(client: TestClient, **report: object) -> Any:
    row = send(client, "POST", "report-definitions", {"name": "Test", **EMPTY, **report}, 201)
    return send(client, "POST", f"report-definitions/{row['id']}/runs", None, 201)


def test_attendance(client: TestClient, kc: FakeKeycloak, school: Engine) -> None:
    owner(client, kc)
    shape = {"datasetCode": "attendance_daily", "columns": ["date", "classGroup"], "groupBy": ["date", "classGroup"]}
    totals = [{"field": "attendedCount", "fn": "sum"}, {"field": "attendedCount", "fn": "avg"}]
    totals += [{"field": "learnerDisplayName", "fn": "count"}]
    result = _run(client, **shape, aggregates=totals, sort=[{"field": "date", "direction": "desc"}])
    # The open register of 3 December is not counted.
    assert result["rows"] == [["2026-12-02", "Class B", 1, 1, 1], ["2026-12-01", "Class A", 1, 0.5, 2]]
    assert [(c["field"], c["type"], c["fn"]) for c in result["columns"]][2:] == [
        ("attendedCount", "integer", "sum"),
        ("attendedCount", "integer", "avg"),
        ("learnerDisplayName", "integer", "count"),
    ]
    assert result["run"]["rowCount"] == 2 and result["run"]["format"] == "screen"
    with school.connect() as conn:
        assert audited(conn, result["run"]["id"]) == ["reportId", "format", "rowCount"]
        kept = conn.execute(text("SELECT * FROM idempotency_keys WHERE tenant_id = :t"), {"t": TENANT}).all()
    assert "Class B" not in str(kept)
    # Nothing found and no groups: no row, rather than a row of nothing.
    empty = _run(
        client,
        **{**shape, "groupBy": []},
        aggregates=totals,
        filters=[{"field": "date", "op": "lte", "value": "2020-01-01"}],
    )
    assert empty["rows"] == [] and empty["run"]["rowCount"] == 0


@pytest.mark.parametrize(
    ("field", "op", "value", "days"),
    [
        ("date", "eq", "2026-12-01", [1, 1]),
        ("date", "neq", "2026-12-01", [2]),
        ("date", "neq", "nonsense", [1, 1, 2]),
        ("date", "eq", "nonsense", []),
        ("date", "gte", "2026-12-02", [2]),
        ("date", "gte", "2026-12", [1, 1, 2]),  # not a day, so compared as text
        ("date", "between", ["2026-12-01", "2026-12-01"], [1, 1]),
        ("date", "in", ["2026-12-02", 5, None], [2]),
        ("date", "is_null", None, []),
        ("attendedCount", "eq", 0, [1]),
        ("attendedCount", "eq", "0", []),
        ("attendedCount", "lte", 0.5, [1]),
        ("attendedCount", "gte", 10**30, []),
        ("attendedCount", "eq", True, []),
        ("classGroup", "lte", "Class A", [1, 1]),
        ("classGroup", "eq", "Class A' OR '1'='1", []),
        ("classGroup", "neq", "a\x00b", [1, 1, 2]),
        ("classGroup", "gte", "a\x00b", []),
    ],
)
def test_filters(
    client: TestClient, kc: FakeKeycloak, school: Engine, field: str, op: str, value: object, days: list[int]
) -> None:
    owner(client, kc)
    if isinstance(value, str) and "\x00" in value:
        row = {"name": "T", **EMPTY, "datasetCode": "attendance_daily", "columns": ["date"]}
        send(
            client, "POST", "report-definitions", {**row, "filters": [{"field": field, "op": op, "value": value}]}, 422
        )
        return
    filters = [{"field": field, "op": op, "value": value}]
    sort = [{"field": "date", "direction": "asc"}]
    result = _run(client, datasetCode="attendance_daily", columns=["date"], filters=filters, sort=sort)
    assert [int(row[0][-2:]) for row in result["rows"]] == days


def test_money_is_exact_and_never_mixed(client: TestClient, kc: FakeKeycloak, school: Engine) -> None:
    owner(client, kc)
    shape = {"datasetCode": "fee_collections", "columns": ["date", "feeHead"], "groupBy": ["date", "feeHead"]}
    result = _run(client, **shape, aggregates=[{"field": "collectedMinor", "fn": "sum"}])
    assert [column["field"] for column in result["columns"]] == ["date", "feeHead", "currency", "collectedMinor"]
    # p1: 80 of i1 = 70 tuition, 10 bus. p2 has no split on record: 80 more on i1 (due first), 20 of it on its bus line
    # and the rest beyond the invoice on the last line, so that all the money is there.
    with school.connect() as conn:
        zone = conn.scalar(text("SELECT time_zone FROM institutions WHERE id = 'ins-rv'"))
    first = "2026-07-01" if zone == "Europe/London" else "2026-06-30"
    assert result["rows"] == [
        [first, "Bus", "GBP", 10],
        [first, "Tuition", "GBP", 70],
        ["2026-07-02", "Bus", "GBP", 80],
    ]
    both = [{"field": "collectedMinor", "fn": "sum"}, {"field": "feesOutstandingMinor", "fn": "sum"}]
    result = _run(client, **{**shape, "columns": ["feeHead"], "groupBy": ["feeHead"]}, aggregates=both)
    # i2 has 60 of 100 paid: tuition in full, 10 of the bus.
    assert result["rows"] == [["Bus", "GBP", 90, 40], ["Tuition", "GBP", 70, None]]
    mean = [{"field": "collectedMinor", "fn": "avg"}]
    result = _run(client, **{**shape, "columns": ["currency"], "groupBy": []}, aggregates=mean)
    assert result["rows"] == [["GBP", 53]]


def test_a_person_without_the_right_to_manage_staff_sees_their_own_days(
    client: TestClient, kc: FakeKeycloak, school: Engine
) -> None:
    owner(client, kc)
    shape = {"datasetCode": "staff_attendance", "columns": ["date"], "groupBy": ["date"]}
    totals = [{"field": "attendedCount", "fn": "sum"}, {"field": "staffCount", "fn": "sum"}]
    assert _run(client, **shape, aggregates=totals)["rows"] == [["2026-12-01", 1, 2]]
    with without(school, "m49.policy.manage"):
        assert _run(client, **shape, aggregates=totals)["rows"] == [["2026-12-01", 0, 1]]


def test_enrolment_and_rights(
    client: TestClient, kc: FakeKeycloak, school: Engine, monkeypatch: pytest.MonkeyPatch
) -> None:
    owner(client, kc)
    columns = ["classGroup", "learnerCount", "capacity"]
    result = _run(client, datasetCode="enrolment_summary", columns=columns)
    assert result["rows"] == [["Class A", 0, 30], ["Class B", 0, 30]]
    path = f"report-definitions/{result['run']['reportId']}/runs"
    paper = path.removesuffix("runs") + "print"
    headers = {"Idempotency-Key": str(uuid4())}
    copy = client.post("/api/v1/" + paper, headers=headers)
    assert copy.status_code == 201 and copy.json()["rows"] == result["rows"]
    assert "no-store" in copy.headers["cache-control"]
    assert client.post("/api/v1/" + paper, headers=headers).status_code == 409
    with without(school, "m74.reports.export"):
        send(client, "POST", paper, None, 403)
    with without(school, "m74.reports.run"):
        send(client, "POST", paper, None, 403)
    with without(school, "m17.attendance.read"):
        send(client, "POST", paper, None, 404)
        send(client, "POST", path, None, 404)
    with without(school, "m74.reports.run"):
        send(client, "POST", path, None, 403)
    person(client, kc, TOM)
    assert client.get("/api/v1/report-runs").json()["items"] == []
    owner(client, kc)
    monkeypatch.setattr(report_engine, "TIMEOUT_MS", 1)
    slow = """
        SELECT pg_sleep(1)::text AS "classGroup", 1::bigint AS "learnerCount", 1::bigint AS capacity,
            '2026' AS "academicYear", pg_sleep(1)::text AS row_place WHERE CAST(:own_rows AS varchar[]) IS NULL
    """
    monkeypatch.setitem(QUERIES, "enrolment_summary", slow)
    send(client, "POST", path, None, 503)
