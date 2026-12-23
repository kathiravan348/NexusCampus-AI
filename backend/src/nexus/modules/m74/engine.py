"""Runs a report for one person at one moment (D263): the same answer as the mock's `report-engine.ts`.

Field names are looked up in the dataset and never put into SQL as text; every value is a bound parameter.
"""

from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from typing import Any

from sqlalchemy import (
    ColumnElement,
    Date,
    Numeric,
    String,
    and_,
    cast,
    false,
    func,
    literal,
    or_,
    select,
    text,
)
from sqlalchemy.exc import DBAPIError

from nexus.core.errors import ApiError
from nexus.core.permissions import Authorized
from nexus.modules.m74.datasets import Dataset, FieldType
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


async def run(auth: Authorized, report: Report, dataset: Dataset, limit: int, *, for_file: bool = False) -> Result:
    """The first `limit` rows and the number of all rows. `dataset` holds only the fields open to this person.

    A total of money is always split by currency. In a file a plain list of money gets its currency too, because there
    each amount is written in full.
    """
    kinds = {field.key: field.type for field in dataset.fields}
    rows = await source(auth, dataset, used_fields(report))
    cells = {key: rows.c[key] for key in kinds}
    grouped = bool(report.group_by or report.aggregates)
    keys = list(report.group_by if grouped else report.columns)
    totals = [(item["field"], item["fn"]) for item in report.aggregates]
    listed = totals if grouped else [(key, "") for key in keys]
    money = any(kinds[key] == "minor_units" and fn != "count" for key, fn in listed)
    if money and "currency" in kinds and "currency" not in keys and (grouped or for_file):
        keys.append("currency")
    columns = [ColumnOut(field=key, type=kinds[key], fn=None) for key in keys]
    columns += [ColumnOut(field=key, type="integer" if fn == "count" else kinds[key], fn=fn) for key, fn in totals]
    shown = [cells[key] for key in keys] + [_total(cells[key], fn, kinds[key]) for key, fn in totals]
    query = select(*(cell.label(f"c{at}") for at, cell in enumerate(shown)), func.count().over().label("all_rows"))
    query = query.where(
        *(_condition(cells[f["field"]], kinds[f["field"]], f["op"], f["value"]) for f in report.filters)
    )
    if grouped:
        query = query.group_by(*(cells[key] for key in keys)).having(func.count() > 0)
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
