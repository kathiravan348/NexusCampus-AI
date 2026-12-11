"""Read responses for the frozen M59 facilities contract."""

from datetime import UTC, date, datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import ConfigDict, Field, StringConstraints, field_serializer

from nexus.core.schemas import Contract

Id = Annotated[str, StringConstraints(min_length=1, max_length=128)]
ShortText = Annotated[str, StringConstraints(min_length=1, max_length=200)]
Reason = Annotated[str, StringConstraints(min_length=1, max_length=300)]
Category = Literal["electrical", "plumbing", "carpentry", "it", "cleaning", "hvac", "civil", "other"]
Priority = Literal["low", "normal", "high", "urgent"]


class RecordOut(Contract):
    model_config = ConfigDict(hide_input_in_errors=True)

    id: Id
    tenant_id: Id
    created_at: datetime

    @field_serializer("*", when_used="json")
    def _instants(self, value: object) -> object:
        # Preserve positive booking intervals shorter than a millisecond.
        if isinstance(value, datetime):
            return value.astimezone(UTC).isoformat().removesuffix("+00:00") + "Z"
        if isinstance(value, date):
            return value.isoformat()
        return value


class FacilityBookingOut(RecordOut):
    room_id: Id
    booked_by_person_id: Id
    purpose: ShortText
    starts_at: datetime
    ends_at: datetime
    attendees: Annotated[int, Field(ge=1, le=5000)] | None
    status: Literal["requested", "confirmed", "rejected", "cancelled"]
    decided_by_staff_profile_id: Id | None
    decided_at: datetime | None
    rejection_note: Reason | None
    updated_at: datetime


class MaintenanceTicketOut(RecordOut):
    client_id: UUID
    institution_id: Id
    room_id: Id | None
    asset_id: Id | None
    location_text: ShortText | None
    category: Category
    priority: Priority
    description: Annotated[str, StringConstraints(min_length=1, max_length=2000)]
    photo_file_ids: Annotated[list[Id], Field(max_length=5)]
    reported_by_person_id: Id
    reported_at: datetime
    status: Literal["open", "assigned", "in_progress", "on_hold", "resolved", "closed"]
    assigned_to_staff_profile_id: Id | None
    resolved_at: datetime | None
    resolution_note: Annotated[str, StringConstraints(min_length=1, max_length=500)] | None
    updated_at: datetime


class MaintenancePlanOut(RecordOut):
    asset_id: Id | None
    room_id: Id | None
    title: ShortText
    every_days: Annotated[int, Field(ge=1, le=1095)]
    next_due_on: date
    last_done_on: date | None
    assigned_to_staff_profile_id: Id | None
    active: bool
    updated_at: datetime


class MaintenanceAiTriageOut(RecordOut):
    ticket_id: Id
    ai_generated: Literal[True]
    suggested_category: Category
    suggested_priority: Priority
    reasons: Annotated[list[Reason], Field(min_length=1, max_length=5)]
    decision: Literal["pending", "accepted", "edited", "rejected"]
    final_category: Category | None
    final_priority: Priority | None
    decided_by_staff_profile_id: Id | None
    decided_at: datetime | None
