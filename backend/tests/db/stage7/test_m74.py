"""M74 reports, schedules, dashboards and AI drafts: who sees and changes what (NEX-687)."""

import json
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from nexus.modules.m74.service import next_run_at
from tests.db.stage7 import TENANT, audited, owner, person, read, send, staff_of
from tests.db.stage7 import stage7_db as stage7_db
from tests.fake_keycloak import FakeKeycloak

TOM = "tom.walsh@riverside.example.edu"
REPORT: dict[str, Any] = {
    "name": "Attendance by day",
    "datasetCode": "attendance_daily",
    "columns": ["date", "classGroup"],
    "filters": [{"field": "date", "op": "gte", "value": "2026-12-01"}],
    "groupBy": ["date"],
    "aggregates": [{"field": "attendedCount", "fn": "sum"}],
    "sort": [{"field": "date", "direction": "asc"}],
}
SCHEDULE: dict[str, Any] = {
    "frequency": "weekly",
    "weekday": 1,
    "dayOfMonth": None,
    "timeOfDay": "07:30",
    "timeZone": "Europe/London",
    "format": "csv",
}


@contextmanager
def without(engine: Engine, *permissions: str) -> Iterator[None]:
    """The owner and administrator of Riverside without some rights."""
    where = "tenant_id = :t AND permission_code = ANY(:p) AND role_id IN ('role-rv-owner', 'role-rv-admin')"
    with engine.begin() as conn:
        params = {"t": TENANT, "p": list(permissions)}
        rows = [dict(r) for r in conn.execute(text(f"SELECT * FROM role_permissions WHERE {where}"), params).mappings()]  # noqa: S608
        conn.execute(text(f"DELETE FROM role_permissions WHERE {where}"), params)  # noqa: S608
    try:
        yield
    finally:
        with engine.begin() as conn:
            for row in rows:
                names = ", ".join(row)
                marks = ", ".join(f":{name}" for name in row)
                conn.execute(text(f"INSERT INTO role_permissions ({names}) VALUES ({marks})"), row)  # noqa: S608


def test_reports_follow_the_viewers_rights(client: TestClient, kc: FakeKeycloak, stage7_db: Engine) -> None:
    owner(client, kc)
    row = send(client, "POST", "report-definitions", REPORT, 201)
    assert row["visibility"] == "private" and row["filters"] == REPORT["filters"]
    for change in (
        {"columns": ["date", "secret"]},
        {"datasetCode": "nothing"},
        {"aggregates": [{"field": "classGroup", "fn": "sum"}]},
        {"groupBy": ["learnerCount"]},
        {"filters": [{"field": "date", "op": "between", "value": ["2026-12-01"]}]},
        {"filters": [{"field": "date", "op": "is_null", "value": 1}]},
    ):
        send(client, "POST", "report-definitions", {**REPORT, **change}, 422)
    fees = {**REPORT, "datasetCode": "fee_collections", "columns": ["feesOutstandingMinor"], "groupBy": []}
    fees |= {"filters": [], "aggregates": [], "sort": []}
    open_now = send(client, "POST", "report-definitions", fees, 201)
    with without(stage7_db, "m18.fees.manage"):
        # The restricted field closes, and with it the person's own report.
        assert "Outstanding" not in json.dumps(read(client, "report-datasets"))
        assert [item["id"] for item in read(client, "report-definitions")] == [row["id"]]
        send(client, "PATCH", f"report-definitions/{open_now['id']}", fees, 404)
        send(client, "POST", "report-definitions", fees, 422)
    with without(stage7_db, "m17.attendance.read"):
        assert read(client, "report-definitions?datasetCode=attendance_daily", 404) == "not_found"
        send(client, "DELETE", f"report-definitions/{row['id']}", None, 404)
    send(client, "PATCH", f"report-definitions/{row['id']}", {**fees, "columns": ["date"]}, 422)
    send(client, "PATCH", f"report-definitions/{row['id']}", {**REPORT, "name": "New name"}, 200)
    send(client, "DELETE", f"report-definitions/{row['id']}", None, 200)
    with stage7_db.connect() as conn:
        assert audited(conn, row["id"]) == ["removed"]


def test_sharing_opens_a_report_for_a_role(client: TestClient, kc: FakeKeycloak, stage7_db: Engine) -> None:
    owner(client, kc)
    row = send(client, "POST", "report-definitions", REPORT, 201)
    people = client.get("/api/v1/report-audience").json()
    teacher = next(role["id"] for role in people["roles"] if role["name"] == "Teacher")
    assert not any(role["name"] == "Guardian" for role in people["roles"])
    with stage7_db.connect() as conn:
        helen, tom = staff_of(conn), staff_of(conn, TOM)
    assert {helen, tom} <= {member["id"] for member in people["staff"]}
    schedule = {**SCHEDULE, "reportId": row["id"], "recipientStaffProfileIds": [helen, tom]}
    send(client, "POST", "report-schedules", schedule, 422)  # private: its owner only
    path = f"report-definitions/{row['id']}/sharing"
    send(client, "POST", path, {"sharedRoleIds": ["role-rv-guardian"]}, 422)
    assert send(client, "POST", path, {"sharedRoleIds": [teacher]}, 200)["visibility"] == "shared"
    made = send(client, "POST", "report-schedules", schedule, 201)
    send(client, "POST", path, {"sharedRoleIds": []}, 409)
    send(client, "DELETE", f"report-definitions/{row['id']}", None, 409)
    send(client, "PATCH", f"report-schedules/{made['id']}", {**schedule, "weekday": None}, 422)
    changed = send(client, "PATCH", f"report-schedules/{made['id']}", {**schedule, "weekday": 5}, 200)
    assert changed["nextRunAt"] != made["nextRunAt"]
    paused = send(client, "POST", f"report-schedules/{made['id']}/status", {"active": False}, 200)
    assert paused["nextRunAt"] is None
    send(client, "POST", f"report-schedules/{made['id']}/status", {"active": False}, 409)
    person(client, kc, TOM)
    assert [item["id"] for item in read(client, "report-definitions")] == [row["id"]]
    for path in ("report-schedules", "report-drafts", "report-audience"):
        assert client.get(f"/api/v1/{path}").status_code == 403
    owner(client, kc)
    send(client, "DELETE", f"report-schedules/{made['id']}", None, 200)
    send(client, "POST", f"report-definitions/{row['id']}/sharing", {"sharedRoleIds": []}, 200)
    person(client, kc, TOM)
    assert read(client, "report-definitions") == []


def test_dashboards(client: TestClient, kc: FakeKeycloak, stage7_db: Engine) -> None:
    owner(client, kc)
    first = send(client, "POST", "report-definitions", REPORT, 201)["id"]
    staff = {"name": "Staff", "datasetCode": "staff_attendance", "columns": ["date"], "filters": [], "groupBy": []}
    second = send(client, "POST", "report-definitions", {**staff, "aggregates": [], "sort": []}, 201)["id"]
    tiles = [
        {"reportId": first, "chart": "bar", "wide": False},
        {"reportId": second, "chart": "table", "wide": False},
        {"reportId": first, "chart": "kpi", "wide": True},
    ]
    send(client, "POST", "report-dashboards", {"name": "Board", "tiles": [{**tiles[0], "reportId": "x"}]}, 422)
    board = send(client, "POST", "report-dashboards", {"name": "Board", "tiles": tiles}, 201)
    assert [(tile["x"], tile["y"], tile["w"]) for tile in board["tiles"]] == [(0, 0, 6), (6, 0, 6), (0, 4, 12)]
    send(client, "DELETE", f"report-definitions/{first}", None, 409)
    path = f"report-dashboards/{board['id']}"
    for origin in (
        "http://a.test",
        "https://a.test/",
        "https://*.a.test",
        "https://a.test:443",
        "https://A.test",
        "https://u@a.test",
    ):
        send(client, "POST", f"{path}/embed", {"allowedOrigins": [origin]}, 422)
    embedded = send(client, "POST", f"{path}/embed", {"allowedOrigins": ["https://a.test:8443"]}, 200)
    assert embedded["embed"] == {"enabled": True, "allowedOrigins": ["https://a.test:8443"]}
    with without(stage7_db, "m49.attendance.read"):
        assert len(read(client, "report-dashboards")[0]["tiles"]) == 2
        saved = send(client, "PATCH", path, {"name": "Board 2", "tiles": tiles[:1]}, 200)
        assert [tile["reportId"] for tile in saved["tiles"]] == [first]
    assert [tile["reportId"] for tile in read(client, "report-dashboards")[0]["tiles"]] == [first, second]
    teacher = {"sharedRoleIds": ["role-rv-teacher"]}
    send(client, "POST", f"{path}/sharing", teacher, 200)
    person(client, kc, TOM)
    assert read(client, "report-dashboards")[0]["tiles"] == []  # sharing a dashboard shares none of its reports
    owner(client, kc)
    send(client, "DELETE", path, None, 200)
    send(client, "DELETE", path, None, 404)


def test_ai_drafts_and_runs(client: TestClient, kc: FakeKeycloak, stage7_db: Engine) -> None:
    owner(client, kc)
    report = send(client, "POST", "report-definitions", REPORT, 201)["id"]
    with stage7_db.begin() as conn:
        helen, tom = staff_of(conn), staff_of(conn, TOM)
        for name in ("one", "two"):
            conn.execute(
                text("""
                    INSERT INTO report_drafts (id, tenant_id, asked_by_staff_profile_id, question, dataset_code,
                        columns, filters, group_by, aggregates, sort, reasons, decision, created_at)
                    VALUES (:i, :t, :s, 'How many?', 'attendance_daily', '{date}', '[]', '{}', '[]', '[]',
                        '{Days}', 'pending', now())
                """),
                {"i": name, "t": TENANT, "s": helen},
            )
        for name, staff, kind in (("mine", helen, "screen"), ("file", helen, "csv"), ("other", tom, "screen")):
            conn.execute(
                text("""
                    INSERT INTO report_runs (id, tenant_id, report_id, requested_by_staff_profile_id, status, format,
                        created_at) VALUES (:i, :t, :r, :s, 'queued', :f, now())
                """),
                {"i": name, "t": TENANT, "r": report, "s": staff, "f": kind},
            )
    assert {row["id"] for row in read(client, f"report-runs?reportId={report}&status=queued")} == {"mine", "file"}
    with without(stage7_db, "m74.reports.export"):
        assert [row["id"] for row in read(client, "report-runs")] == ["mine"]
    assert read(client, "report-runs?reportId=other", 404) == "not_found"
    send(client, "POST", "report-drafts/one/decision", {"decision": "accepted"}, 422)
    send(client, "POST", "report-drafts/one/decision", {"decision": "accepted", "name": "Days"}, 200)
    send(client, "POST", "report-drafts/two/decision", {"decision": "rejected"}, 200)
    send(client, "POST", "report-drafts/two/decision", {"decision": "rejected"}, 409)
    saved = [row for row in read(client, "report-definitions") if row["name"] == "Days"]
    assert saved[0]["visibility"] == "private" and saved[0]["columns"] == ["date"]
    assert read(client, "report-drafts?decision=pending") == []


@pytest.mark.parametrize(
    ("frequency", "weekday", "day", "time", "zone", "expected"),
    [
        ("daily", None, None, "07:30", "Asia/Kolkata", "2026-10-25T02:00:00+00:00"),
        ("daily", None, None, "05:29", "Asia/Kolkata", "2026-10-24T23:59:00+00:00"),
        ("weekly", 0, None, "09:00", "Europe/London", "2026-10-25T09:00:00+00:00"),  # the clocks went back that night
        ("weekly", 6, None, "09:00", "Europe/London", "2026-10-31T09:00:00+00:00"),
        ("monthly", None, 24, "09:00", "America/New_York", "2026-11-24T14:00:00+00:00"),
    ],
)
def test_next_run(frequency: str, weekday: int | None, day: int | None, time: str, zone: str, expected: str) -> None:
    now = datetime(2026, 10, 24, 20, 0, tzinfo=UTC)
    assert next_run_at(frequency, weekday, day, time, zone, now).isoformat() == expected
