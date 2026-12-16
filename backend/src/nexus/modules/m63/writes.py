"""Create tenant-scoped service requests and append comments."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import TYPE_CHECKING
from uuid import uuid4

from sqlalchemy import select, text

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.fieldcrypto import FieldCipher
from nexus.core.permissions import Authorized
from nexus.core.vault import KeyDestroyed, key_name
from nexus.modules.m02.models import Person
from nexus.modules.m47.service import conflict, invalid, not_found
from nexus.modules.m63 import service
from nexus.modules.m63.models import ServiceCatalogueItem, ServiceRequest, ServiceRequestEvent

if TYPE_CHECKING:
    from nexus.modules.m63.write_router import CommentIn, RequestIn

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
