"""Private M69 international files."""

import hashlib
from datetime import UTC, datetime
from io import BytesIO
from uuid import uuid4

from fastapi import Request, Response
from pydantic.alias_generators import to_camel
from sqlalchemy import any_, literal, select
from starlette.concurrency import run_in_threadpool

from nexus.core.errors import ApiError
from nexus.core.storage import ObjectStore, S3Store
from nexus.modules.m13.models import Learner
from nexus.modules.m15.models import Subject
from nexus.modules.m47.service import conflict, forbidden, not_found
from nexus.modules.m56.writes import Writer
from nexus.modules.m60.writes import invalid_field
from nexus.modules.m61.schemas import FetchOut, UploadForm, UploadOut
from nexus.modules.m69 import service
from nexus.modules.m69.models import Enrolment, InternationalFile, Profile, Transfer, Visa
from nexus.modules.m69.schemas import FileOut, TransferIn, TransferOut, UploadIn
from nexus.settings import Settings


def object_store(settings: Settings) -> ObjectStore:
    return S3Store(settings)


def _source(row: InternationalFile) -> str:
    return f"t/{row.tenant_id}/m69/{row.id}"


async def initiate(writer: Writer, data: UploadIn, request: Request) -> UploadOut:
    ctx = writer.auth.ctx
    if "\x00" in data.learner_id or not await ctx.db.scalar(select(Learner.id).where(Learner.id == data.learner_id)):
        raise invalid_field("learnerId")
    store = await run_in_threadpool(object_store, request.app.state.settings)
    tenant = ctx.tenant.tenant_id
    source = store.new_key(tenant, "m69")
    final = store.new_key(tenant, "m69")
    link = await run_in_threadpool(store.presign_upload, tenant, source, data.content_type, data.size_bytes)
    row = InternationalFile(
        id=source.rsplit("/", 1)[-1],
        tenant_id=tenant,
        object_key=final,
        uploaded_by_staff_profile_id=writer.staff_id,
        uploaded_by_user_id=ctx.user_id,
        completed_at=None,
        created_at=datetime.now(UTC),
        expires_at=link.expires_at,
        **data.model_dump(),
    )
    ctx.db.add(row)
    await writer.audit("internationalFile", row.id, "purpose", "learnerId", "contentType", "sizeBytes")
    return UploadOut(file_id=row.id, upload=UploadForm(url=link.url, fields=link.fields, expires_at=link.expires_at))


def _verify(store: ObjectStore, row: InternationalFile) -> None:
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


async def complete(writer: Writer, row: InternationalFile, request: Request) -> FileOut:
    if row.completed_at is None:
        store = await run_in_threadpool(object_store, request.app.state.settings)
        await run_in_threadpool(_verify, store, row)
        row.completed_at = datetime.now(UTC)
        await writer.audit("internationalFile", row.id, *(to_camel(name) for name in FileOut.model_fields))
    return FileOut.model_validate(row, from_attributes=True)


async def link(writer: Writer, row: InternationalFile, request: Request, response: Response) -> FetchOut:
    if row.completed_at is None:
        raise not_found()
    store = await run_in_threadpool(object_store, request.app.state.settings)
    if await run_in_threadpool(store.stat, row.tenant_id, row.object_key) is None:
        raise not_found()
    permission = service.READ if await referenced(writer, row.id) else service.MANAGE
    if not writer.auth.grants.has(permission):
        raise forbidden()
    writer = Writer(writer.auth, permission, writer.staff_id)
    signed = await run_in_threadpool(
        store.presign_fetch, row.tenant_id, row.object_key, row.content_type, "international-file"
    )
    await writer.audit("internationalFile", row.id)
    response.headers["Cache-Control"] = "no-store"
    return FetchOut(url=signed.url, expires_at=signed.expires_at)


async def referenced(writer: Writer, file_id: str) -> bool:
    db = writer.auth.ctx.db
    for stmt in (
        select(Profile.id).where(literal(file_id) == any_(Profile.passport_file_ids)),
        select(Visa.id).where(literal(file_id) == any_(Visa.file_ids)),
        select(Transfer.id).where(literal(file_id) == any_(Transfer.evidence_file_ids)),
    ):
        if await db.scalar(stmt.limit(1)):
            return True
    return False


async def check_ids(
    writer: Writer, learner_id: str, old: list[str], next_ids: list[str] | None, purpose: str, path: str
) -> None:
    ids = next_ids or []
    if len(set(ids)) != len(ids):
        raise invalid_field(path)
    for file_id in ids:
        if file_id in old:
            continue
        row = await writer.auth.ctx.db.scalar(select(InternationalFile).where(InternationalFile.id == file_id))
        if (
            row is None
            or row.completed_at is None
            or row.learner_id != learner_id
            or row.purpose != purpose
            or await referenced(writer, file_id)
        ):
            raise invalid_field(path)


async def request_transfer(writer: Writer, body: TransferIn, request: Request) -> TransferOut:
    auth = writer.auth
    await service.row_of(auth, Learner, body.learner_id)
    if body.exchange_enrolment_id is not None:
        enrolment = await service.row_of(auth, Enrolment, body.exchange_enrolment_id)
        if enrolment.learner_id != body.learner_id:
            raise not_found()
    if body.mapped_course_id is not None:
        await service.row_of(auth, Subject, body.mapped_course_id)
    await check_ids(writer, body.learner_id, [], body.evidence_file_ids, "transfer_evidence", "evidenceFileIds")
    row = Transfer(
        id=f"credit-transfer-{uuid4()}",
        tenant_id=auth.ctx.tenant.tenant_id,
        status="requested",
        granted_credits=None,
        reason=None,
        decided_at=None,
        decided_by_staff_profile_id=None,
        created_at=datetime.now(UTC),
        **body.model_dump(),
    )
    auth.ctx.db.add(row)
    await writer.audit("creditTransfer", row.id, *(to_camel(name) for name in TransferIn.model_fields))
    return await service.transfer_out(row, request.app.state.field_cipher)
