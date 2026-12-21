"""Signed uploads and fetches for restricted PIA documents."""

import hashlib
from io import BytesIO

from fastapi import Request, Response
from sqlalchemy import select
from starlette.concurrency import run_in_threadpool

from nexus.core.errors import ApiError
from nexus.core.storage import ObjectStore, S3Store
from nexus.modules.m47.service import conflict, not_found
from nexus.modules.m60.writes import invalid_field
from nexus.modules.m61.schemas import FetchOut, UploadForm, UploadOut
from nexus.modules.m62 import service
from nexus.modules.m62.models import WellbeingFile
from nexus.modules.m62.schemas import WellbeingFileOut, WellbeingFileUploadIn
from nexus.modules.m62.writes import Writer
from nexus.settings import Settings


def object_store(settings: Settings) -> ObjectStore:
    return S3Store(settings)


def _source(row: WellbeingFile) -> str:
    return f"t/{row.tenant_id}/m62/{row.id}"


async def initiate(writer: Writer, data: WellbeingFileUploadIn, request: Request) -> UploadOut:
    ctx = writer.auth.ctx
    store = await run_in_threadpool(object_store, request.app.state.settings)
    tenant = ctx.tenant.tenant_id
    source = store.new_key(tenant, "m62")
    final = store.new_key(tenant, "m62")
    row = WellbeingFile(
        id=source.rsplit("/", 1)[-1],
        tenant_id=tenant,
        object_key=final,
        uploaded_by_staff_profile_id=writer.staff_id,
        completed_at=None,
        **data.model_dump(),
    )
    link = await run_in_threadpool(store.presign_upload, tenant, source, data.content_type, data.size_bytes)
    ctx.db.add(row)
    await writer.audit("wellbeingFile", row.id, "purpose", "content_type", "size_bytes")
    return UploadOut(file_id=row.id, upload=UploadForm(url=link.url, fields=link.fields, expires_at=link.expires_at))


def _verify(store: ObjectStore, row: WellbeingFile) -> None:
    tenant = row.tenant_id
    source = _source(row)
    stat = store.stat(tenant, source)
    if stat is None:
        # A previous attempt may have verified and copied the object before its DB transaction failed.
        final = store.stat(tenant, row.object_key)
        if (
            final is not None
            and (final.size_bytes, final.content_type) == (row.size_bytes, row.content_type)
            and store.sha256(tenant, row.object_key) == row.sha256
        ):
            return
        raise conflict()
    paths = []
    if stat.size_bytes != row.size_bytes:
        paths.append("sizeBytes")
    if stat.content_type != row.content_type:
        paths.append("contentType")
    # Copy exactly the verified bytes to a private key never exposed by the upload form.
    try:
        with store.open_read(tenant, source) as stream:
            content = stream.read(row.size_bytes + 1)
    except ApiError as exc:
        if exc.status == 404:
            raise conflict() from None
        raise
    if len(content) != row.size_bytes and "sizeBytes" not in paths:
        paths.append("sizeBytes")
    if hashlib.sha256(content).hexdigest() != row.sha256:
        paths.append("sha256")
    if paths:
        store.delete(tenant, source)
        raise invalid_field(*paths)
    store.put(tenant, row.object_key, BytesIO(content), row.content_type)
    store.delete(tenant, source)


async def complete(writer: Writer, row: WellbeingFile, request: Request) -> WellbeingFileOut:
    store = await run_in_threadpool(object_store, request.app.state.settings)
    if row.completed_at is not None:
        if await run_in_threadpool(store.stat, row.tenant_id, row.object_key) is None:
            raise not_found()
        return WellbeingFileOut.model_validate(row, from_attributes=True)
    await run_in_threadpool(_verify, store, row)
    row.completed_at = service.now()
    await writer.audit("wellbeingFile", row.id, *WellbeingFileOut.model_fields.keys())
    return WellbeingFileOut.model_validate(row, from_attributes=True)


async def link(writer: Writer, row: WellbeingFile, request: Request, response: Response) -> FetchOut:
    auth = writer.auth
    if row.completed_at is None:
        raise not_found()
    store = await run_in_threadpool(object_store, request.app.state.settings)
    if await run_in_threadpool(store.stat, row.tenant_id, row.object_key) is None:
        raise not_found()
    signed = await run_in_threadpool(store.presign_fetch, row.tenant_id, row.object_key, row.content_type, "pia-file")
    await service.audit(auth, service.AUDIT_READ, "wellbeingFile", row.id)
    response.headers["Cache-Control"] = "no-store"
    return FetchOut(url=signed.url, expires_at=signed.expires_at)


async def own_file(writer: Writer, row_id: str, *, lock: bool = False) -> WellbeingFile:
    if "\x00" in row_id:
        raise not_found()
    ctx = writer.auth.ctx
    stmt = select(WellbeingFile).where(WellbeingFile.id == row_id, WellbeingFile.tenant_id == ctx.tenant.tenant_id)
    if lock:
        stmt = stmt.with_for_update()
    row = await ctx.db.scalar(stmt)
    if row is None:
        raise not_found()
    return row


async def check_pia_file(writer: Writer, file_id: str | None, settings: Settings) -> None:
    if file_id is None:
        return
    ctx = writer.auth.ctx
    row = await ctx.db.scalar(
        select(WellbeingFile).where(
            WellbeingFile.id == file_id,
            WellbeingFile.tenant_id == ctx.tenant.tenant_id,
            WellbeingFile.purpose == "pia",
            WellbeingFile.completed_at.is_not(None),
        )
    )
    if row is None:
        raise invalid_field("piaFileId")
    store = await run_in_threadpool(object_store, settings)
    if await run_in_threadpool(store.stat, row.tenant_id, row.object_key) is None:
        raise invalid_field("piaFileId")
