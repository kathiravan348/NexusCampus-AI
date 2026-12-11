"""Responses for the frozen M89 laboratory safety and practical sign-off contracts."""

from datetime import UTC, date, datetime
from typing import Annotated, Literal, Self
from uuid import UUID

from pydantic import ConfigDict, Field, StringConstraints, field_serializer, model_validator

from nexus.core.schemas import Contract

Id = Annotated[str, StringConstraints(min_length=1, max_length=128)]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
Note = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]
OpaqueFileId = Annotated[str, StringConstraints(min_length=1, max_length=128, pattern=r"^[^/@:\\]+$")]


class LabRecordOut(Contract):
    model_config = ConfigDict(hide_input_in_errors=True)

    id: Id
    tenant_id: Id
    created_at: datetime

    @field_serializer(
        "created_at",
        "occurred_at",
        "checked_at",
        "updated_at",
        "started_at",
        "ended_at",
        "decided_at",
        check_fields=False,
        when_used="json",
    )
    def _utc(self, value: datetime | None) -> str | None:
        if value is None:
            return None
        return value.astimezone(UTC).isoformat().removesuffix("+00:00") + "Z"


class LabSafetyLogEntryOut(LabRecordOut):
    client_id: UUID
    institution_id: Id
    room_id: Id
    kind: Literal["chemical_use", "chemical_disposal", "spill", "incident", "inspection"]
    stock_item_id: Id | None
    quantity: Annotated[float, Field(gt=0, le=100000)] | None
    unit: Literal["ml", "l", "g", "kg", "each"] | None
    note: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1000)] | None
    logged_by_staff_profile_id: Id
    occurred_at: datetime


class LabRiskItemOut(Contract):
    model_config = ConfigDict(hide_input_in_errors=True)

    key: Annotated[str, StringConstraints(pattern=r"^[a-z][a-z0-9_]{1,60}$")]
    label: Name
    result: Literal["pass", "fail", "not_applicable"]


class LabRiskCheckOut(LabRecordOut):
    room_id: Id
    session_label: Name
    items: Annotated[list[LabRiskItemOut], Field(min_length=1, max_length=30)]
    outcome: Literal["cleared", "blocked"]
    checked_by_staff_profile_id: Id
    checked_at: datetime
    block_note: Note | None

    @model_validator(mode="after")
    def _check_items(self) -> Self:
        if len({item.key for item in self.items}) != len(self.items):
            raise ValueError("Risk item keys must be unique")
        return self


class EquipmentCalibrationOut(LabRecordOut):
    asset_id: Id
    kind: Literal["calibration", "maintenance_certificate", "safety_test"]
    performed_on: date
    valid_until: date | None
    result: Literal["pass", "fail", "adjusted"]
    performed_by: Name
    certificate_file_id: OpaqueFileId | None
    note: Note | None
    recorded_by_staff_profile_id: Id
    updated_at: datetime


RequiredSignoffs = Annotated[int, Field(ge=1, le=50)]
RequiredHours = Annotated[float, Field(gt=0, le=5000)]


class PracticalCompetencyOut(LabRecordOut):
    institution_id: Id
    code: Annotated[str, StringConstraints(pattern=r"^[A-Z0-9][A-Z0-9_-]{1,31}$")]
    title: Name
    kind: Literal["practical", "clinical", "flight"]
    required_signoffs: RequiredSignoffs
    required_hours: RequiredHours | None
    active: bool
    updated_at: datetime


class PracticalLogEntryOut(LabRecordOut):
    client_id: UUID
    competency_id: Id
    learner_id: Id
    started_at: datetime
    ended_at: datetime
    asset_id: Id | None
    supervisor_staff_profile_id: Id
    note: Note | None
    evidence_file_ids: Annotated[list[OpaqueFileId], Field(max_length=5)]
    status: Literal["submitted", "signed_off", "rejected"]
    decided_at: datetime | None
    rejection_note: Note | None
    updated_at: datetime


class PracticalProgressOut(Contract):
    model_config = ConfigDict(hide_input_in_errors=True)

    competency_id: Id
    learner_id: Id
    required_signoffs: RequiredSignoffs
    required_hours: RequiredHours | None
    signed_off_count: Annotated[int, Field(ge=0)]
    signed_off_hours: Annotated[float, Field(ge=0)]
    complete: bool
