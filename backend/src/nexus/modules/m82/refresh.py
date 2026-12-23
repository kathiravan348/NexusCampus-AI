"""Copies the public trust centre from Nexus Control once a minute (D289).

The request carries no token and nothing about this installation. Without a connection to Control (no agent token,
air-gapped, or outbound reports switched off) nothing is asked; the last copy stays, with the time it was made.
"""

import logging
from datetime import datetime
from io import BytesIO
from urllib.parse import quote

import httpx2
from pydantic import ValidationError
from sqlalchemy import delete, select, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from starlette.concurrency import run_in_threadpool

from nexus.agent.health import control_endpoint, report_skip_reason
from nexus.core.public_trust import MAX_REPORT_BYTES, PublicTrust
from nexus.core.storage import ObjectStore
from nexus.modules.m48.service import object_store
from nexus.modules.m82.models import TrustCopy, TrustReport
from nexus.settings import Settings

log = logging.getLogger("nexus.m82.refresh")
PATH = "/control/api/v1/public/trust"
#: Folder of platform files in the object store; no tenant can have this id.
PLATFORM = "platform"
MAX_BODY = 4 * 1024 * 1024
_LOCK = text("SELECT pg_try_advisory_xact_lock(hashtextextended('m82:trust', 0))")


async def _fetch(client: httpx2.AsyncClient, url: str, limit: int) -> bytes | None:
    body = bytearray()
    async with client.stream("GET", url) as response:
        if response.status_code != 200:
            return None
        async for chunk in response.aiter_bytes():
            body += chunk
            if len(body) > limit:
                return None
    return bytes(body)


async def _reports(
    session: AsyncSession, client: httpx2.AsyncClient, endpoint: str, store: ObjectStore, wanted: set[str]
) -> None:
    """Keeps a copy of each report that anyone may read, and removes the others."""
    known = {row.file_id: row.storage_key for row in await session.scalars(select(TrustReport))}
    for file_id in sorted(wanted - known.keys()):
        content = await _fetch(client, f"{endpoint}/reports/{quote(file_id, safe='')}", MAX_REPORT_BYTES)
        if content is None or not content.startswith(b"%PDF-"):
            continue
        key = store.new_key(PLATFORM, "m82")
        await run_in_threadpool(store.put, PLATFORM, key, BytesIO(content), "application/pdf")
        session.add(TrustReport(file_id=file_id, storage_key=key))
    for file_id in sorted(known.keys() - wanted):
        await run_in_threadpool(store.delete, PLATFORM, known[file_id])
        await session.execute(delete(TrustReport).where(TrustReport.file_id == file_id))


async def refresh(
    sessions: async_sessionmaker[AsyncSession],
    settings: Settings,
    now: datetime,
    transport: httpx2.AsyncBaseTransport | None = None,
) -> int:
    if report_skip_reason(settings) is not None:
        return 0
    endpoint = control_endpoint(settings.control_url, PATH)
    if endpoint is None:
        return 0
    async with httpx2.AsyncClient(timeout=10, follow_redirects=False, transport=transport) as client:
        try:
            body = await _fetch(client, endpoint, MAX_BODY)
            if body is None:
                return 0
            trust = PublicTrust.model_validate_json(body)
        except httpx2.HTTPError as exc:
            log.info("trust centre not reached: %s", type(exc).__name__)
            return 0
        except ValidationError:
            log.warning("trust centre: the answer of Control is not valid; the last copy stays")
            return 0
        async with sessions() as session, session.begin():
            if not await session.scalar(_LOCK):
                return 0
            row = {"content": trust.model_dump(mode="json", by_alias=True), "fetched_at": now}
            copy = insert(TrustCopy).values(id=1, **row)
            await session.execute(copy.on_conflict_do_update(index_elements=["id"], set_=row))
            wanted = {
                item.report_file_id
                for item in trust.certifications
                if item.report_file_id is not None and item.is_open_to_all(now.date())
            }
            if wanted or await session.scalar(select(TrustReport.file_id).limit(1)) is not None:
                store = await run_in_threadpool(object_store, settings)
                try:
                    await _reports(session, client, endpoint, store, wanted)
                except httpx2.HTTPError as exc:
                    log.info("trust centre report not reached: %s", type(exc).__name__)
    return 1
