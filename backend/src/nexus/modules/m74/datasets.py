"""What reports can be made of (D216 rule 3, D239, D284): fields, and the right that opens each source.

Sealed columns (D190, D213) are never listed. A `restricted` field needs a second right, named here; without one it
stays hidden from everyone.
"""

from dataclasses import dataclass, replace
from typing import Literal

from nexus.core.entitlements import module_enabled
from nexus.core.permissions import Authorized

FieldType = Literal["string", "integer", "minor_units", "date", "datetime", "boolean", "enum"]
Period = Literal["day", "week", "month"]
Sensitivity = Literal["public", "personal", "restricted"]


@dataclass(frozen=True)
class Field:
    key: str
    type: FieldType
    sensitivity: Sensitivity = "public"
    permission: str | None = None


@dataclass(frozen=True)
class Dataset:
    code: str
    module: str
    name: str
    permission: str
    fields: tuple[Field, ...]

    def type_of(self, key: str) -> FieldType | None:
        return next((field.type for field in self.fields if field.key == key), None)


DATASETS = (
    Dataset(
        "attendance_daily",
        "M17",
        "Daily attendance",
        "m17.attendance.read",
        (
            Field("date", "date"),
            Field("classGroup", "string"),
            Field("attendedCount", "integer"),
            Field("learnerCount", "integer"),
            Field("learnerDisplayName", "string", "personal"),
        ),
    ),
    Dataset(
        "fee_collections",
        "M18",
        "Fee collections",
        "m18.fees.read",
        (
            Field("date", "date"),
            Field("feeHead", "string"),
            Field("collectedMinor", "minor_units"),
            Field("currency", "string"),
            Field("feesOutstandingMinor", "minor_units", "restricted", "m18.fees.manage"),
        ),
    ),
    Dataset(
        "enrolment_summary",
        "M17",
        "Enrolment summary",
        "m17.attendance.read",
        (
            Field("academicYear", "string"),
            Field("classGroup", "string"),
            Field("learnerCount", "integer"),
            Field("capacity", "integer"),
        ),
    ),
    Dataset(
        "staff_attendance",
        "M49",
        "Staff attendance",
        "m49.attendance.read",
        (
            Field("date", "date"),
            Field("department", "string"),
            Field("attendedCount", "integer"),
            Field("staffCount", "integer"),
        ),
    ),
    Dataset(
        "assessment_marks",
        "M20",
        "Marks",
        "m20.marks.read",
        (
            Field("date", "date"),
            Field("classGroup", "string"),
            Field("subject", "string"),
            Field("markedCount", "integer"),
            Field("missedCount", "integer"),
            Field("markPercent", "integer"),
        ),
    ),
    Dataset(
        "exam_seats",
        "M21",
        "Exam seats",
        "m21.exams.read",
        (
            Field("date", "date"),
            Field("exam", "string"),
            Field("classGroup", "string"),
            Field("subject", "string"),
            Field("seatCount", "integer"),
        ),
    ),
    Dataset(
        "admissions",
        "M12",
        "Admissions",
        "m12.admissions.read",
        (
            Field("date", "date"),
            Field("program", "string"),
            Field("applicationCount", "integer"),
            Field("offeredCount", "integer"),
            Field("enrolledCount", "integer"),
            Field("rejectedCount", "integer"),
            Field("withdrawnCount", "integer"),
        ),
    ),
    Dataset(
        "transport_trips",
        "M52",
        "Transport trips",
        "m52.transport.manage",
        (
            Field("date", "date"),
            Field("route", "string"),
            Field("tripCount", "integer"),
            Field("completedCount", "integer"),
            Field("cancelledCount", "integer"),
            Field("lateCount", "integer"),
            Field("delayMinutes", "integer"),
        ),
    ),
    Dataset(
        "library_loans",
        "M39",
        "Library loans",
        "m39.circulation.manage",
        (
            Field("date", "date"),
            Field("campus", "string"),
            Field("loanCount", "integer"),
            Field("returnedCount", "integer"),
            Field("overdueCount", "integer"),
        ),
    ),
)


async def visible_datasets(auth: Authorized) -> dict[str, Dataset]:
    """Datasets this person may read now, without the fields that are closed to them."""
    found: dict[str, Dataset] = {}
    for dataset in DATASETS:
        if not auth.grants.has(dataset.permission):
            continue
        if not await module_enabled(auth.ctx.db, auth.ctx.tenant.tenant_id, dataset.module):
            continue
        fields = tuple(
            field
            for field in dataset.fields
            if field.sensitivity != "restricted" or (field.permission and auth.grants.has(field.permission))
        )
        found[dataset.code] = replace(dataset, fields=fields)
    return found
