"""Create tenant-scoped service requests and append comments."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import TYPE_CHECKING
from uuid import uuid4

from sqlalchemy import or_, select, text

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.fieldcrypto import FieldCipher
from nexus.core.permissions import Authorized
from nexus.core.vault import KeyDestroyed, key_name
from nexus.modules.m02.models import Person, RoleProfile
from nexus.modules.m47.service import _today, conflict, forbidden, invalid, not_found
from nexus.modules.m63 import service
from nexus.modules.m63.models import ServiceCatalogueItem, ServiceDeskAiSuggestion, ServiceRequest, ServiceRequestEvent

if TYPE_CHECKING:
    from nexus.modules.m63.write_router import AssignIn, CommentIn, RequestIn, StatusIn, SuggestionDecisionIn

CREATE = "m63.ticket.create"


async def lock_request(auth: Authorized, request_id: str) -> ServiceRequest:
    statement = service.visible_requests(auth).where(ServiceRequest.id == request_id).with_for_update()
    request = await auth.ctx.db.scalar(statement)
    if request is None:
        raise not_found()
    return request


async def _audit(auth: Authorized, action: str, row_id: str, *fields: str, anonymous: bool = False) -> None:
    ctx = auth.ctx
    await ctx.db.flush()
    await record_audit(
        ctx.db,
        ctx.tenant,
        AuditInput(
            action=f"m63.request.{action}",
            actor_kind="system" if anonymous else "user",
            actor_id=None if anonymous else ctx.user_id,
            target_type="serviceRequest",
            target_id=row_id,
            changes=changes(*fields, sensitive=("subject", "body", "text")),
        ),
    )


async def _seal(cipher: FieldCipher, tenant_id: str, field: str, value: str) -> str:
    try:
        return await cipher.encrypt(key_name(tenant_id, "tenant_data"), field, value)
    except KeyDestroyed:
        raise conflict() from None


async def raise_request(
    auth: Authorized, data: RequestIn, cipher: FieldCipher, *, replay: bool
) -> tuple[ServiceRequest, bool]:
    ctx = auth.ctx
    tenant_id = ctx.tenant.tenant_id
    await ctx.db.execute(
        text("SELECT pg_advisory_xact_lock(hashtext(:key))"),
        {"key": f"m63.ref:{tenant_id}"},
    )
    existing = (
        await ctx.db.execute(
            select(ServiceRequest.id, ServiceRequest.raised_by_person_id).where(
                ServiceRequest.client_id == data.client_id, ServiceRequest.tenant_id == tenant_id
            )
        )
    ).one_or_none()
    if existing is not None:
        # Read ownership metadata before applying visibility and opening the stored text.
        if existing.raised_by_person_id != ctx.person_id:
            raise conflict()
        return await service.visible_request(auth, existing.id), False
    if replay:
        raise conflict()

    if (data.kind == "request") != (data.catalogue_item_id is not None):
        raise invalid("catalogueItemId")
    if data.kind != "grievance":
        if data.anonymous:
            raise invalid("anonymous")
        if data.named_person_ids:
            raise invalid("namedPersonIds")
    if data.anonymous:
        if ctx.person_id in data.named_person_ids:
            raise invalid("namedPersonIds")
        if ctx.person_id in data.attachment_file_ids:
            raise invalid("attachmentFileIds")

    hours = 72
    if data.catalogue_item_id is not None:
        configured_hours = await ctx.db.scalar(
            select(ServiceCatalogueItem.sla_resolve_hours).where(
                ServiceCatalogueItem.id == data.catalogue_item_id,
                ServiceCatalogueItem.active,
            )
        )
        if configured_hours is None:
            raise invalid("catalogueItemId")
        hours = configured_hours
    if data.named_person_ids:
        people = set(await ctx.db.scalars(select(Person.id).where(Person.id.in_(data.named_person_ids))))
        if people != set(data.named_person_ids):
            raise invalid("namedPersonIds")

    last_reference = await ctx.db.scalar(
        text("SELECT max(substring(reference FROM 4)::bigint) FROM service_requests WHERE tenant_id = :tenant_id"),
        {"tenant_id": tenant_id},
    )
    now = datetime.now(UTC)
    request = ServiceRequest(
        id=f"srq-{uuid4()}",
        tenant_id=tenant_id,
        reference=f"SR-{(last_reference or 0) + 1:04d}",
        client_id=data.client_id,
        kind=data.kind,
        catalogue_item_id=data.catalogue_item_id,
        raised_by_person_id=None if data.anonymous else ctx.person_id,
        anonymous=data.anonymous,
        subject=await _seal(cipher, tenant_id, "service_requests.subject", data.subject),
        body=await _seal(cipher, tenant_id, "service_requests.body", data.body),
        named_person_ids=data.named_person_ids,
        priority="normal",
        status="open",
        due_by=now + timedelta(hours=hours),
        sla_breached=False,
        attachment_file_ids=data.attachment_file_ids,
        created_at=now,
        updated_at=now,
    )
    ctx.db.add(request)
    await _audit(auth, "raise", request.id, "subject", "body", anonymous=data.anonymous)
    return request, True


async def add_comment(
    auth: Authorized, request: ServiceRequest, data: CommentIn, cipher: FieldCipher
) -> ServiceRequestEvent:
    ctx = auth.ctx
    manage = auth.grants.has(service.MANAGE)
    if not manage and data.visibility != "requester":
        raise invalid("visibility")
    if request.status in ("closed", "withdrawn"):
        raise conflict()
    now = max(datetime.now(UTC), request.updated_at)
    event = ServiceRequestEvent(
        id=f"sre-{uuid4()}",
        tenant_id=ctx.tenant.tenant_id,
        service_request_id=request.id,
        kind="comment",
        visibility=data.visibility,
        text=await _seal(cipher, ctx.tenant.tenant_id, "service_request_events.text", data.text),
        actor_person_id=ctx.person_id,
        created_at=now,
    )
    ctx.db.add(event)
    fields = ["text", "visibility"]
    if manage and request.status == "open" and request.first_responded_at is None:
        request.first_responded_at = now
        request.updated_at = now
        fields.append("firstRespondedAt")
    await _audit(auth, "comment", request.id, *fields)
    return event


_TRANSITIONS = {
    "open": ("in_progress", "waiting", "resolved", "withdrawn"),
    "in_progress": ("waiting", "resolved"),
    "waiting": ("in_progress", "resolved", "withdrawn"),
    "resolved": ("closed", "in_progress"),
    "closed": (),
    "withdrawn": (),
}


def _append_event(
    auth: Authorized, request: ServiceRequest, kind: str, visibility: str, now: datetime, **fields: str | None
) -> None:
    auth.ctx.db.add(
        ServiceRequestEvent(
            id=f"sre-{uuid4()}",
            tenant_id=request.tenant_id,
            service_request_id=request.id,
            kind=kind,
            visibility=visibility,
            actor_person_id=auth.ctx.person_id,
            created_at=now,
            **fields,
        )
    )


async def assign_request(auth: Authorized, request: ServiceRequest, data: AssignIn) -> None:
    if request.status in ("closed", "withdrawn"):
        raise conflict()
    today = await _today(auth)
    profile = await auth.ctx.db.scalar(
        select(RoleProfile)
        .where(
            RoleProfile.id == data.staff_profile_id,
            RoleProfile.kind == "staff",
            RoleProfile.status == "active",
            RoleProfile.effective_from <= today,
            or_(RoleProfile.effective_to.is_(None), RoleProfile.effective_to >= today),
        )
        .with_for_update(read=True)
    )
    if profile is None or (
        request.named_person_ids and {profile.id, profile.person_id}.intersection(request.named_person_ids)
    ):
        raise invalid("staffProfileId")
    now = max(datetime.now(UTC), request.updated_at)
    request.assigned_to_staff_profile_id = profile.id
    request.updated_at = now
    _append_event(auth, request, "assignment", "internal", now)
    await _audit(auth, "assign", request.id, "assignedToStaffProfileId")


def check_status_permission(auth: Authorized, data: StatusIn) -> None:
    if not auth.grants.has(service.MANAGE) and data.to_status != "withdrawn":
        raise forbidden()


async def set_status(auth: Authorized, request: ServiceRequest, data: StatusIn, cipher: FieldCipher) -> None:
    check_status_permission(auth, data)
    if data.to_status not in _TRANSITIONS[request.status]:
        raise conflict()
    previous = request.status
    now = max(datetime.now(UTC), request.updated_at)
    request.status = data.to_status
    request.resolved_at = (request.resolved_at or now) if data.to_status in ("resolved", "closed") else None
    request.updated_at = now
    sealed = (
        await _seal(cipher, request.tenant_id, "service_request_events.text", data.note)
        if data.note is not None
        else None
    )
    _append_event(
        auth, request, "status_change", "requester", now, from_status=previous, to_status=data.to_status, text=sealed
    )
    await _audit(auth, "status", request.id, "status", "resolvedAt", *(("text",) if sealed is not None else ()))


async def lock_suggestion(auth: Authorized, suggestion_id: str) -> ServiceDeskAiSuggestion:
    visible_ids = (
        service.visible_requests(auth).where(ServiceRequest.kind != "grievance").with_only_columns(ServiceRequest.id)
    )
    suggestion = await auth.ctx.db.scalar(
        select(ServiceDeskAiSuggestion)
        .where(
            ServiceDeskAiSuggestion.id == suggestion_id,
            ServiceDeskAiSuggestion.service_request_id.in_(visible_ids),
        )
        .with_for_update()
    )
    if suggestion is None:
        raise not_found()
    return suggestion


async def decide_suggestion(
    auth: Authorized,
    suggestion: ServiceDeskAiSuggestion,
    staff_id: str,
    data: SuggestionDecisionIn,
    cipher: FieldCipher,
) -> None:
    if suggestion.decision != "pending":
        raise conflict()
    fields = ["decision", "decidedByStaffProfileId", "decidedAt"]
    if suggestion.kind == "answer_draft" and data.edited_text is not None:
        suggestion.draft_text = await _seal(
            cipher, suggestion.tenant_id, "service_desk_ai_suggestions.draft_text", data.edited_text
        )
        fields.append("draftText")
    suggestion.decision = data.decision
    suggestion.decided_by_staff_profile_id = staff_id
    suggestion.decided_at = max(datetime.now(UTC), suggestion.created_at)
    await auth.ctx.db.flush()
    await record_audit(
        auth.ctx.db,
        auth.ctx.tenant,
        AuditInput(
            action="m63.suggestion.decide",
            actor_kind="user",
            actor_id=auth.ctx.user_id,
            target_type="serviceDeskAiSuggestion",
            target_id=suggestion.id,
            changes=changes(*fields, sensitive=("draftText",)),
        ),
    )
