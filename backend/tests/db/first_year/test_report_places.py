"""Every report source counts only the places of the right that opens it (NEX-858), in a place set up from nothing."""

import json
from datetime import timedelta
from typing import Any
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import Connection, create_engine, text

from nexus.modules.m74.datasets import DATASETS
from tests.db.conftest import DbUrls
from tests.db.first_year.school import TODAY, School, provision, set_up
from tests.db.first_year.test_places import reader
from tests.db.first_year.test_year import admit, daily_life, results
from tests.db.m18.test_fees import csrf
from tests.db.stage7 import insert
from tests.fake_keycloak import FakeKeycloak

REPORTS = ["m74.reports.manage", "m74.reports.read", "m74.reports.run"]
RIGHTS = sorted({row.permission for row in DATASETS} | {"m49.policy.manage", "m18.fees.manage"})
EMPTY: dict[str, Any] = {"filters": [], "groupBy": [], "sort": []}
#: Whole numbers that add up to something as soon as one row is in reach.
TOTALS = {
    "attendance_daily": {"attendedCount": 2, "learnerCount": 2},
    "fee_collections": {"collectedMinor": 100000, "feesOutstandingMinor": 700},
    "enrolment_summary": {"learnerCount": 2, "capacity": 60},
    "staff_attendance": {"attendedCount": 1, "staffCount": 1},
    "assessment_marks": {"markedCount": 2, "missedCount": 0, "markPercent": 160},
    "exam_seats": {"seatCount": 1},
    "admissions": {"applicationCount": 1, "offeredCount": 1, "enrolledCount": 1, "withdrawnCount": 0},
    "transport_trips": {"tripCount": 2, "completedCount": 0, "cancelledCount": 1, "lateCount": 1, "delayMinutes": 12},
    "library_loans": {"loanCount": 2, "returnedCount": 1, "overdueCount": 1},
}


def fill(conn: Connection, s: School, ids: dict[str, str]) -> None:
    """What the first year has no screen for: a seat, an open invoice, a day of staff, trips and loans."""
    ten = {"tenant_id": s.tenant}
    conn.execute(
        text(
            "INSERT INTO entitlements (tenant_id, module_id, enabled, source) SELECT :t, m, true, 'plan' "
            "FROM unnest(ARRAY['M39','M49','M52','M74']) m "
            "ON CONFLICT (tenant_id, module_id) DO UPDATE SET enabled = true"
        ),
        {"t": s.tenant},
    )
    place = {**ten, "institution_id": s.id}
    insert(conn, "rooms", id="rp-room", code="R1", name="Room", kind="classroom", active=True, **place)
    exam = {"academic_year_id": ids["year"], "starts_on": TODAY, "ends_on": TODAY, "status": "scheduled"}
    insert(conn, "exams", id="rp-exam", name="Term exam", **exam, **place)
    paper = {"subject_offering_id": ids["offering"], "date": TODAY, "room_ids": ["rp-room"], "max_marks": 50}
    conn.execute(
        text(
            'INSERT INTO exam_papers (id, tenant_id, exam_id, subject_offering_id, date, start, "end", room_ids, '
            "max_marks) VALUES ('rp-paper', :tenant_id, 'rp-exam', :subject_offering_id, :date, '09:00', '10:00', "
            ":room_ids, :max_marks)"
        ),
        paper | ten,
    )
    seat = {"exam_paper_id": "rp-paper", "learner_id": ids["a"], "room_id": "rp-room", "seat_label": "A1"}
    insert(conn, "seat_assignments", id="rp-seat", **seat, **ten)
    lines = json.dumps([{"feeHeadId": "h", "description": "Fee", "amount": 700, "discount": 0, "tax": 0}])
    conn.execute(
        text(
            "INSERT INTO fee_invoices (id, tenant_id, learner_id, invoice_number, currency, issued_on, due_on, lines, "
            "total, paid, status) VALUES ('rp-inv', :t, :l, 'RP-1', 'INR', :d, :d, CAST(:lines AS jsonb), 700, 0, "
            "'issued')"
        ),
        {"t": s.tenant, "l": ids["a"], "d": TODAY, "lines": lines},
    )
    at_main = text("UPDATE role_profiles SET campus_id = :c WHERE id = :p")
    conn.execute(at_main, {"c": ids["campus"], "p": ids["head"]})
    day = {"staff_profile_id": ids["head"], "date": TODAY, "status": "present"}
    insert(conn, "staff_attendance_days", worked_minutes=0, late_minutes=0, **day, **ten)
    route = {"campus_id": ids["campus"], "code": "R1", "name": "Route", "direction": "to_campus", "active": True}
    insert(conn, "transport_routes", id="rp-route", **route, **ten)
    insert(conn, "vehicles", id="rp-bus", plate="RP1", seats=9, kind="bus", active=True, **ten)
    for name, status, delay in (("rp-t1", "scheduled", 12), ("rp-t2", "cancelled", None)):
        trip = {"route_id": "rp-route", "vehicle_id": "rp-bus", "date": TODAY, "status": status}
        insert(conn, "transport_trips", id=name, delay_minutes=delay, **trip, **ten)
    book = {
        "kind": "book",
        "title": "Atlas",
        "authors": ["A"],
        "subjects": [],
        "source": "manual",
        "language": "en",
        "summary": "",
        "created_at": TODAY,
        "updated_at": TODAY,
    }
    insert(conn, "catalogue_records", id="rp-book", **book, **place)
    for n, back in enumerate((None, TODAY - timedelta(days=5))):
        copy = {"record_id": "rp-book", "barcode": f"RP-{n}000", "campus_id": ids["campus"], "status": "available"}
        insert(conn, "library_copies", id=f"rp-copy{n}", **copy, **ten)
        loan = {"copy_id": f"rp-copy{n}", "borrower_profile_id": ids["head"], "borrower_kind": "staff", "renewals": 0}
        loan |= {"issued_at": TODAY - timedelta(days=9), "due_on": TODAY - timedelta(days=2)}
        loan |= {"issued_by_staff_profile_id": ids["head"], "status": "returned" if back else "active"}
        insert(conn, "loans", id=f"rp-loan{n}", returned_at=back, client_id=uuid4(), **loan, **ten)


def ask(s: School, path: str, body: object) -> Any:
    headers = {**csrf(s.client), "Idempotency-Key": str(uuid4())}
    sent = s.client.post(f"/api/v1/report-definitions{path}", json=body, headers=headers)
    assert sent.status_code == 201, sent.text
    return sent.json()


def totals(s: School, code: str) -> dict[str, int]:
    """The totals of a source; the rows behind each line must add up to them (NEX-859)."""
    fields = [{"field": key, "fn": "sum"} for key in TOTALS[code]]
    report = {"name": code, "datasetCode": code, **EMPTY, "columns": list(TOTALS[code]), "aggregates": fields}
    row = ask(s, "", report)["id"]
    result = ask(s, f"/{row}/runs", None)
    found: dict[str, int] = {}
    behind: dict[str, int] = {}
    for cells in result["rows"]:
        line = [column["field"] for column in result["columns"] if not column["fn"]]
        keys = [{"field": field, "value": value} for field, value in zip(line, cells, strict=False)]
        opened = ask(s, f"/{row}/rows", {"keys": keys})
        for into, rows, columns in (
            (found, [cells], [column["fn"] and column["field"] for column in result["columns"]]),
            (behind, opened["rows"], [column["field"] for column in opened["columns"]]),
        ):
            for one in rows:
                for field, value in zip(columns, one, strict=True):
                    if field in TOTALS[code]:
                        into[field] = into.get(field, 0) + (value or 0)
    assert {k: v for k, v in behind.items() if v} == {k: v for k, v in found.items() if v}, code
    return found


def test_reports_follow_the_places(client: TestClient, kc: FakeKeycloak, test_db: DbUrls) -> None:
    assert set(TOTALS) == {row.code for row in DATASETS}  # a new source needs a line here
    provision(client, test_db, "k12")
    s = School(client, kc, "k12")
    s.enter("head")
    ids = set_up(s)
    admit(s, ids)
    daily_life(s, ids)
    results(s, ids)
    address = {"line1": "2 North Road", "city": "Chennai", "countryCode": "IN"}
    campus = {"institutionId": s.id, "code": "NORTH", "name": "North", "timeZone": None, "address": address}
    north = s.post("campuses", campus)["id"]
    engine = create_engine(test_db.owner_url)
    with engine.begin() as conn:
        fill(conn, s, ids)
    engine.dispose()
    kinds = ["institution", "campus", "class"]
    role = s.post("roles", {"name": "Reports", "permissions": RIGHTS + REPORTS, "allowedScopeKinds": kinds})["id"]
    for who, kind, target in (
        ("all", "institution", s.id),
        ("main", "campus", ids["campus"]),
        ("north", "campus", north),
        ("other", "class", ids["target"]),
    ):
        reader(s, who, kind, target, role)
    for who in ("all", "main"):
        s.enter(who)
        assert {code: totals(s, code) for code in TOTALS} == TOTALS, who
    s.enter("north")
    for code in TOTALS:
        assert not any(totals(s, code).values()), code
    s.enter("other")  # a class of next year with nobody in it yet
    for code in TOTALS:
        expected = {"capacity": 30} if code == "enrolment_summary" else {}
        assert {key: value for key, value in totals(s, code).items() if value} == expected, code
