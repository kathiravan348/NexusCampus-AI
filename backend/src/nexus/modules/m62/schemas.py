"""M62 wellbeing inputs and response contracts."""

from datetime import date, datetime
from typing import Annotated, Literal, Self
from uuid import UUID

from pydantic import BeforeValidator, Field, model_validator

from nexus.core.schemas import Contract
from nexus.modules.m60.writes import invalid_field
from nexus.modules.m61.schemas import CalendarDate, FileId
from nexus.modules.m85.write_router import ClientId, RecordId, UtcInstant, WriteInput, _trimmed

type Kind = Literal["positive", "negative"]
type Severity = Literal["low", "medium", "high"]
type Mode = Literal["in_person", "online", "phone"]
type Category = Literal["neglect", "physical", "emotional", "sexual", "online", "self_harm", "other"]
type Level = Literal["concern", "early_help", "referral", "statutory"]
type Status = Literal["open", "monitoring", "closed"]
type EntryKind = Literal["concern", "action", "meeting", "referral", "outcome"]
type RiskLevel = Literal["watch", "elevated"]
type Decision = Literal["pending", "acted_on", "dismissed"]
type Reference = Annotated[str, Field(pattern=r"^[A-Za-z0-9]{4}$")]


class PointIn(WriteInput):
    learner_id: RecordId
    kind: Kind
    category: Annotated[str, BeforeValidator(_trimmed(60))]
    points: Annotated[int, Field(ge=-50, le=50)]
    awarded_at: UtcInstant
    note: Annotated[str | None, BeforeValidator(_trimmed(300))]
    client_id: ClientId
    device_id: RecordId | None

    @model_validator(mode="after")
    def sign(self) -> Self:
        if (self.kind == "positive" and self.points < 1) or (self.kind == "negative" and self.points > -1):
            raise invalid_field("points")
        return self


class IncidentIn(WriteInput):
    learner_ids: Annotated[list[RecordId], Field(min_length=1, max_length=20)]
    occurred_at: UtcInstant
    place: Annotated[str, BeforeValidator(_trimmed(100))]
    severity: Severity
    narrative: Annotated[str, BeforeValidator(_trimmed(2000))]
    action_taken: Annotated[str | None, BeforeValidator(_trimmed(500))]
    guardian_notified_at: UtcInstant | None

    @model_validator(mode="after")
    def check_incident(self) -> Self:
        if len(set(self.learner_ids)) != len(self.learner_ids):
            raise invalid_field("learnerIds")
        if self.severity == "high" and self.guardian_notified_at is None:
            raise invalid_field("guardianNotifiedAt")
        return self


class SessionUpdateIn(WriteInput):
    notes: Annotated[str | None, BeforeValidator(_trimmed(4000))]
    follow_up_on: CalendarDate | None


class SessionIn(SessionUpdateIn):
    learner_id: RecordId
    starts_at: UtcInstant
    duration_minutes: Annotated[int, Field(ge=5, le=180)]
    mode: Mode


class CaseIn(WriteInput):
    learner_id: RecordId
    category: Category
    level: Level
    external_reference_last4: Reference | None


IncidentEscalateIn = CaseIn


class CaseUpdateIn(WriteInput):
    level: Level | None = None
    status: Status | None = None
    lead_staff_profile_id: RecordId | None = None
    external_reference_last4: Reference | None = None

    @model_validator(mode="after")
    def check_patch(self) -> Self:
        if not self.model_fields_set:
            raise invalid_field("body")
        for name, path in (("level", "level"), ("status", "status"), ("lead_staff_profile_id", "leadStaffProfileId")):
            if name in self.model_fields_set and getattr(self, name) is None:
                raise invalid_field(path)
        return self


class ChronologyIn(WriteInput):
    at: UtcInstant
    kind: EntryKind
    text: Annotated[str, BeforeValidator(_trimmed(4000))]


class DecisionIn(WriteInput):
    decision: Literal["acted_on", "dismissed"]


class SettingIn(WriteInput):
    enabled: bool
    pia_file_id: FileId | None

    @model_validator(mode="after")
    def pia(self) -> Self:
        if self.enabled and self.pia_file_id is None:
            raise invalid_field("piaFileId")
        return self


class Identified(Contract):
    id: str
    tenant_id: str


class PointOut(Identified):
    learner_id: str
    kind: Kind
    category: str
    points: int
    awarded_at: datetime
    awarded_by_staff_profile_id: str
    note: str | None
    client_id: UUID
    device_id: str | None


class IncidentOut(Identified):
    learner_ids: list[str]
    occurred_at: datetime
    place: str
    severity: Severity
    narrative: str
    action_taken: str | None
    guardian_notified_at: datetime | None
    escalated_case_id: str | None
    reported_by_staff_profile_id: str
    created_at: datetime
    updated_at: datetime


class SessionOut(Identified):
    learner_id: str
    counsellor_staff_profile_id: str
    starts_at: datetime
    duration_minutes: int
    mode: Mode
    notes: str | None
    follow_up_on: date | None
    created_at: datetime
    updated_at: datetime


class CaseOut(Identified):
    learner_id: str
    category: Category
    level: Level
    status: Status
    lead_staff_profile_id: str
    opened_at: datetime
    closed_at: datetime | None
    external_reference_last4: Reference | None
    created_at: datetime
    updated_at: datetime


class ChronologyOut(Identified):
    case_id: str
    at: datetime
    kind: EntryKind
    text: str
    author_staff_profile_id: str


class RiskOut(Identified):
    learner_id: str
    ai_generated: Literal[True]
    level: RiskLevel
    reasons: Annotated[list[Annotated[str, BeforeValidator(_trimmed(300))]], Field(min_length=1, max_length=5)]
    decision: Decision
    decided_by_staff_profile_id: str | None
    decided_at: datetime | None
    created_at: datetime


class SettingOut(Contract):
    tenant_id: str
    enabled: bool
    pia_file_id: str | None
    changed_by_staff_profile_id: str | None
    changed_at: datetime | None


class WellbeingFileUploadIn(WriteInput):
    purpose: Literal["pia"]
    content_type: Literal["application/pdf", "image/jpeg", "image/png"]
    size_bytes: Annotated[int, Field(ge=1, le=10485760)]
    sha256: Annotated[str, Field(pattern=r"^[a-f0-9]{64}$")]


class WellbeingFileOut(Identified):
    purpose: Literal["pia"]
    content_type: Literal["application/pdf", "image/jpeg", "image/png"]
    size_bytes: int
    uploaded_by_staff_profile_id: str
    completed_at: datetime
