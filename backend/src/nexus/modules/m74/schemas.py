"""M74 response and input contracts (`frontend/packages/contracts/src/bi.ts`)."""

import re
from collections.abc import Hashable, Sequence
from datetime import datetime
from typing import Annotated, Any, Literal, Self
from urllib.parse import urlsplit

from pydantic import AfterValidator, BeforeValidator, Field, JsonValue, model_validator

from nexus.core.schemas import Contract
from nexus.core.validation import is_time_zone
from nexus.modules.m60.write_router import RecordId, WriteInput, _trimmed
from nexus.modules.m60.writes import invalid_field
from nexus.modules.m74.datasets import FieldType, Sensitivity

Name = Annotated[str, BeforeValidator(_trimmed(200))]
Key = Annotated[str, Field(pattern=r"^[a-z][a-zA-Z0-9]{0,63}$")]
Code = Annotated[str, Field(pattern=r"^[a-z][a-z0-9_]{2,63}$")]
Visibility = Literal["private", "shared"]
FileFormat = Literal["csv", "xlsx", "pdf"]
Format = Literal["screen", "csv", "xlsx", "pdf"]
RunStatus = Literal["queued", "running", "succeeded", "failed"]
Decision = Literal["pending", "accepted", "edited", "rejected"]
Fn = Literal["count", "sum", "avg", "min", "max"]
Chart = Literal["table", "bar", "line", "kpi", "pie"]
Frequency = Literal["daily", "weekly", "monthly"]


def _unique[Items: Sequence[Hashable]](values: Items) -> Items:
    if len(set(values)) != len(values):
        raise ValueError("Values must be unique")
    return values


class DatasetFieldOut(Contract):
    key: str
    label_key: str
    type: FieldType
    sensitivity: Sensitivity


class DatasetOut(Contract):
    code: str
    module_id: str
    name: str
    fields: list[DatasetFieldOut]
    permission: str


class ReportFilter(WriteInput):
    field: Key
    op: Literal["eq", "neq", "in", "gte", "lte", "between", "is_null"]
    value: JsonValue

    @model_validator(mode="after")
    def shape(self) -> Self:
        size = len(self.value) if isinstance(self.value, list) else None
        if (self.op == "is_null") != (self.value is None):
            raise ValueError("Null is required iff is_null")
        if self.op == "in":
            valid = size is not None and 1 <= size <= 50
        elif self.op == "between":
            valid = size == 2
        else:
            valid = size is None
        if not valid:
            raise ValueError("The value does not fit the comparison")
        return self


class Aggregate(WriteInput):
    field: Key
    fn: Fn


class Sort(WriteInput):
    field: Key
    direction: Literal["asc", "desc"]


class ReportShape(WriteInput):
    columns: Annotated[list[Key], Field(min_length=1, max_length=30), AfterValidator(_unique)]
    filters: Annotated[list[ReportFilter], Field(max_length=10)]
    group_by: Annotated[list[Key], Field(max_length=3)]
    aggregates: Annotated[list[Aggregate], Field(max_length=10)]
    sort: Annotated[list[Sort], Field(max_length=3)]


class ReportIn(ReportShape):
    name: Name
    dataset_code: Code

    @model_validator(mode="after")
    def grouping(self) -> Self:
        if not set(self.group_by) <= set(self.columns):
            raise invalid_field("groupBy")
        return self


class ReportOut(Contract):
    id: str
    tenant_id: str
    owner_staff_profile_id: str
    name: str
    dataset_code: str
    columns: list[str]
    filters: list[ReportFilter]
    group_by: list[str]
    aggregates: list[Aggregate]
    sort: list[Sort]
    visibility: Visibility
    shared_role_ids: list[str]
    created_at: datetime
    updated_at: datetime


class RunOut(Contract):
    id: str
    tenant_id: str
    report_id: str
    requested_by_staff_profile_id: str
    status: RunStatus
    format: Format
    row_count: int | None
    file_id: str | None
    error_code: str | None
    started_at: datetime | None
    finished_at: datetime | None
    created_at: datetime


class ScheduleIn(WriteInput):
    report_id: RecordId
    frequency: Frequency
    weekday: Annotated[int, Field(ge=0, le=6)] | None
    day_of_month: Annotated[int, Field(ge=1, le=28)] | None
    time_of_day: Annotated[str, Field(pattern=r"^([01][0-9]|2[0-3]):[0-5][0-9]$")]
    time_zone: str
    recipient_staff_profile_ids: Annotated[list[RecordId], Field(min_length=1, max_length=20), AfterValidator(_unique)]
    format: FileFormat

    @model_validator(mode="after")
    def days(self) -> Self:
        paths = []
        if (self.frequency == "weekly") != (self.weekday is not None):
            paths.append("weekday")
        if (self.frequency == "monthly") != (self.day_of_month is not None):
            paths.append("dayOfMonth")
        if not is_time_zone(self.time_zone):
            paths.append("timeZone")
        if paths:
            raise invalid_field(*paths)
        return self


class ScheduleOut(Contract):
    id: str
    tenant_id: str
    report_id: str
    frequency: Frequency
    weekday: int | None
    day_of_month: int | None
    time_of_day: str
    time_zone: str
    recipient_staff_profile_ids: list[str]
    format: FileFormat
    active: bool
    next_run_at: datetime | None
    created_by_staff_profile_id: str
    created_at: datetime


class ScheduleStatusIn(WriteInput):
    active: bool


class Tile(Contract):
    id: str
    report_id: str
    chart: Chart
    x: int
    y: int
    w: int
    h: int


class Embed(Contract):
    enabled: bool
    allowed_origins: list[str]


class DashboardOut(Contract):
    id: str
    tenant_id: str
    owner_staff_profile_id: str
    name: str
    tiles: list[Tile]
    visibility: Visibility
    shared_role_ids: list[str]
    embed: Embed
    created_at: datetime
    updated_at: datetime


class TileIn(WriteInput):
    report_id: RecordId
    chart: Chart
    wide: bool


class DashboardIn(WriteInput):
    name: Name
    tiles: Annotated[list[TileIn], Field(max_length=24)]


_HOST = re.compile(r"[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*")


def _origin(value: str) -> str:
    """An HTTPS origin written out in full, as a browser sends it: no path, wildcard, user or default port (D268)."""
    try:
        parts = urlsplit(value)
        port = parts.port
    except ValueError:
        raise ValueError("Must be an HTTPS origin") from None
    host = parts.hostname or ""
    full = f"https://{host}" + ("" if port is None else f":{port}")
    if value != full or port in (0, 443) or not _HOST.fullmatch(host):
        raise ValueError("Must be an HTTPS origin")
    return value


class EmbedIn(WriteInput):
    allowed_origins: Annotated[
        list[Annotated[str, AfterValidator(_origin)]], Field(max_length=5), AfterValidator(_unique)
    ]


class SharingIn(WriteInput):
    shared_role_ids: Annotated[list[RecordId], Field(max_length=20), AfterValidator(_unique)]


class Named(Contract):
    id: str
    name: str


class AudienceOut(Contract):
    roles: list[Named]
    staff: list[Named]


class DraftShape(Contract):
    columns: list[str]
    filters: list[ReportFilter]
    group_by: list[str]
    aggregates: list[Aggregate]
    sort: list[Sort]


class DraftOut(Contract):
    id: str
    tenant_id: str
    asked_by_staff_profile_id: str
    question: str
    dataset_code: str
    draft: DraftShape
    reasons: list[str]
    decision: Decision
    decided_by_staff_profile_id: str | None
    decided_at: datetime | None
    created_at: datetime


class DraftDecisionIn(WriteInput):
    decision: Literal["accepted", "rejected"]
    name: Name | None = None

    @model_validator(mode="after")
    def named(self) -> Self:
        if (self.decision == "accepted") != ("name" in self.model_fields_set and self.name is not None):
            raise invalid_field("name")
        return self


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
