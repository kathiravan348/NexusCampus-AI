"""Frozen M37 wire shapes from contracts/src/early-years.ts (D96, NEX-288). Server-only columns (row ids of milestone
progress and ratio snapshots, the diary entry's replay key) are never fields. Day summaries are always labelled AI.

Cross-field rules follow the contract's refines; each input rule reports the contract's path."""

import re
from datetime import date, datetime
from typing import Annotated, Literal, Self

from pydantic import (
    ConfigDict,
    Field,
    StrictBool,
    StrictStr,
    StringConstraints,
    ValidationInfo,
    field_validator,
    model_validator,
)

from nexus.core.schemas import Contract
from nexus.core.validation import check, is_locale
from nexus.modules.m35.schemas import TutorSourceOut as AssistSourceOut

Id = Annotated[str, StringConstraints(min_length=1, max_length=128)]
InId = Annotated[StrictStr, StringConstraints(min_length=1, max_length=128)]
Ids10 = Annotated[list[Id], Field(max_length=10)]
DiaryKind = Literal["meal", "drink", "nap", "nappy", "toilet", "activity", "note"]
Amount = Literal["none", "some", "most", "all"]
NappyState = Literal["wet", "dirty", "dry"]
CapabilityTier = Literal["fast", "balanced", "reasoning", "embedding", "multimodal"]
UUID = re.compile(
    r"([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}"
    r"|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)"
)
UTC_TEXT = re.compile(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z")
MEALS = ("meal", "drink")


def _unique(values: list[str]) -> bool:
    return len(set(values)) == len(values)


class DiaryEntryIn(Contract):
    """`DiaryEntryInput`: strict JSON types; errors carry field paths only (never the submitted values)."""

    model_config = ConfigDict(hide_input_in_errors=True, validate_by_alias=True, validate_by_name=False)
    client_id: StrictStr
    device_id: InId | None
    learner_id: InId
    kind: DiaryKind
    occurred_at: datetime
    amount: Amount | None
    nap_ended_at: datetime | None
    nappy_state: NappyState | None
    note: Annotated[StrictStr, StringConstraints(strip_whitespace=True, max_length=500)] | None
    shared_with_family: StrictBool

    @field_validator("client_id")
    @classmethod
    def _uuid(cls, value: str) -> str:
        check(UUID.fullmatch(value) is not None, "Expected a UUID")
        return value

    @field_validator("occurred_at", "nap_ended_at", mode="before")
    @classmethod
    def _utc_text(cls, value: object) -> object:
        # `z.iso.datetime()`: ISO text in UTC with `Z`; offsets and other shapes are rejected.
        if value is not None and (not isinstance(value, str) or not UTC_TEXT.fullmatch(value)):
            raise ValueError("Expected an ISO date-time in UTC")
        return value

    @field_validator("amount")
    @classmethod
    def _amount(cls, value: str | None, info: ValidationInfo) -> str | None:
        kind = info.data.get("kind")
        check(kind is None or (kind in MEALS) == (value is not None), "amount is set exactly for meals and drinks")
        return value

    @field_validator("nap_ended_at")
    @classmethod
    def _nap(cls, value: datetime | None, info: ValidationInfo) -> datetime | None:
        kind, start = info.data.get("kind"), info.data.get("occurred_at")
        check(kind is None or (kind == "nap") == (value is not None), "napEndedAt is set exactly for naps")
        check(value is None or start is None or value > start, "a nap ends after it starts")
        return value

    @field_validator("nappy_state")
    @classmethod
    def _nappy(cls, value: str | None, info: ValidationInfo) -> str | None:
        kind = info.data.get("kind")
        check(kind is None or (kind == "nappy") == (value is not None), "nappyState is set exactly for nappy changes")
        return value


class DiaryEntryOut(Contract):
    id: Id
    tenant_id: Id
    client_id: str
    device_id: Id | None
    learner_id: Id
    kind: DiaryKind
    occurred_at: datetime
    amount: Amount | None
    nap_ended_at: datetime | None
    nappy_state: NappyState | None
    note: Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)] | None
    shared_with_family: bool
    date: date
    recorded_by_staff_profile_id: Id
    created_at: datetime

    @model_validator(mode="after")
    def _rules(self) -> Self:
        check(UUID.fullmatch(self.client_id) is not None, "clientId must be a UUID")
        check((self.kind in MEALS) == (self.amount is not None), "amount is set exactly for meals and drinks")
        check((self.kind == "nap") == (self.nap_ended_at is not None), "napEndedAt is set exactly for naps")
        check(self.nap_ended_at is None or self.nap_ended_at > self.occurred_at, "a nap ends after it starts")
        check((self.kind == "nappy") == (self.nappy_state is not None), "nappyState is set exactly for nappy changes")
        return self


class ObservationOut(Contract):
    id: Id
    tenant_id: Id
    learner_ids: Annotated[list[Id], Field(min_length=1, max_length=10)]
    observed_at: datetime
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=4000)]
    milestone_outcome_ids: Ids10
    ai_suggested_outcome_ids: Ids10
    media_item_ids: Ids10
    shared_with_family: bool
    client_id: str
    device_id: Id | None
    recorded_by_staff_profile_id: Id
    created_at: datetime
    updated_at: datetime

    @model_validator(mode="after")
    def _rules(self) -> Self:
        check(UUID.fullmatch(self.client_id) is not None, "clientId must be a UUID")
        for ids in (self.learner_ids, self.milestone_outcome_ids, self.ai_suggested_outcome_ids, self.media_item_ids):
            check(_unique(ids), "ids must be unique")
        check(self.updated_at >= self.created_at, "updatedAt is before createdAt")
        return self


class MilestoneProgressOut(Contract):
    tenant_id: Id
    learner_id: Id
    outcome_id: Id
    status: Literal["not_yet", "emerging", "achieved"]
    achieved_on: date | None
    evidence_observation_ids: Annotated[list[Id], Field(max_length=20)]
    assessed_by_staff_profile_id: Id
    updated_at: datetime

    @model_validator(mode="after")
    def _rules(self) -> Self:
        check(_unique(self.evidence_observation_ids), "ids must be unique")
        check(
            (self.status == "achieved") == (self.achieved_on is not None),
            "achievedOn is set exactly when the milestone is achieved",
        )
        return self


class PickupCheckOut(Contract):
    id: Id
    tenant_id: Id
    learner_id: Id
    date: date
    kind: Literal["drop_off", "pick_up"]
    at: datetime
    collector_kind: Literal["guardian", "authorised_person", "staff", "transport"]
    collector_ref_id: Id | None
    verification: Literal["photo_id", "password", "known_to_staff", "pin"]
    outcome: Literal["released", "refused"]
    refused_reason: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)] | None
    client_id: str
    device_id: Id | None
    recorded_by_staff_profile_id: Id

    @model_validator(mode="after")
    def _rules(self) -> Self:
        check(UUID.fullmatch(self.client_id) is not None, "clientId must be a UUID")
        check(
            (self.collector_kind in ("guardian", "authorised_person")) == (self.collector_ref_id is not None),
            "collectorRefId is set exactly for guardians and authorised people",
        )
        check(
            (self.outcome == "refused") == (self.refused_reason is not None),
            "refusedReason is set exactly when the child is not released",
        )
        return self


class RatioSnapshotOut(Contract):
    tenant_id: Id
    class_group_id: Id
    at: datetime
    children_present: Annotated[int, Field(ge=0)]
    staff_present: Annotated[int, Field(ge=0)]
    max_children_per_staff: Annotated[int, Field(ge=1, le=30)]
    within_ratio: bool

    @model_validator(mode="after")
    def _rules(self) -> Self:
        within = self.children_present <= self.staff_present * self.max_children_per_staff
        check(self.within_ratio == within, "withinRatio does not match the counts")
        return self


class DaySummaryOut(Contract):
    id: Id
    tenant_id: Id
    learner_id: Id
    date: date
    ai_generated: Literal[True]
    tier: CapabilityTier
    locale: str
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=3000)]
    sources: Annotated[list[AssistSourceOut], Field(min_length=1, max_length=20)]
    status: Literal["draft", "sent"]
    sent_by_staff_profile_id: Id | None
    sent_at: datetime | None

    @field_validator("locale")
    @classmethod
    def _locale(cls, value: str) -> str:
        check(is_locale(value), "Must be a canonical BCP 47 locale, e.g. en-IN")
        return value

    @model_validator(mode="after")
    def _rules(self) -> Self:
        sent = self.status == "sent"
        check(
            sent == (self.sent_by_staff_profile_id is not None) and sent == (self.sent_at is not None),
            "a person and a time are recorded exactly when the summary is sent",
        )
        return self
