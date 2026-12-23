"""Visitor photos (D126 uploads) and the badge view (D280)."""

from datetime import UTC, datetime

from fastapi import Request
from sqlalchemy import select
from starlette.concurrency import run_in_threadpool

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.permissions import Authorized
from nexus.core.storage import ObjectStore, S3Store
from nexus.core.uploads import Expected, UploadMissing, accept
from nexus.modules.m01.models import Campus, Institution
from nexus.modules.m02.models import Person, RoleProfile
from nexus.modules.m47.service import conflict, not_found
from nexus.modules.m60.models import VisitorPass, VisitorPhoto
from nexus.modules.m60.schemas import VisitorBadgeOut
from nexus.modules.m60.writes import Writer, invalid_field
from nexus.modules.m61.schemas import FetchOut, UploadForm, UploadOut
from nexus.settings import Settings

_OPEN = ("pre_registered", "checked_in")


def object_store(settings: Settings) -> ObjectStore:
    return S3Store(settings)


async def _store(request: Request) -> ObjectStore:
    return await run_in_threadpool(object_store, request.app.state.settings)


async def initiate(writer: Writer, visitor: VisitorPass, declared: Expected, request: Request) -> UploadOut:
    if visitor.status not in _OPEN:
        raise conflict()
    store = await _store(request)
    source = store.new_key(visitor.tenant_id, "m60")
    link = await run_in_threadpool(
        store.presign_upload, visitor.tenant_id, source, declared.content_type, declared.size_bytes
    )
    row = VisitorPhoto(
        id=source.rsplit("/", 1)[-1],
        tenant_id=visitor.tenant_id,
        pass_id=visitor.id,
        object_key=store.new_key(visitor.tenant_id, "m60"),
        uploaded_by_staff_profile_id=writer.staff_id,
        created_at=datetime.now(UTC),
        **declared._asdict(),
    )
    writer.auth.ctx.db.add(row)
    await writer.audit("visitorPhoto", "started", row.id, "passId", "contentType", "sizeBytes")
    return UploadOut(file_id=row.id, upload=UploadForm(url=link.url, fields=link.fields, expires_at=link.expires_at))


async def _photo(auth: Authorized, visitor: VisitorPass, file_id: str | None) -> VisitorPhoto:
    if file_id is None or "\x00" in file_id:
        raise not_found()
    row = await auth.ctx.db.scalar(
        select(VisitorPhoto).where(VisitorPhoto.id == file_id, VisitorPhoto.pass_id == visitor.id)
    )
    if row is None:
        raise not_found()
    return row


async def complete(writer: Writer, visitor: VisitorPass, file_id: str, request: Request) -> None:
    row = await _photo(writer.auth, visitor, file_id)
    if visitor.photo_file_id == row.id:
        return
    if visitor.status not in _OPEN or row.completed_at is not None or row.removed_at is not None:
        raise conflict()
    store = await _store(request)
    expected = Expected(row.content_type, row.size_bytes, row.sha256)
    source = f"t/{row.tenant_id}/m60/{row.id}"
    try:
        wrong = await run_in_threadpool(accept, store, row.tenant_id, source, row.object_key, expected)
    except UploadMissing:
        raise conflict() from None
    if wrong:
        raise invalid_field(*wrong)
    old = visitor.photo_file_id
    row.completed_at = visitor.updated_at = datetime.now(UTC)
    visitor.photo_file_id = row.id
    await writer.audit("visitorPass", "photoAdded", visitor.id, "photoFileId", "updatedAt")
    if old is not None:
        await _discard(writer, visitor, old, store)


async def _discard(writer: Writer, visitor: VisitorPass, file_id: str, store: ObjectStore) -> None:
    """Delete the picture itself; the row stays, so that the audit trail still points at something."""
    row = await _photo(writer.auth, visitor, file_id)
    row.removed_at = datetime.now(UTC)
    await writer.auth.ctx.db.flush()
    await run_in_threadpool(store.delete, row.tenant_id, row.object_key)


async def remove(writer: Writer, visitor: VisitorPass, request: Request) -> None:
    """Allowed after the visit too: a visitor may ask for it at any time."""
    old = visitor.photo_file_id
    if old is None:
        raise conflict()
    visitor.photo_file_id = None
    visitor.updated_at = datetime.now(UTC)
    await writer.audit("visitorPass", "photoRemoved", visitor.id, "photoFileId", "updatedAt")
    await _discard(writer, visitor, old, await _store(request))


async def own_pass(auth: Authorized, pass_id: str) -> VisitorPass:
    if "\x00" in pass_id:
        raise not_found()
    row = await auth.ctx.db.scalar(select(VisitorPass).where(VisitorPass.id == pass_id))
    if row is None:
        raise not_found()
    return row


async def _record_read(auth: Authorized, action: str, target: str, row_id: str) -> None:
    ctx = auth.ctx
    event = AuditInput(
        action=action,
        actor_kind="user",
        actor_id=ctx.user_id,
        target_type=target,
        target_id=row_id,
        changes=changes(),
    )
    await record_audit(ctx.db, ctx.tenant, event)


async def link(auth: Authorized, visitor: VisitorPass, request: Request) -> FetchOut:
    row = await _photo(auth, visitor, visitor.photo_file_id)
    store = await _store(request)
    if await run_in_threadpool(store.stat, row.tenant_id, row.object_key) is None:
        raise not_found()
    signed = await run_in_threadpool(
        store.presign_fetch, row.tenant_id, row.object_key, row.content_type, "visitor-photo"
    )
    await _record_read(auth, "m60.visitorPhoto.opened", "visitorPhoto", row.id)
    return FetchOut(url=signed.url, expires_at=signed.expires_at)


async def badge(auth: Authorized, visitor: VisitorPass) -> VisitorBadgeOut:
    if visitor.status != "checked_in":
        raise conflict()
    db = auth.ctx.db
    place = await db.execute(
        select(Campus.name, Institution.name)
        .join(Institution, Institution.id == Campus.institution_id)
        .where(Campus.id == visitor.campus_id)
    )
    campus_name, institution_name = place.one()
    host_name = await db.scalar(
        select(Person.legal_name)
        .join(RoleProfile, RoleProfile.person_id == Person.id)
        .where(RoleProfile.id == visitor.host_staff_profile_id)
    )
    await _record_read(auth, "m60.visitorBadge.opened", "visitorPass", visitor.id)
    return VisitorBadgeOut(
        pass_id=visitor.id,
        institution_name=institution_name,
        campus_name=campus_name,
        visitor_name=visitor.visitor_name,
        organisation=visitor.organisation,
        kind=visitor.kind,  # type: ignore[arg-type]
        host_name=host_name,
        badge_number=visitor.badge_number,
        valid_until=visitor.expected_to,
    )
