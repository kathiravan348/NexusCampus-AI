"""M66 trip movement and missing-learner Pydantic contracts (NEX-834)."""

from datetime import datetime
from typing import Annotated, Literal, Self

from pydantic import Field, model_validator

from nexus.core.schemas import Contract
from nexus.modules.m60.write_router import ClientId, RecordId, UtcInstant, WriteInput
from nexus.modules.m60.writes import invalid_field
from nexus.modules.m66.journey_schemas import PersonKind
from nexus.modules.m66.schemas import Status

MovementKind = Literal["not_travelling", "joined", "handed_over", "hospital", "returned"]
HandoverCollectorKind = Literal["guardian", "authorised_person", "self"]
HandoverVerification = Literal["photo_id", "password", "known_to_staff", "pin", "self_confirmed"]
MissingCaseStatus = Literal["open", "found", "handed_to_emergency"]
MissingActionKind = Literal["family_call_claimed", "family_call_made", "closed_found", "closed_emergency"]
StaffCallRole = Literal["leader", "staff"]

DEFAULT_ALERT_MINUTES = 15
MISSING_STEPS: tuple[str, ...] = (
    "recount_immediate_area",
    "assign_family_caller",
    "notify_campus_lead",
    "escalate_after_timer",
)


class TripMovementIn(WriteInput):
    trip_id: RecordId
    trip_version: Annotated[int, Field(ge=1)]
    checkpoint_id: RecordId
    person_kind: PersonKind
    person_ref_id: RecordId
    kind: MovementKind
    collector_kind: HandoverCollectorKind | None = None
    collector_ref_id: RecordId | None = None
    verification: HandoverVerification | None = None
    accompanying_staff_profile_id: RecordId | None = None
    recorded_at: UtcInstant
    client_id: ClientId
    device_id: RecordId | None = None

    @model_validator(mode="after")
    def rules(self) -> Self:
        if self.kind == "handed_over":
            if self.person_kind != "learner":
                raise invalid_field("personKind")
            if self.collector_kind is None or self.verification is None:
                raise invalid_field("collectorKind")
            if self.collector_kind == "self":
                if self.collector_ref_id is not None:
                    raise invalid_field("collectorRefId")
                if self.verification != "self_confirmed":
                    raise invalid_field("verification")
            else:
                if self.collector_ref_id is None:
                    raise invalid_field("collectorRefId")
                if self.verification == "self_confirmed":
                    raise invalid_field("verification")
            if self.accompanying_staff_profile_id is not None:
                raise invalid_field("accompanyingStaffProfileId")
        else:
            if self.collector_kind is not None or self.collector_ref_id is not None or self.verification is not None:
                raise invalid_field("collectorKind")
            if self.kind == "hospital":
                if self.person_kind != "learner":
                    raise invalid_field("personKind")
                if self.accompanying_staff_profile_id is None:
                    raise invalid_field("accompanyingStaffProfileId")
            elif self.accompanying_staff_profile_id is not None:
                raise invalid_field("accompanyingStaffProfileId")
            if self.device_id is None:
                raise invalid_field("deviceId")
        return self


class MissingSettingIn(WriteInput):
    missing_alert_minutes: Annotated[int, Field(ge=5, le=120)]


class TripMissingActionIn(WriteInput):
    kind: MissingActionKind
    at: UtcInstant
    checkpoint_id: RecordId | None = None
    client_id: ClientId
    device_id: RecordId | None = None

    @model_validator(mode="after")
    def rules(self) -> Self:
        if (self.kind == "closed_found") != (self.checkpoint_id is not None):
            raise invalid_field("checkpointId")
        return self


class TripMissingEscalateIn(WriteInput):
    confirmed_twice: bool
    client_id: ClientId
    device_id: RecordId | None = None

    @model_validator(mode="after")
    def rules(self) -> Self:
        if not self.confirmed_twice:
            raise invalid_field("confirmedTwice")
        return self


class TripMovementOut(Contract):
    id: str
    checkpoint_id: str
    checkpoint_name: str
    person_kind: PersonKind
    person_ref_id: str
    person_name: str
    kind: MovementKind
    collector_kind: HandoverCollectorKind | None
    verification: HandoverVerification | None
    accompanying_staff_profile_id: str | None
    accompanying_staff_name: str | None
    recorded_at: datetime
    recorded_by_staff_profile_id: str
    recorded_by_name: str


class TripMissingCaseOut(Contract):
    id: str
    checkpoint_id: str
    checkpoint_name: str
    person_kind: PersonKind
    person_ref_id: str
    person_name: str
    status: MissingCaseStatus
    opened_at: datetime
    opened_by_staff_profile_id: str
    opened_by_name: str
    last_confirmed_checkpoint_id: str | None
    last_confirmed_checkpoint_name: str | None
    last_confirmed_at: datetime | None
    last_confirmed_by_name: str | None
    family_call_staff_profile_id: str | None
    family_call_staff_name: str | None
    family_call_claimed_at: datetime | None
    family_call_made_at: datetime | None
    emergency_event_id: str | None
    closed_at: datetime | None
    closed_by_name: str | None
    found_checkpoint_id: str | None
    found_checkpoint_name: str | None


class TripCallContactOut(Contract):
    staff_profile_id: str
    name: str
    role: StaffCallRole
    phone: str | None


class TripAllowedCollectorOut(Contract):
    learner_id: str
    collector_kind: Literal["guardian", "authorised_person"]
    collector_ref_id: str
    label: str


class TripLearnerAgeOut(Contract):
    learner_id: str
    is_minor: bool


class TripMovementsViewOut(Contract):
    trip_id: str
    trip_version: int
    trip_status: Status
    can_manage: bool
    can_record: bool
    is_leader: bool
    missing_alert_minutes: int
    steps: list[str]
    staff_call_list: list[TripCallContactOut]
    can_start_emergency: bool
    active_emergency_event_id: str | None
    learners: list[TripLearnerAgeOut]
    allowed_collectors: list[TripAllowedCollectorOut]
    movements: list[TripMovementOut]
    missing_cases: list[TripMissingCaseOut]
