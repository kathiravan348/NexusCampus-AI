"""M80 response and input contracts (`frontend/packages/contracts/src/iot.ts`)."""

from datetime import datetime
from typing import Annotated, Literal, Self

from pydantic import BeforeValidator, model_validator

from nexus.core.schemas import Contract
from nexus.modules.m60.write_router import RecordId, WriteInput, _trimmed
from nexus.modules.m60.writes import invalid_field

Kind = Literal["access_reader", "environment_sensor", "occupancy_counter", "energy_meter"]
DeviceStatus = Literal["pending", "active", "faulty", "retired"]
Metric = Literal["temperature_c", "humidity_percent", "co2_ppm", "occupancy_count", "energy_kwh", "water_litres"]
Utility = Literal["electricity", "water", "gas", "solar"]
Outcome = Literal["granted", "denied"]
Decision = Literal["pending", "accepted", "dismissed"]
DeniedReason = Literal["card_blocked", "out_of_hours", "not_permitted", "unknown_card"]
Direction = Literal["in", "out"]
SubjectKind = Literal["visitor", "staff", "learner", "vehicle"]
Credential = Literal["card", "qr", "pin", "biometric_match"]
Name = Annotated[str, BeforeValidator(_trimmed(100))]


class DeviceOut(Contract):
    id: str
    tenant_id: str
    name: str
    kind: Kind
    provider_key: str
    external_id: str
    edge_node_id: str | None
    facility_id: str | None
    status: DeviceStatus
    installed_at: datetime | None
    retired_at: datetime | None
    created_at: datetime


class IdentityOut(Contract):
    """The dates of a certificate. Its key is never in an answer."""

    device_id: str
    certificate_fingerprint: str
    issued_at: datetime
    expires_at: datetime
    revoked_at: datetime | None


class ReadingOut(Contract):
    id: str
    device_id: str
    metric: Metric
    value: float
    recorded_at: datetime
    received_at: datetime


class AccessEventOut(Contract):
    id: str
    tenant_id: str
    device_id: str
    client_id: str
    direction: Direction
    subject_kind: SubjectKind
    subject_id: str | None
    credential: Credential
    outcome: Outcome
    denied_reason: DeniedReason | None
    occurred_at: datetime
    recorded_offline: bool
    synced_at: datetime | None


class MeterOut(Contract):
    id: str
    tenant_id: str
    device_id: str
    utility: Utility
    unit: Literal["kwh", "litres", "m3"]
    facility_id: str | None
    last_reading_at: datetime | None


class SuggestionOut(Contract):
    id: str
    tenant_id: str
    meter_ids: list[str]
    action: Literal["schedule_change", "setpoint_change", "maintenance_check"]
    summary: str
    estimated_saving_kwh: float | None
    reasons: list[str]
    decision: Decision
    decided_by_staff_profile_id: str | None
    decided_at: datetime | None
    created_at: datetime


class ServerOption(Contract):
    id: str
    name: str


class DeviceIn(WriteInput):
    name: Name
    kind: Kind
    external_id: Annotated[str, BeforeValidator(_trimmed(120))]
    edge_node_id: RecordId | None
    utility: Utility | None

    @model_validator(mode="after")
    def _fits_its_kind(self) -> Self:
        wrong: list[str] = []
        if (self.kind == "access_reader") != (self.edge_node_id is not None):
            wrong.append("edgeNodeId")  # exactly a door reader names a campus server
        if (self.kind == "energy_meter") != (self.utility is not None):
            wrong.append("utility")  # exactly a meter says what it measures
        if wrong:
            raise invalid_field(*wrong)
        return self


class DeviceNameIn(WriteInput):
    name: Name


class DecisionIn(WriteInput):
    decision: Literal["accepted", "dismissed"]
