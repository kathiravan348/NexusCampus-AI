"""M63 read responses. An unreadable sealed field is returned as null."""

from datetime import datetime
from typing import Annotated, Literal

from pydantic import ConfigDict, Field, StringConstraints

from nexus.core.schemas import Contract

Id = Annotated[str, StringConstraints(min_length=1, max_length=128)]
Priority = Literal["low", "normal", "high", "urgent"]
Status = Literal["open", "in_progress", "waiting", "resolved", "closed", "withdrawn"]
Reason = Annotated[str, StringConstraints(min_length=1, max_length=300)]


class ServiceRecordOut(Contract):
    model_config = ConfigDict(hide_input_in_errors=True)

    id: Id
    tenant_id: Id
    created_at: datetime


class ServiceCatalogueItemOut(ServiceRecordOut):
    institution_id: Id | None
    code: Annotated[str, StringConstraints(pattern=r"^[A-Z0-9-]{2,30}$")]
    name: Annotated[str, StringConstraints(min_length=1, max_length=200)]
    category: Literal["academic", "finance", "it", "facilities", "hr", "welfare", "other"]
    audience: Annotated[list[Literal["learner", "guardian", "staff", "public"]], Field(min_length=1, max_length=4)]
    owner_role_code: Annotated[str, StringConstraints(min_length=1, max_length=100)]
    sla_first_response_hours: Annotated[int, Field(ge=1, le=720)]
    sla_resolve_hours: Annotated[int, Field(ge=1, le=2160)]
    active: bool
    updated_at: datetime


class ServiceRequestOut(ServiceRecordOut):
    reference: Annotated[str, StringConstraints(pattern=r"^SR-[0-9]{4,10}$")]
    kind: Literal["request", "complaint", "grievance"]
    catalogue_item_id: Id | None
    raised_by_person_id: Id | None
    anonymous: bool
    subject: Annotated[str, StringConstraints(min_length=1, max_length=200)] | None
    body: Annotated[str, StringConstraints(min_length=1, max_length=8000)] | None
    named_person_ids: Annotated[list[Id], Field(max_length=10)]
    assigned_to_staff_profile_id: Id | None
    priority: Priority
    status: Status
    first_responded_at: datetime | None
    resolved_at: datetime | None
    due_by: datetime
    sla_breached: bool
    attachment_file_ids: Annotated[list[Id], Field(max_length=5)]
    updated_at: datetime


class ServiceRequestEventOut(ServiceRecordOut):
    service_request_id: Id
    kind: Literal["comment", "status_change", "assignment", "escalation"]
    visibility: Literal["requester", "internal"]
    text: Annotated[str, StringConstraints(max_length=4000)] | None
    from_status: Status | None
    to_status: Status | None
    actor_person_id: Id | None


class ServiceDeskAiSuggestionOut(ServiceRecordOut):
    service_request_id: Id
    kind: Literal["triage", "answer_draft"]
    ai_generated: Literal[True]
    suggested_catalogue_item_id: Id | None
    suggested_priority: Priority | None
    draft_text: Annotated[str, StringConstraints(min_length=1, max_length=4000)] | None
    reasons: Annotated[list[Reason], Field(min_length=1, max_length=5)]
    decision: Literal["pending", "accepted", "edited", "rejected"]
    decided_by_staff_profile_id: Id | None
    decided_at: datetime | None
