"""Response schemas mirroring `frontend/packages/contracts/src/visitors.ts` (M60; NEX-607)."""

from datetime import date, datetime
from typing import Literal
from uuid import UUID

from nexus.core.schemas import Contract

VisitorKind = Literal["guest", "guardian_visit", "contractor", "delivery", "interviewee", "official", "other"]
VisitorPassStatus = Literal["pre_registered", "checked_in", "checked_out", "cancelled", "denied"]
IdDocumentKind = Literal["national_id", "passport", "driving_licence", "other"]
GateDirection = Literal["in", "out"]
GateSubjectKind = Literal["visitor", "staff", "learner", "vehicle"]
GateMethod = Literal["badge", "card", "qr", "manual"]
GateRestrictionKind = Literal["deny_entry", "custody_limit", "pickup_blocked"]


class VisitorPassOut(Contract):
    id: str
    tenant_id: str
    campus_id: str
    visitor_name: str
    visitor_phone: str | None
    organisation: str | None
    kind: VisitorKind
    purpose: str
    host_staff_profile_id: str | None
    expected_from: datetime
    expected_to: datetime
    status: VisitorPassStatus
    id_document_kind: IdDocumentKind | None
    id_document_last4: str | None
    badge_number: str | None
    photo_file_id: str | None
    checked_in_at: datetime | None
    checked_out_at: datetime | None
    denied_reason: str | None
    denied_at: datetime | None
    created_by_staff_profile_id: str
    created_at: datetime
    updated_at: datetime


class VisitorBadgeOut(Contract):
    """What a gate needs to see (D280): never the phone number, the identity document or the purpose."""

    pass_id: str
    institution_name: str
    campus_name: str
    visitor_name: str
    organisation: str | None
    kind: VisitorKind
    host_name: str | None
    badge_number: str | None
    valid_until: datetime


class GateLogEntryOut(Contract):
    id: str
    tenant_id: str
    campus_id: str
    gate_id: str
    at: datetime
    direction: GateDirection
    subject_kind: GateSubjectKind
    subject_ref_id: str | None
    vehicle_plate: str | None
    method: GateMethod
    corrects_entry_id: str | None
    client_id: UUID
    device_id: str | None
    recorded_by_staff_profile_id: str


class GateRestrictionOut(Contract):
    id: str
    tenant_id: str
    kind: GateRestrictionKind
    subject_name: str
    learner_id: str | None
    note: str
    active_from: date
    active_to: date | None
    created_by_staff_profile_id: str
    created_at: datetime
