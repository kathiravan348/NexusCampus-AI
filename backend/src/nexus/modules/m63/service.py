"""Scope M63 reads before revealing tenant-sealed fields."""

from pydantic import TypeAdapter
from sqlalchemy import Select, all_, or_, select

from nexus.core.fieldcrypto import FieldCipher, FieldUnreadable
from nexus.core.permissions import Authorized
from nexus.core.vault import KeyDestroyed, key_name
from nexus.modules.m47.service import not_found
from nexus.modules.m63.models import ServiceDeskAiSuggestion, ServiceRequest, ServiceRequestEvent
from nexus.modules.m63.schemas import (
    Body,
    DraftText,
    EventText,
    ServiceDeskAiSuggestionOut,
    ServiceRequestEventOut,
    ServiceRequestOut,
    Subject,
)

READ = "m63.ticket.read"
MANAGE = "m63.ticket.manage"

_SUBJECT: TypeAdapter[str] = TypeAdapter(Subject)
_BODY: TypeAdapter[str] = TypeAdapter(Body)
_EVENT_TEXT: TypeAdapter[str] = TypeAdapter(EventText)
_DRAFT_TEXT: TypeAdapter[str] = TypeAdapter(DraftText)


def visible_requests(auth: Authorized) -> Select[ServiceRequest]:
    person = auth.ctx.person_id
    statement = select(ServiceRequest).where(
        or_(ServiceRequest.kind != "grievance", all_(ServiceRequest.named_person_ids) != person)
    )
    if auth.grants.has(MANAGE):
        return statement
    return statement.where(~ServiceRequest.anonymous, ServiceRequest.raised_by_person_id == person)


async def visible_request(auth: Authorized, request_id: str) -> ServiceRequest:
    row = await auth.ctx.db.scalar(visible_requests(auth).where(ServiceRequest.id == request_id))
    if row is None:
        raise not_found()
    return row


async def _request_ids(auth: Authorized, requested: str | None) -> Select[tuple[str]]:
    visible = visible_requests(auth)
    if requested is not None:
        await visible_request(auth, requested)
        visible = visible.where(ServiceRequest.id == requested)
    return visible.with_only_columns(ServiceRequest.id)


async def visible_events(auth: Authorized, requested: str | None) -> Select[ServiceRequestEvent]:
    request_ids = await _request_ids(auth, requested)
    statement = select(ServiceRequestEvent).where(ServiceRequestEvent.service_request_id.in_(request_ids))
    if auth.grants.has(MANAGE):
        return statement
    return statement.where(ServiceRequestEvent.visibility == "requester")


async def visible_suggestions(auth: Authorized, requested: str | None) -> Select[ServiceDeskAiSuggestion]:
    request_ids = (await _request_ids(auth, requested)).where(ServiceRequest.kind != "grievance")
    return select(ServiceDeskAiSuggestion).where(ServiceDeskAiSuggestion.service_request_id.in_(request_ids))


async def _reveal(
    cipher: FieldCipher, tenant_id: str, field: str, value: str | None, validator: TypeAdapter[str]
) -> str | None:
    if value is None:
        return None
    try:
        plain = await cipher.decrypt(key_name(tenant_id, "tenant_data"), field, value)
        return validator.validate_python(plain)
    except (FieldUnreadable, KeyDestroyed, ValueError):
        return None


async def request_out(row: ServiceRequest, cipher: FieldCipher) -> ServiceRequestOut:
    values = {name: getattr(row, name) for name in ServiceRequestOut.model_fields if name not in ("subject", "body")}
    out = ServiceRequestOut.model_validate({**values, "subject": None, "body": None})
    subject = await _reveal(cipher, row.tenant_id, "service_requests.subject", row.subject, _SUBJECT)
    body = await _reveal(cipher, row.tenant_id, "service_requests.body", row.body, _BODY)
    return out.model_copy(update={"subject": subject, "body": body})


async def event_out(row: ServiceRequestEvent, cipher: FieldCipher) -> ServiceRequestEventOut:
    values = {name: getattr(row, name) for name in ServiceRequestEventOut.model_fields if name != "text"}
    out = ServiceRequestEventOut.model_validate({**values, "text": None})
    text = await _reveal(cipher, row.tenant_id, "service_request_events.text", row.text, _EVENT_TEXT)
    return out.model_copy(update={"text": text})


async def suggestion_out(row: ServiceDeskAiSuggestion, cipher: FieldCipher) -> ServiceDeskAiSuggestionOut:
    values = {name: getattr(row, name) for name in ServiceDeskAiSuggestionOut.model_fields if name != "draft_text"}
    out = ServiceDeskAiSuggestionOut.model_validate({**values, "draft_text": None})
    draft = await _reveal(cipher, row.tenant_id, "service_desk_ai_suggestions.draft_text", row.draft_text, _DRAFT_TEXT)
    return out.model_copy(update={"draft_text": draft})
