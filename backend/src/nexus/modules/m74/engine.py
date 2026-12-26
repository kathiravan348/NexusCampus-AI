"""Runs a report for one person at one moment (D263): the same answer as the mock's `report-engine.ts`.

Field names are looked up in the dataset and never put into SQL as text; every value is a bound parameter.
"""

from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal
from typing import Any

from sqlalchemy import (
    ColumnElement,
    Date,
    DateTime,
    Numeric,
    String,
    and_,
    cast,
    false,
    func,
    literal,
    literal_column,
    or_,
    select,
    text,
    type_coerce,
)
from sqlalchemy.exc import DBAPIError

from nexus.core.errors import ApiError
from nexus.core.permissions import Authorized
from nexus.modules.m74.datasets import Dataset, FieldType, Period
from nexus.modules.m74.models import Report
from nexus.modules.m74.run_schemas import ColumnOut
from nexus.modules.m74.service import used_fields
from nexus.modules.m74.sources import source

TIMEOUT_MS = 15_000
NUMBERS = ("integer", "minor_units")
Cell = str | int | float | None


class TooSlow(ApiError):
    def __init__(self) -> None:
        super().__init__(503, "internal", "The report took too long. Add a filter and try again.")


@dataclass(frozen=True)
class Result:
    columns: list[ColumnOut]
    rows: list[list[Cell]]
    #: Every row there is, also when only the first ones were asked for.
    row_count: int


def _text(value: object) -> str:
    return "true" if value is True else "false" if value is False else str(value).replace("\x00", "")


def _bound(value: Any, kind: FieldType) -> ColumnElement[Any] | None:
    """The value in the type of the field, or None when it can never equal a cell of that field."""
    if kind in NUMBERS:
        is_number = isinstance(value, (int, float)) and not isinstance(value, bool)
        return literal(Decimal(str(value)), Numeric()) if is_number else None
    if not isinstance(value, str) or "\x00" in value:
        return None
    if kind != "date":
        return literal(value, String())
    try:
        day = date.fromisoformat(value)
    except ValueError:
        return None
    return literal(day, Date()) if day.isoformat() == value else None


def _ordered(cell: ColumnElement[Any]) -> ColumnElement[Any]:
    """Texts are put in order by their characters, the same on every server."""
    return cell.collate("C") if isinstance(cell.type, String) else cell


def _condition(cell: ColumnElement[Any], kind: FieldType, op: str, value: Any) -> ColumnElement[bool]:
    if op == "is_null":
        return cell.is_(None)
    if op in ("eq", "neq", "in"):
        same = [bound for item in (value if op == "in" else [value]) if (bound := _bound(item, kind)) is not None]
        if op == "neq":
            return and_(cell.is_not(None), *(cell != bound for bound in same))
        return or_(false(), *(cell == bound for bound in same))
    limits = (
        list(zip(value, (">=", "<="), strict=True)) if op == "between" else [(value, ">=" if op == "gte" else "<=")]
    )
    parts = []
    for limit, sign in limits:
        bound = _bound(limit, kind)
        # A limit of another type is compared as text, as the review build does.
        left = _ordered(cell) if bound is not None else cast(cell, String()).collate("C")
        right = bound if bound is not None else literal(_text(limit), String())
        parts.append(left >= right if sign == ">=" else left <= right)
    return and_(*parts)


def _total(cell: ColumnElement[Any], fn: str, kind: FieldType) -> ColumnElement[Any]:
    if fn == "count":
        return func.count(cell)
    if fn == "sum":
        return func.sum(cell)
    if fn == "avg":
        mean = func.avg(cell)
        return func.floor(mean + Decimal("0.5")) if kind == "minor_units" else mean
    return func.min(_ordered(cell)) if fn == "min" else func.max(_ordered(cell))


def _cell(value: Any) -> Cell:
    if isinstance(value, Decimal):
        return int(value) if value == value.to_integral_value() else float(value)
    if isinstance(value, date):
        return value.isoformat()
    result: Cell = value
    return result


DAY = "date"


@dataclass(frozen=True)
class View:
    """How a report is looked at (NEX-859): dates put together, and rows of `shift` days earlier in their place."""

    by: Period = "day"
    shift: int = 0


def limits(report: Report) -> tuple[date | None, date | None]:
    """The first and the last day that the filters of a report leave."""
    first: list[date] = []
    last: list[date] = []
    for item in report.filters:
        if item["field"] != DAY:
            continue
        value = item["value"]
        low = value if item["op"] in ("gte", "eq") else value[0] if item["op"] == "between" else None
        high = value if item["op"] in ("lte", "eq") else value[1] if item["op"] == "between" else None
        for limit, days in ((low, first), (high, last)):
            try:
                days.append(date.fromisoformat(str(limit)))
            except (TypeError, ValueError):
                continue
    return max(first, default=None), min(last, default=None)


def period_end(start: date, by: Period) -> date:
    if by == "month":
        return (start.replace(day=1) + timedelta(days=32)).replace(day=1) - timedelta(days=1)
    return start + timedelta(days=6 if by == "week" else 0)


def group_keys(report: Report, kinds: dict[str, FieldType]) -> list[str]:
    """The fields that name one line of a grouped report. A total of money is always split by currency."""
    keys = list(report.group_by)
    money = any(kinds[item["field"]] == "minor_units" and item["fn"] != "count" for item in report.aggregates)
    if money and "currency" in kinds and "currency" not in keys:
        keys.append("currency")
    return keys


def _cells(rows: Any, kinds: dict[str, FieldType], view: View) -> tuple[dict[str, Any], dict[str, Any]]:
    """The cells that filters look at, and those that a line is named by."""
    cells = {key: rows.c[key] for key in kinds}
    if view.shift:
        # Written out, not bound: the same text must stand in SELECT and in GROUP BY. It is a whole number.
        cells[DAY] = type_coerce(rows.c[DAY] + literal_column(str(int(view.shift))), Date())
    named = dict(cells)
    if view.by != "day":
        unit: ColumnElement[str] = literal_column({"week": "'week'", "month": "'month'"}[view.by])
        named[DAY] = cast(func.date_trunc(unit, cast(cells[DAY], DateTime())), Date())
    return cells, named


def _filtered(report: Report, kinds: dict[str, FieldType], cells: dict[str, Any]) -> list[ColumnElement[bool]]:
    return [_condition(cells[f["field"]], kinds[f["field"]], f["op"], f["value"]) for f in report.filters]


async def _fetch(auth: Authorized, query: Any, columns: list[ColumnOut]) -> Result:
    db = auth.ctx.db
    before = await db.scalar(text("SELECT current_setting('statement_timeout')"))
    set_timeout = text("SELECT set_config('statement_timeout', :v, true)")
    try:
        async with db.begin_nested():
            await db.execute(set_timeout, {"v": str(TIMEOUT_MS)})
            found = (await db.execute(query)).all()
    except DBAPIError as exc:
        if getattr(exc.orig, "sqlstate", None) == "57014":
            raise TooSlow from None
        raise
    await db.execute(set_timeout, {"v": before})
    return Result(
        columns,
        [[_cell(value) for value in row[:-1]] for row in found],
        found[0].all_rows if found else 0,
    )


async def run(
    auth: Authorized, report: Report, dataset: Dataset, limit: int, *, for_file: bool = False, view: View | None = None
) -> Result:
    """The first `limit` rows and the number of all rows. `dataset` holds only the fields open to this person.

    A total of money is always split by currency. In a file a plain list of money gets its currency too, because there
    each amount is written in full.
    """
    kinds = {field.key: field.type for field in dataset.fields}
    rows = await source(auth, dataset, used_fields(report))
    cells, named = _cells(rows, kinds, view or View())
    grouped = bool(report.group_by or report.aggregates)
    keys = group_keys(report, kinds) if grouped else list(report.columns)
    totals = [(item["field"], item["fn"]) for item in report.aggregates]
    money = any(kinds[key] == "minor_units" for key in keys)
    if not grouped and for_file and money and "currency" in kinds and "currency" not in keys:
        keys.append("currency")
    columns = [ColumnOut(field=key, type=kinds[key], fn=None) for key in keys]
    columns += [ColumnOut(field=key, type="integer" if fn == "count" else kinds[key], fn=fn) for key, fn in totals]
    shown = [named[key] for key in keys] + [_total(cells[key], fn, kinds[key]) for key, fn in totals]
    query = select(*(cell.label(f"c{at}") for at, cell in enumerate(shown)), func.count().over().label("all_rows"))
    query = query.where(*_filtered(report, kinds, cells))
    if grouped:
        query = query.group_by(*(named[key] for key in keys)).having(func.count() > 0)
    names = [column.field for column in columns]
    order = [
        (_ordered(shown[names.index(item["field"])]), item["direction"])
        for item in report.sort
        if item["field"] in names
    ]
    order += [(_ordered(cell), "asc") for cell in shown[: len(keys)]]
    query = query.order_by(
        *(cell.desc().nulls_last() if direction == "desc" else cell.asc().nulls_last() for cell, direction in order)
    ).limit(limit)
    return await _fetch(auth, query, columns)


async def rows_behind(
    auth: Authorized, report: Report, dataset: Dataset, line: dict[str, Any], by: Period, limit: int
) -> Result | None:
    """The rows that one line of a grouped report was made of; None when `line` does not name a line of it.

    They come from the same source with the same filters, so a person sees only what a plain list would give them.
    """
    kinds = {field.key: field.type for field in dataset.fields}
    if not report.aggregates or set(line) != set(group_keys(report, kinds)):
        return None
    used = used_fields(report)
    # Rows of open invoices exist only in a report that uses the open amount.
    keys = [key for key in kinds if key != "feesOutstandingMinor" or key in used]
    rows = await source(auth, dataset, used)
    cells, named = _cells(rows, kinds, View(by))
    here: list[ColumnElement[bool]] = []
    for key, value in line.items():
        bound = None if value is None else _bound(value, kinds[key])
        if value is not None and bound is None:
            return None
        here.append(named[key].is_(None) if bound is None else named[key] == bound)
    query = select(
        *(cells[key].label(f"c{at}") for at, key in enumerate(keys)), func.count().over().label("all_rows")
    ).where(*_filtered(report, kinds, cells), *here)
    query = query.order_by(*(_ordered(cells[key]).asc().nulls_last() for key in keys)).limit(limit)
    return await _fetch(auth, query, [ColumnOut(field=key, type=kinds[key], fn=None) for key in keys])
