"""M74 results and files of a run."""

from datetime import datetime
from typing import Any

from nexus.core.schemas import Contract
from nexus.modules.m60.write_router import WriteInput
from nexus.modules.m74.datasets import FieldType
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


class ExportIn(WriteInput):
    format: FileFormat


class FileLinkOut(Contract):
    url: str
    expires_at: datetime
