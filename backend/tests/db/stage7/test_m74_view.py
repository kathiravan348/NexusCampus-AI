"""Looking at a report: dates put together, the days before, and the rows behind a number (NEX-859)."""

from collections.abc import Mapping
from datetime import date
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine

from nexus.modules.m74.engine import period_end
from tests.db.stage7 import audited, owner, person, send
from tests.db.stage7 import stage7_db as stage7_db
from tests.db.stage7.test_m74 import TOM, without
from tests.db.stage7.test_m74_engine import EMPTY
from tests.db.stage7.test_m74_engine import school as school
from tests.fake_keycloak import FakeKeycloak

ATTENDANCE: dict[str, Any] = {"datasetCode": "attendance_daily", "columns": ["date"], "groupBy": ["date"]}
ATTENDED = [{"field": "attendedCount", "fn": "sum"}, {"field": "learnerCount", "fn": "sum"}]
FEES: dict[str, Any] = {"datasetCode": "fee_collections", "columns": ["feeHead"], "groupBy": ["feeHead"]}
COLLECTED = [{"field": "collectedMinor", "fn": "sum"}]


def _between(first: str, last: str) -> list[dict[str, Any]]:
    return [{"field": "date", "op": "between", "value": [first, last]}]


def _report(client: TestClient, **report: object) -> str:
    row = send(client, "POST", "report-definitions", {"name": "Test", **EMPTY, **report}, 201)
    return str(row["id"])


def _look(client: TestClient, report: str, what: str, body: Mapping[str, object], status: int = 201) -> Any:
    return send(client, "POST", f"report-definitions/{report}/{what}", body, status)


def test_periods(client: TestClient, kc: FakeKeycloak, school: Engine) -> None:
    owner(client, kc)
    report = _report(client, **ATTENDANCE, aggregates=ATTENDED, filters=_between("2026-12-01", "2026-12-31"))
    by_day = _look(client, report, "analysis", {"by": "day"})
    assert by_day["rows"] == [["2026-12-01", 1, 2], ["2026-12-02", 1, 1]]
    by_week = _look(client, report, "analysis", {"by": "week"})
    # Monday 30 November; the filter cuts its first day.
    assert by_week["rows"] == [["2026-11-30", 2, 3]]
    assert by_week["incomplete"] == ["2026-11-30"]
    by_month = _look(client, report, "analysis", {"by": "month"})
    assert by_month["rows"] == [["2026-12-01", 2, 3]]
    assert by_month["previous"] is None
    with school.connect() as conn:
        assert audited(conn, by_month["run"]["id"]) == ["reportId", "format", "rowCount"]


def test_days_before(client: TestClient, kc: FakeKeycloak, school: Engine) -> None:
    owner(client, kc)
    report = _report(client, **ATTENDANCE, aggregates=ATTENDED, filters=_between("2026-12-02", "2026-12-02"))
    found = _look(client, report, "analysis", {"compare": True})
    assert found["rows"] == [["2026-12-02", 1, 1]]
    # The day before stands under the date it is compared with.
    before = {"firstDay": "2026-12-01", "lastDay": "2026-12-01", "rowCount": 1, "rows": [["2026-12-02", 1, 2]]}
    assert found["previous"] == before
    fees = _report(client, **FEES, aggregates=COLLECTED, filters=_between("2026-07-02", "2026-07-03"))
    found = _look(client, fees, "analysis", {"compare": True})
    assert (found["previous"]["firstDay"], found["previous"]["lastDay"]) == ("2026-06-30", "2026-07-01")
    assert sum(row[-1] for row in found["rows"]) == 80
    assert sum(row[-1] for row in found["previous"]["rows"]) == 80
    assert found["unfinished"] is False


def test_what_cannot_be_looked_at(client: TestClient, kc: FakeKeycloak, school: Engine) -> None:
    owner(client, kc)
    open_end = _report(client, **ATTENDANCE, aggregates=ATTENDED)
    _look(client, open_end, "analysis", {"compare": True}, 422)
    _look(client, open_end, "analysis", {"by": "year"}, 422)
    first_days = _report(client, **ATTENDANCE, aggregates=ATTENDED, filters=_between("0001-01-01", "0001-01-02"))
    _look(client, first_days, "analysis", {"compare": True}, 422)
    assert _look(client, open_end, "analysis", {})["unfinished"] is True
    undated = {"datasetCode": "enrolment_summary", "columns": ["classGroup"], "groupBy": ["classGroup"]}
    seats = _report(client, **undated, aggregates=[{"field": "capacity", "fn": "sum"}])
    assert _look(client, seats, "analysis", {})["unfinished"] is False
    _look(client, open_end, "rows", {"keys": []}, 422)
    _look(client, open_end, "rows", {"keys": [{"field": "date", "value": "yesterday"}]}, 422)
    twice = [{"field": "date", "value": "2026-12-01"}] * 2
    _look(client, open_end, "rows", {"keys": twice}, 422)
    other = [{"field": "learnerDisplayName", "value": "Tom"}]
    _look(client, open_end, "rows", {"keys": other}, 422)
    fees = _report(client, **FEES, aggregates=COLLECTED)
    _look(client, fees, "analysis", {"by": "week"}, 422)
    _look(client, "rpt-none", "rows", {"keys": []}, 404)


@pytest.mark.parametrize("by", ["day", "week", "month"])
def test_rows_add_up(client: TestClient, kc: FakeKeycloak, school: Engine, by: str) -> None:
    owner(client, kc)
    for shape, totals in ((ATTENDANCE, ATTENDED[:1]), ({**FEES, "groupBy": ["date", "feeHead"]}, COLLECTED)):
        report = _report(client, **{**shape, "columns": shape["groupBy"]}, aggregates=totals)
        found = _look(client, report, "analysis", {"by": by})
        assert found["rows"]
        names = [column["field"] for column in found["columns"] if column["fn"] is None]
        for row in found["rows"]:
            keys = [{"field": field, "value": value} for field, value in zip(names, row, strict=False)]
            behind = _look(client, report, "rows", {"by": by, "keys": keys})
            fields = [column["field"] for column in behind["columns"]]
            assert "feesOutstandingMinor" not in fields
            at = fields.index(totals[0]["field"])
            assert sum(cells[at] or 0 for cells in behind["rows"]) == (row[-1] or 0)
            assert behind["run"]["rowCount"] == len(behind["rows"])


def test_rows_follow_the_rights(client: TestClient, kc: FakeKeycloak, school: Engine) -> None:
    owner(client, kc)
    report = _report(client, **FEES, aggregates=[{"field": "feesOutstandingMinor", "fn": "sum"}])
    line = {"keys": [{"field": "feeHead", "value": "Tuition"}, {"field": "currency", "value": "GBP"}]}
    assert _look(client, report, "rows", line)["rows"]
    with without(school, "m18.fees.manage"):
        _look(client, report, "rows", line, 404)
    with without(school, "m74.reports.run"):
        _look(client, report, "rows", line, 403)
        _look(client, report, "analysis", {}, 403)
    person(client, kc, TOM)
    _look(client, report, "rows", line, 404)


def test_period_end() -> None:
    assert period_end(date(2028, 2, 1), "month") == date(2028, 2, 29)
    assert period_end(date(2026, 12, 1), "month") == date(2026, 12, 31)
    assert period_end(date(2026, 11, 30), "week") == date(2026, 12, 6)
