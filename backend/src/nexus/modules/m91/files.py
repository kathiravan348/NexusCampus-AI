"""Staff media uploads and authorized signed downloads (D126, D128)."""

import hashlib

from fastapi import Request
from sqlalchemy import select, text
from starlette.concurrency import run_in_threadpool

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.fieldcrypto import FieldCipher
from nexus.core.idempotency import HEADER, check_key, claim
from nexus.core.ids import new_id
from nexus.core.permissions import Authorized
from nexus.core.storage import ObjectStore, S3Store
from nexus.modules.m13.models import Learner
from nexus.modules.m30.service import not_found
from nexus.modules.m34.service import require_key
from nexus.modules.m91 import service
from nexus.modules.m91.models import MediaItem, Portfolio, PortfolioEntry
from nexus.modules.m91.schemas import MediaFileOut, MediaItemOut, MediaUploadIn, MediaUploadOut, parse_body
from nexus.settings import Settings


def object_store(settings: Settings) -> ObjectStore:
    return S3Store(settings)


async def _staff(auth: Authorized) -> dict[str, str]:
    rows = await auth.ctx.db.execute(
        text(
            "SELECT institution_id, id FROM role_profiles WHERE person_id = :person_id AND kind = 'staff' ORDER BY id"
        ),
        {"person_id": auth.ctx.person_id},
    )
    profiles: dict[str, str] = {}
    for institution_id, profile_id in rows:
        profiles.setdefault(institution_id, profile_id)
    if not profiles:
        raise not_found()
    return profiles


async def _claim_upload(auth: Authorized, request: Request, key: str | None) -> bytes:
    # The recorder stores the signed form. Scope its replay to the uploader even if another user supplies the key.
    supplied = check_key(require_key(key))
    scoped = hashlib.sha256(f"m91.upload\0{auth.ctx.user_id}\0{supplied}".encode()).hexdigest()
    headers = [*request.headers.raw, (HEADER.lower().encode(), scoped.encode())]
    claim_request = Request({**request.scope, "headers": headers}, request.receive)
    await claim(auth.ctx.db, claim_request, auth.ctx.tenant.tenant_id, auth.ctx.user_id)
    return await claim_request.body()


async def upload(auth: Authorized, request: Request, key: str | None, cipher: FieldCipher) -> MediaUploadOut:
    profiles = await _staff(auth)
    institution_id, profile_id = next(iter(profiles.items()))
    body = await _claim_upload(auth, request, key)
    data = parse_body(MediaUploadIn, body, "Invalid media upload field")
    db = auth.ctx.db
    if data.tagged_learner_ids:
        known = await db.scalars(
            select(Learner.id).where(Learner.id.in_(data.tagged_learner_ids), Learner.institution_id == institution_id)
        )
        if set(known) != set(data.tagged_learner_ids):
            raise _invalid("taggedLearnerIds")

    caption = await service.seal_caption(auth, cipher, data.caption)
    tenant_id = auth.ctx.tenant.tenant_id
    store = await run_in_threadpool(object_store, request.app.state.settings)
    storage_key = store.new_key(tenant_id, "m91")
    link = await run_in_threadpool(store.presign_upload, tenant_id, storage_key, data.content_type, data.size_bytes)
    item_id = new_id("med")
    values = data.model_dump()
    values["caption"] = caption
    db.add(
        MediaItem(
            id=item_id,
            tenant_id=tenant_id,
            institution_id=institution_id,
            uploaded_by_profile_id=profile_id,
            **values,
            ai_suggested_outcome_ids=[],
            status="active",
            created_at=service._now(),
            storage_key=storage_key,
            upload_state="pending",
        )
    )
    await db.flush()
    return MediaUploadOut.from_link(item_id, link)


def _invalid(path: str) -> ApiError:
    return ApiError(
        422,
        "invalid_request",
        "The request is not valid.",
        [ApiErrorDetail(path=path, message="Invalid media upload field")],
    )


def _verified_copy(store: ObjectStore, item: MediaItem, source: str) -> str:
    tenant_id = item.tenant_id
    final = None
    try:
        try:
            final = store.promote(tenant_id, source)
            stat = store.stat(tenant_id, final)
            if stat is None or (stat.size_bytes, stat.content_type) != (item.size_bytes, item.content_type):
                raise _invalid("file")
            if store.sha256(tenant_id, final) != item.sha256:
                raise _invalid("file")
        finally:
            store.delete(tenant_id, source)
    except Exception as exc:
        if final is not None:
            store.delete(tenant_id, final)
        if isinstance(exc, ApiError) and exc.status == 404:
            raise _invalid("file") from None
        raise
    return final


async def complete(auth: Authorized, item_id: str, settings: Settings, cipher: FieldCipher) -> MediaItemOut:
    profiles = await _staff(auth)
    db = auth.ctx.db
    result = (
        await db.execute(
            select(MediaItem, service.consent_state())
            .where(MediaItem.id == item_id, MediaItem.institution_id.in_(profiles), MediaItem.status != "deleted")
            .with_for_update(of=MediaItem)
        )
    ).one_or_none()
    if result is None:
        raise not_found()
    item, state = result
    source = item.storage_key
    if source is None:
        raise not_found()
    if item.upload_state == "stored":
        return await service.unseal_media(item, state, cipher)
    await service.unseal_media(item, state, cipher)

    store = await run_in_threadpool(object_store, settings)
    final = await run_in_threadpool(_verified_copy, store, item, source)
    try:
        item.storage_key, item.upload_state = final, "stored"
        await db.flush()
        consent = await db.scalar(select(service.consent_state()).select_from(MediaItem).where(MediaItem.id == item.id))
        await _audit(auth, item, "uploaded", f"kind.{item.kind}", f"size.bytes{item.size_bytes}")
        return await service.unseal_media(item, consent or "pending", cipher)
    except Exception:
        await run_in_threadpool(store.delete, item.tenant_id, final)
        raise


async def fetch(auth: Authorized, item_id: str, settings: Settings) -> MediaFileOut:
    staff = auth.grants.has(service.MEDIA)
    if not staff and not auth.grants.has(service.PORTFOLIO):
        raise ApiError(403, "forbidden", "Your role does not allow this.")
    db = auth.ctx.db
    statement = select(MediaItem).where(
        MediaItem.id == item_id,
        MediaItem.status != "deleted",
        MediaItem.upload_state == "stored",
        MediaItem.storage_key.is_not(None),
    )
    item = await db.scalar(statement if staff else statement.where(service.cleared()))
    if item is None or item.storage_key is None:
        raise not_found()
    viewer_role = "staff" if staff else await _portfolio_viewer(auth, item.id)
    store = await run_in_threadpool(object_store, settings)
    link = await run_in_threadpool(
        store.presign_fetch, item.tenant_id, item.storage_key, item.content_type, item.file_name
    )
    await _audit(auth, item, "fetched", f"viewerRole.{viewer_role}")
    return MediaFileOut.from_link(link)


async def _portfolio_viewer(auth: Authorized, item_id: str) -> str:
    viewer = await service.family_view(auth)
    own = Learner.person_id == auth.ctx.person_id
    result = await auth.ctx.db.scalar(
        select(own)
        .select_from(PortfolioEntry)
        .join(Portfolio, Portfolio.id == PortfolioEntry.portfolio_id)
        .join(Learner, Learner.id == Portfolio.learner_id)
        .where(PortfolioEntry.kind == "media", PortfolioEntry.ref_id == item_id, viewer.portfolios())
        .order_by(own.desc())
        .limit(1)
    )
    if result is None:
        raise not_found()
    return "learner" if result else "guardian"


async def _audit(auth: Authorized, item: MediaItem, action: str, *fields: str) -> None:
    await record_audit(
        auth.ctx.db,
        auth.ctx.tenant,
        AuditInput(
            action=f"m91.media.{action}",
            actor_kind="user",
            actor_id=auth.ctx.user_id,
            target_type="mediaItem",
            target_id=item.id,
            changes=changes(*fields),
        ),
    )
