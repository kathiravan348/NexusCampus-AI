"""M85 response contracts."""

from datetime import datetime
from typing import Literal
from uuid import UUID

from nexus.core.schemas import Contract


class EmergencyEventOut(Contract):
    id: str
    tenant_id: str
    campus_id: str | None
    kind: Literal["fire", "lockdown", "shelter", "weather", "evacuation", "medical", "other"]
    mode: Literal["drill", "real"]
    title: str
    status: Literal["active", "ended", "cancelled"]
    started_at: datetime
    ended_at: datetime | None
    started_by_staff_profile_id: str
    created_at: datetime
    updated_at: datetime


class EmergencyAiDraftOut(Contract):
    id: str
    tenant_id: str
    event_id: str | None
    kind: Literal["drill_checklist", "broadcast_message"]
    ai_generated: Literal[True]
    text: str
    reasons: list[str]
    decision: Literal["pending", "accepted", "edited", "rejected"]
    decided_by_staff_profile_id: str | None
    decided_at: datetime | None
    created_at: datetime


class EmergencyBroadcastOut(Contract):
    id: str
    tenant_id: str
    event_id: str
    channels: list[Literal["push", "sms", "email", "panel"]]
    audiences: list[Literal["staff", "guardians", "learners", "visitors"]]
    message: str
    ai_draft_id: str | None
    sent_at: datetime
    sent_by_staff_profile_id: str
    queued: int
    delivered: int
    failed: int


class MusterEntryOut(Contract):
    id: str
    tenant_id: str
    event_id: str
    person_kind: Literal["learner", "staff", "visitor"]
    person_ref_id: str
    status: Literal["safe", "missing", "injured", "off_site", "released"]
    assembly_point: str | None
    at: datetime
    client_id: UUID
    device_id: str | None
    recorded_by_staff_profile_id: str


class ReunificationOut(Contract):
    id: str
    tenant_id: str
    event_id: str
    learner_id: str
    collector_kind: Literal["guardian", "authorised_person", "staff", "transport"]
    collector_ref_id: str | None
    verification: Literal["photo_id", "password", "known_to_staff", "pin"]
    released_at: datetime
    client_id: UUID
    device_id: str | None
    recorded_by_staff_profile_id: str


class CrisisLogEntryOut(Contract):
    id: str
    tenant_id: str
    event_id: str
    kind: Literal["decision", "update", "action"]
    text: str
    at: datetime
    author_staff_profile_id: str
