"""Responses for the frozen M89 laboratory safety contract."""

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

    @field_serializer("created_at", "occurred_at", "checked_at", "updated_at", check_fields=False, when_used="json")
    def _utc(self, value: datetime) -> str:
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
