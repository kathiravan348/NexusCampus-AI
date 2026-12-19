"""Private M67 placement files."""

import hashlib
from datetime import UTC, datetime
from io import BytesIO

from fastapi import Request, Response
from pydantic.alias_generators import to_camel
from sqlalchemy import select
from starlette.concurrency import run_in_threadpool

from nexus.core.errors import ApiError
from nexus.core.storage import ObjectStore, S3Store
from nexus.modules.m47.service import conflict, forbidden, not_found
from nexus.modules.m56.writes import Writer
from nexus.modules.m60.writes import invalid_field
from nexus.modules.m61.schemas import FetchOut, UploadForm, UploadOut
from nexus.modules.m67 import service
from nexus.modules.m67.models import Application, PlacementFile
from nexus.modules.m67.schemas import PlacementFileOut, UploadIn
from nexus.settings import Settings


def object_store(settings: Settings) -> ObjectStore:
    return S3Store(settings)


def _source(row: PlacementFile) -> str:
    return f"t/{row.tenant_id}/m67/{row.id}"


async def initiate(writer: Writer, data: UploadIn, request: Request) -> UploadOut:
    ctx = writer.auth.ctx
    resume = data.kind == "resume"
    if resume != (writer.permission == service.SUBMIT):
        raise forbidden()
    learner_id = writer.staff_id
    if not resume:
        application = await ctx.db.scalar(select(Application).where(Application.id == data.application_id))
        if application is None or application.status != "selected":
            raise invalid_field("applicationId")
        learner_id = application.learner_id
    store = await run_in_threadpool(object_store, request.app.state.settings)
    tenant = ctx.tenant.tenant_id
    source = store.new_key(tenant, "m67")
    final = store.new_key(tenant, "m67")
    link = await run_in_threadpool(store.presign_upload, tenant, source, data.content_type, data.size_bytes)
    row = PlacementFile(
        id=source.rsplit("/", 1)[-1],
        tenant_id=tenant,
        object_key=final,
        learner_id=learner_id,
        uploaded_by_learner_id=writer.staff_id if resume else None,
        uploaded_by_staff_profile_id=None if resume else writer.staff_id,
        uploaded_by_user_id=ctx.user_id,
        completed_at=None,
        created_at=datetime.now(UTC),
        expires_at=link.expires_at,
        **data.model_dump(),
    )
    ctx.db.add(row)
    await writer.audit("placementFile", row.id, "kind", "learnerId", "applicationId", "contentType", "sizeBytes")
    return UploadOut(file_id=row.id, upload=UploadForm(url=link.url, fields=link.fields, expires_at=link.expires_at))


def _verify(store: ObjectStore, row: PlacementFile) -> None:
    tenant = row.tenant_id
    source = _source(row)
    stat = store.stat(tenant, source)
    if stat is None:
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


async def complete(writer: Writer, row: PlacementFile, request: Request) -> PlacementFileOut:
    if (
        row.uploaded_by_user_id != writer.auth.ctx.user_id
        or (row.uploaded_by_learner_id or row.uploaded_by_staff_profile_id) != writer.staff_id
    ):
        raise not_found()
    if row.completed_at is None:
        store = await run_in_threadpool(object_store, request.app.state.settings)
        await run_in_threadpool(_verify, store, row)
        row.completed_at = datetime.now(UTC)
        await writer.audit("placementFile", row.id, *(to_camel(name) for name in PlacementFileOut.model_fields))
    return service.file_out(row)


async def link(writer: Writer, row: PlacementFile, request: Request, response: Response) -> FetchOut:
    if row.completed_at is None or (writer.permission != service.MANAGE and row.learner_id != writer.staff_id):
        raise not_found()
    store = await run_in_threadpool(object_store, request.app.state.settings)
    if await run_in_threadpool(store.stat, row.tenant_id, row.object_key) is None:
        raise not_found()
    signed = await run_in_threadpool(
        store.presign_fetch, row.tenant_id, row.object_key, row.content_type, "placement-file"
    )
    await writer.audit("placementFile", row.id)
    response.headers["Cache-Control"] = "no-store"
    return FetchOut(url=signed.url, expires_at=signed.expires_at)
