"""Private M66 consent scans."""

import hashlib
from datetime import UTC, datetime
from io import BytesIO

from fastapi import Request, Response
from pydantic.alias_generators import to_camel
from sqlalchemy import select
from starlette.concurrency import run_in_threadpool

from nexus.core.errors import ApiError
from nexus.core.storage import ObjectStore, S3Store
from nexus.modules.m47.service import conflict, not_found
from nexus.modules.m56.writes import Writer
from nexus.modules.m60.writes import invalid_field
from nexus.modules.m61.schemas import FetchOut, UploadForm, UploadOut
from nexus.modules.m66.models import Trip, TripConsentFile, TripLearner
from nexus.modules.m66.schemas import TripConsentFileOut, UploadIn
from nexus.modules.m66.service import managed
from nexus.settings import Settings


def object_store(settings: Settings) -> ObjectStore:
    return S3Store(settings)


def _source(row: TripConsentFile) -> str:
    return f"t/{row.tenant_id}/m66/{row.id}"


async def initiate(writer: Writer, data: UploadIn, request: Request) -> UploadOut:
    ctx = writer.auth.ctx
    here = managed(writer.auth)
    if await ctx.db.scalar(select(Trip.id).where(Trip.id == data.trip_id, Trip.id.in_(here)).with_for_update()) is None:
        raise invalid_field("tripId")
    if (
        await ctx.db.scalar(
            select(TripLearner.learner_id).where(
                TripLearner.trip_id == data.trip_id, TripLearner.learner_id == data.learner_id
            )
        )
        is None
    ):
        raise invalid_field("learnerId")
    store = await run_in_threadpool(object_store, request.app.state.settings)
    tenant = ctx.tenant.tenant_id
    source = store.new_key(tenant, "m66")
    final = store.new_key(tenant, "m66")
    link = await run_in_threadpool(store.presign_upload, tenant, source, data.content_type, data.size_bytes)
    row = TripConsentFile(
        id=source.rsplit("/", 1)[-1],
        tenant_id=tenant,
        object_key=final,
        uploaded_by_staff_profile_id=writer.staff_id,
        completed_at=None,
        created_at=datetime.now(UTC),
        expires_at=link.expires_at,
        **data.model_dump(),
    )
    ctx.db.add(row)
    await writer.audit("tripConsentFile", row.id, "tripId", "learnerId", "contentType", "sizeBytes")
    return UploadOut(file_id=row.id, upload=UploadForm(url=link.url, fields=link.fields, expires_at=link.expires_at))


def _verify(store: ObjectStore, row: TripConsentFile) -> None:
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


async def complete(writer: Writer, row: TripConsentFile, request: Request) -> TripConsentFileOut:
    store = await run_in_threadpool(object_store, request.app.state.settings)
    if row.completed_at is not None:
        return TripConsentFileOut.model_validate(row, from_attributes=True)
    await run_in_threadpool(_verify, store, row)
    row.completed_at = datetime.now(UTC)
    await writer.audit("tripConsentFile", row.id, *(to_camel(name) for name in TripConsentFileOut.model_fields))
    return TripConsentFileOut.model_validate(row, from_attributes=True)


async def link(writer: Writer, row: TripConsentFile, request: Request, response: Response) -> FetchOut:
    if row.completed_at is None:
        raise not_found()
    store = await run_in_threadpool(object_store, request.app.state.settings)
    if await run_in_threadpool(store.stat, row.tenant_id, row.object_key) is None:
        raise not_found()
    signed = await run_in_threadpool(
        store.presign_fetch, row.tenant_id, row.object_key, row.content_type, "trip-consent-file"
    )
    await writer.audit("tripConsentFile", row.id)
    response.headers["Cache-Control"] = "no-store"
    return FetchOut(url=signed.url, expires_at=signed.expires_at)
