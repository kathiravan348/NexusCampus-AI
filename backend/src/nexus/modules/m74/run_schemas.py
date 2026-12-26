"""M74 results and files of a run."""

from datetime import date, datetime
from typing import Annotated, Any

from pydantic import Field

from nexus.core.schemas import Contract
from nexus.modules.m60.write_router import WriteInput
from nexus.modules.m74.datasets import FieldType, Period
from nexus.modules.m74.schemas import FileFormat, Fn, RunOut


class ColumnOut(Contract):
    field: str
    type: FieldType
    fn: Fn | None


class ResultOut(Contract):
    """Rows are only in this answer; the server never keeps them (D263)."""

    run: RunOut
    columns: list[ColumnOut]
    rows: list[list[Any]]


class PreviousOut(Contract):
    """The same length of days just before. Its dates are moved forward, so a line matches the line of now."""

    first_day: date
    last_day: date
    row_count: int
    rows: list[list[Any]]


class AnalysisOut(ResultOut):
    by: Period
    #: First days of the periods that are not over or that the filters of the report cut.
    incomplete: list[date]
    #: The report runs up to today or later, so its last days can still change.
    unfinished: bool
    previous: PreviousOut | None


class AnalysisIn(WriteInput):
    by: Period = "day"
    compare: bool = False


class LineKeyIn(WriteInput):
    field: Annotated[str, Field(max_length=64)]
    value: Annotated[str, Field(max_length=500)] | int | float | bool | None


class RowsIn(WriteInput):
    by: Period = "day"
    keys: Annotated[list[LineKeyIn], Field(max_length=20)]


class ExportIn(WriteInput):
    format: FileFormat


class FileLinkOut(Contract):
    url: str
    expires_at: datetime
