"""Portfolio ZIP creation and authorized signed fetches (D129)."""

import hashlib
import json
import logging
from contextlib import closing
from dataclasses import dataclass, field
from datetime import timedelta
from tempfile import SpooledTemporaryFile
from typing import BinaryIO, cast
from urllib.parse import quote
from zipfile import ZIP_STORED, ZipFile

from fastapi import Request
from sqlalchemy import and_, or_, select, text
from starlette.concurrency import run_in_threadpool

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.fieldcrypto import FieldCipher
from nexus.core.idempotency import HEADER, check_key, claim
from nexus.core.ids import new_id
from nexus.core.permissions import Authorized
from nexus.core.storage import ObjectStore
from nexus.modules.m13.models import Learner
from nexus.modules.m30.service import not_found
from nexus.modules.m34.service import require_key
from nexus.modules.m91 import files, service
from nexus.modules.m91.models import MediaItem, Portfolio, PortfolioEntry, PortfolioExport
from nexus.modules.m91.schemas import MediaFileOut, PortfolioExportIn, PortfolioExportOut, parse_body
from nexus.settings import Settings

_MAX_FILES = 200
_MAX_MEDIA_BYTES = 500_000_000
_SPOOL_BYTES = 16 * 1024 * 1024
_CHUNK_BYTES = 64 * 1024
_ZIP_TYPE = "application/zip"
_EXTENSIONS = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "video/mp4": "mp4",
    "video/webm": "webm",
    "audio/mpeg": "mp3",
    "audio/mp4": "m4a",
    "audio/webm": "webm",
    "application/pdf": "pdf",
}
_LOG = logging.getLogger(__name__)


@dataclass(frozen=True)
class _ArchiveFile:
    path: str
    storage_key: str = field(repr=False)
    size_bytes: int


async def _profile(auth: Authorized, view: service.View, learner_id: str) -> str:
    learner = await auth.ctx.db.get(Learner, learner_id)
    if learner is None:
        raise not_found()
    role = "staff" if view.staff else "learner" if learner.person_id == auth.ctx.person_id else "guardian"
    profile: str | None = await auth.ctx.db.scalar(
        text(
            "SELECT id FROM role_profiles WHERE person_id = :person_id AND institution_id = :institution_id "
            "AND kind = :kind ORDER BY id LIMIT 1"
        ),
        {"person_id": auth.ctx.person_id, "institution_id": learner.institution_id, "kind": role},
    )
    if profile is None:
        raise not_found()
    return profile


async def _input(auth: Authorized, request: Request, key: str | None) -> PortfolioExportIn:
    supplied = check_key(require_key(key))
    scoped = hashlib.sha256(f"m91.export\0{auth.ctx.user_id}\0{supplied}".encode()).hexdigest()
    headers = [*request.headers.raw, (HEADER.lower().encode(), scoped.encode())]
    claim_request = Request({**request.scope, "headers": headers}, request.receive)
    await claim(auth.ctx.db, claim_request, auth.ctx.tenant.tenant_id, auth.ctx.user_id)
    return parse_body(PortfolioExportIn, await claim_request.body(), "Invalid portfolio export field")


async def _archive_entries(
    auth: Authorized, portfolio: Portfolio, cipher: FieldCipher
) -> tuple[list[dict[str, object]], list[_ArchiveFile]]:
    # The entries endpoint exposes more media to staff. ZIPs always require cleared, stored bytes and the
    # portfolio learner as the only tag, so every included media entry is visible through the entries endpoint.
    rows = await auth.ctx.db.execute(
        select(PortfolioEntry, MediaItem.storage_key, MediaItem.content_type, MediaItem.size_bytes)
        .outerjoin(MediaItem, and_(PortfolioEntry.kind == "media", MediaItem.id == PortfolioEntry.ref_id))
        .where(
            PortfolioEntry.portfolio_id == portfolio.id,
            or_(
                PortfolioEntry.kind != "media",
                and_(
                    service.cleared(),
                    MediaItem.status != "deleted",
                    MediaItem.storage_key.is_not(None),
                    MediaItem.tagged_learner_ids == [portfolio.learner_id],
                ),
            ),
        )
        .order_by(PortfolioEntry.id)
    )
    manifest: list[dict[str, object]] = []
    media: list[_ArchiveFile] = []
    total_bytes = 0
    for entry, key, content_type, size in rows:
        data = (await service.unseal_entry(entry, cipher)).model_dump(mode="json", by_alias=True)
        if key is not None:
            total_bytes += size
            if len(media) == _MAX_FILES or total_bytes > _MAX_MEDIA_BYTES:
                raise ApiError(
                    422,
                    "invalid_request",
                    "The request is not valid.",
                    [ApiErrorDetail(path="portfolio", message="The portfolio exceeds the ZIP media limits")],
                )
            path = f"media/{quote(entry.id, safe='')}.{_EXTENSIONS.get(content_type, 'bin')}"
            media.append(_ArchiveFile(path, key, size))
            data["file"] = path
        manifest.append(data)
    return manifest, media


def _write_media(archive: ZipFile, store: ObjectStore, tenant_id: str, media: _ArchiveFile) -> None:
    remaining = media.size_bytes
    with closing(store.open_read(tenant_id, media.storage_key)) as source, archive.open(media.path, "w") as target:
        while chunk := source.read(min(_CHUNK_BYTES, remaining + 1)):
            remaining -= len(chunk)
            if remaining < 0:
                raise OSError("Media size does not match the stored metadata")
            target.write(chunk)
        if remaining:
            raise OSError("Media size does not match the stored metadata")


def _discard(store: ObjectStore, tenant_id: str, key: str) -> None:
    try:
        store.delete(tenant_id, key)
    except Exception:
        _LOG.warning("Could not discard a portfolio export object")


def _produce(
    settings: Settings, tenant_id: str, manifest: list[dict[str, object]], media: list[_ArchiveFile]
) -> tuple[ObjectStore, str, int] | None:
    store: ObjectStore | None = None
    key = None
    try:
        store = files.object_store(settings)
        key = store.new_key(tenant_id, "m91")
        with SpooledTemporaryFile(max_size=_SPOOL_BYTES, mode="w+b") as spool:
            with ZipFile(spool, "w", compression=ZIP_STORED) as archive:
                for item in media:
                    _write_media(archive, store, tenant_id, item)
                with archive.open("manifest.json", "w") as manifest_file:
                    for chunk in json.JSONEncoder(ensure_ascii=False).iterencode(manifest):
                        manifest_file.write(chunk.encode("utf-8"))
            size = spool.tell()
            spool.seek(0)
            store.put(tenant_id, key, cast(BinaryIO, spool), _ZIP_TYPE)
        return store, key, size
    except Exception:
        if store is not None and key is not None:
            _discard(store, tenant_id, key)
        return None


async def create(
    auth: Authorized, portfolio_id: str, request: Request, key: str | None, cipher: FieldCipher
) -> PortfolioExportOut:
    view = await service.view(auth)
    portfolio = await service._portfolio(auth, view, portfolio_id)
    profile_id = await _profile(auth, view, portfolio.learner_id)
    data = await _input(auth, request, key)
    row = PortfolioExport(
        id=new_id("pex"),
        tenant_id=portfolio.tenant_id,
        portfolio_id=portfolio.id,
        format=data.format,
        requested_by_profile_id=profile_id,
        requested_at=service._now(),
        other_learners_excluded=True,
        status="queued",
    )
    uploaded = None
    entry_count = size = 0
    if data.format == "zip":
        manifest, media = await _archive_entries(auth, portfolio, cipher)
        entry_count = len(manifest)
        uploaded = await run_in_threadpool(_produce, request.app.state.settings, row.tenant_id, manifest, media)
        if uploaded is None:
            row.status = "failed"
        else:
            _, row.storage_key, size = uploaded
            row.status = "ready"
            row.ready_at = service._now()
            row.expires_at = row.ready_at + timedelta(days=7)

    try:
        auth.ctx.db.add(row)
        await auth.ctx.db.flush()
        await _audit(
            auth, row, "exported", f"format.{row.format}", f"entryCount.items{entry_count}", f"size.bytes{size}"
        )
        return PortfolioExportOut.model_validate(row, from_attributes=True)
    except Exception:
        if uploaded is not None:
            store, storage_key, _ = uploaded
            await run_in_threadpool(_discard, store, row.tenant_id, storage_key)
        raise


async def fetch(auth: Authorized, export_id: str, settings: Settings) -> MediaFileOut:
    view = await service.view(auth)
    result = (
        await auth.ctx.db.execute(
            select(PortfolioExport, Learner.person_id)
            .join(Portfolio, Portfolio.id == PortfolioExport.portfolio_id)
            .join(Learner, Learner.id == Portfolio.learner_id)
            .where(
                PortfolioExport.id == export_id,
                view.portfolios(),
                PortfolioExport.status == "ready",
                PortfolioExport.expires_at > service._now(),
                PortfolioExport.storage_key.is_not(None),
            )
        )
    ).one_or_none()
    if result is None:
        raise not_found()
    row, person_id = result
    assert row.storage_key is not None
    store = await run_in_threadpool(files.object_store, settings)
    link = await run_in_threadpool(
        store.presign_fetch, row.tenant_id, row.storage_key, _ZIP_TYPE, f"portfolio-{row.id}.zip"
    )
    role = "staff" if view.staff else "learner" if person_id == auth.ctx.person_id else "guardian"
    await _audit(auth, row, "exportFetched", f"viewerRole.{role}")
    return MediaFileOut.from_link(link)


async def _audit(auth: Authorized, row: PortfolioExport, action: str, *fields: str) -> None:
    await record_audit(
        auth.ctx.db,
        auth.ctx.tenant,
        AuditInput(
            action=f"m91.portfolio.{action}",
            actor_kind="user",
            actor_id=auth.ctx.user_id,
            target_type="portfolioExport",
            target_id=row.id,
            changes=changes(*fields),
        ),
    )
