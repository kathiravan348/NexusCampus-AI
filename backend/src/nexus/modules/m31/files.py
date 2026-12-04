"""Content asset uploads and signed downloads (D126, D128)."""

import hashlib
from datetime import datetime

from fastapi import Request
from pydantic import Field
from sqlalchemy import select
from starlette.concurrency import run_in_threadpool

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.errors import ApiError
from nexus.core.idempotency import HEADER, check_key, claim
from nexus.core.ids import new_id
from nexus.core.permissions import Authorized
from nexus.core.schemas import Contract
from nexus.core.storage import ObjectStore, S3Store
from nexus.modules.m31 import service
from nexus.modules.m31.models import ContentAsset
from nexus.modules.m31.schemas import (
    ContentAssetOut,
    Id,
    invalid_fields,
    parse_asset_upload,
)
from nexus.settings import Settings


class ContentAssetFileOut(Contract):
    url: str = Field(repr=False)
    expires_at: datetime


class SignedAssetUploadOut(ContentAssetFileOut):
    fields: dict[str, str] = Field(repr=False)


class ContentAssetUploadOut(Contract):
    content_asset_id: Id
    upload: SignedAssetUploadOut


async def _claim_upload(auth: Authorized, request: Request, key: str | None) -> bytes:
    # A recorded response contains a signed form. Only its uploader can replay it.
    supplied = check_key(key or "")
    scoped = hashlib.sha256(f"m31.upload\0{auth.ctx.user_id}\0{supplied}".encode()).hexdigest()
    name = HEADER.lower().encode()
    headers = [(header, value) for header, value in request.headers.raw if header.lower() != name]
    headers.append((name, scoped.encode()))
    state = request.scope.setdefault("state", {})
    claim_request = Request({**request.scope, "headers": headers, "state": state}, request.receive)
    await claim(auth.ctx.db, claim_request, auth.ctx.tenant.tenant_id, auth.ctx.user_id)
    return await claim_request.body()


async def upload(auth: Authorized, request: Request, key: str | None) -> ContentAssetUploadOut:
    data = parse_asset_upload(await _claim_upload(auth, request, key))
    tenant_id = auth.ctx.tenant.tenant_id
    store = await run_in_threadpool(S3Store, request.app.state.settings)
    storage_key = store.new_key(tenant_id, "m31")
    link = await run_in_threadpool(store.presign_upload, tenant_id, storage_key, data.content_type, data.size_bytes)
    asset = ContentAsset(
        id=new_id("cas"),
        tenant_id=tenant_id,
        **data.model_dump(),
        storage_key=storage_key,
        upload_state="pending",
    )
    auth.ctx.db.add(asset)
    await auth.ctx.db.flush()
    return ContentAssetUploadOut(
        content_asset_id=asset.id,
        upload=SignedAssetUploadOut(url=link.url, fields=link.fields, expires_at=link.expires_at),
    )


def _verified_copy(store: ObjectStore, asset: ContentAsset, source: str) -> str:
    tenant_id = asset.tenant_id
    final = None
    try:
        try:
            final = store.promote(tenant_id, source)
            stat = store.stat(tenant_id, final)
            if stat is None or (stat.size_bytes, stat.content_type) != (asset.size_bytes, asset.content_type):
                raise invalid_fields(["file"])
            if store.sha256(tenant_id, final) != asset.sha256:
                raise invalid_fields(["file"])
        finally:
            store.delete(tenant_id, source)
    except Exception as exc:
        if final is not None:
            store.delete(tenant_id, final)
        if isinstance(exc, ApiError) and exc.status == 404:
            raise invalid_fields(["file"]) from None
        raise
    return final


def _file_key(asset: ContentAsset) -> str:
    if asset.storage_key is None or not asset.storage_key.startswith(f"t/{asset.tenant_id}/m31/"):
        raise service._not_found()
    return asset.storage_key


async def complete(auth: Authorized, asset_id: str, settings: Settings) -> ContentAssetOut:
    db = auth.ctx.db
    asset = await db.scalar(select(ContentAsset).where(ContentAsset.id == asset_id).with_for_update())
    if asset is None:
        raise service._not_found()
    source = _file_key(asset)
    if asset.upload_state == "stored":
        return ContentAssetOut.model_validate(asset, from_attributes=True)

    store = await run_in_threadpool(S3Store, settings)
    final = await run_in_threadpool(_verified_copy, store, asset, source)
    try:
        asset.storage_key, asset.upload_state = final, "stored"
        await db.flush()
        await _audit(auth, asset, "uploaded", f"kind.{asset.kind}", f"size.bytes{asset.size_bytes}")
        return ContentAssetOut.model_validate(asset, from_attributes=True)
    except Exception:
        await run_in_threadpool(store.delete, asset.tenant_id, final)
        raise


async def fetch(auth: Authorized, asset_id: str, settings: Settings) -> ContentAssetFileOut:
    statement = await service.visible_assets(auth)
    asset = await auth.ctx.db.scalar(statement.where(ContentAsset.id == asset_id))
    if asset is None:
        raise service._not_found()
    key = _file_key(asset)
    store = await run_in_threadpool(S3Store, settings)
    link = await run_in_threadpool(store.presign_fetch, asset.tenant_id, key, asset.content_type, asset.file_name)
    await _audit(auth, asset, "fetched")
    return ContentAssetFileOut(url=link.url, expires_at=link.expires_at)


async def _audit(auth: Authorized, asset: ContentAsset, action: str, *fields: str) -> None:
    await record_audit(
        auth.ctx.db,
        auth.ctx.tenant,
        AuditInput(
            action=f"m31.contentAsset.{action}",
            actor_kind="user",
            actor_id=auth.ctx.user_id,
            target_type="contentAsset",
            target_id=asset.id,
            changes=changes(*fields),
        ),
    )
