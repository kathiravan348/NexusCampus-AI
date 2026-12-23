"""M82 routes. The public ones need no sign-in and hold no tenant data; the residency report is the viewer's own
tenant's, and no route takes a tenant id (D216 rule 10, D240).
"""

from collections.abc import AsyncIterator
from datetime import UTC, datetime
from typing import Annotated, get_args

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.concurrency import run_in_threadpool

from nexus.core import db
from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.core.public_trust import (
    Certification,
    IncidentState,
    PublicTrust,
    ServiceStatus,
    StatusIncident,
    SubProcessor,
)
from nexus.modules.m48.service import object_store
from nexus.modules.m82.models import TrustCopy, TrustReport
from nexus.modules.m82.refresh import PLATFORM
from nexus.modules.m82.schemas import FileLinkOut, ResidencyReportOut
from nexus.modules.online import filter_value, not_found

router = APIRouter(prefix="/api/v1/trust", tags=["m82"])
Reader = Annotated[Authorized, Depends(require("m82.residency.read", "M82"), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]


async def _session(response: Response) -> AsyncIterator[AsyncSession]:
    response.headers["Cache-Control"] = "public, max-age=30"
    async with db.sessionmaker()() as session:
        yield session


Public = Annotated[AsyncSession, Depends(_session)]


async def _copy(session: AsyncSession) -> PublicTrust | None:
    content = await session.scalar(select(TrustCopy.content).where(TrustCopy.id == 1))
    return None if content is None else PublicTrust.model_validate(content)


def _page[Item](items: list[Item], page: PageQuery) -> Page[Item]:
    return Page.of(items[page.offset : page.offset + page.page_size], len(items), page)


@router.get("/status")
async def status(session: Public) -> ServiceStatus:
    """The state at the last contact with Nexus Control; `generatedAt` says when that was."""
    trust = await _copy(session)
    if trust is None:
        raise not_found()
    return trust.status


@router.get("/incidents")
async def incidents(session: Public, page: Paging, status: str | None = None) -> Page[StatusIncident]:
    wanted = filter_value(status, "status", get_args(IncidentState))
    trust = await _copy(session)
    rows = [] if trust is None else trust.incidents
    return _page([row for row in rows if wanted is None or row.status == wanted], page)


@router.get("/certifications")
async def certifications(session: Public, page: Paging) -> Page[Certification]:
    trust = await _copy(session)
    return _page([] if trust is None else trust.certifications, page)


@router.get("/certifications/{row_id}/report")
async def report(session: Public, request: Request, response: Response, row_id: str) -> FileLinkOut:
    """A five-minute link to a public report of a valid certificate; every other one looks missing (D269)."""
    response.headers["Cache-Control"] = "no-store"
    trust = await _copy(session)
    row = None if trust is None else next((item for item in trust.certifications if item.id == row_id), None)
    if row is None or row.report_file_id is None or not row.is_open_to_all(datetime.now(UTC).date()):
        raise not_found()
    key = await session.scalar(select(TrustReport.storage_key).where(TrustReport.file_id == row.report_file_id))
    if key is None:
        raise not_found()
    store = await run_in_threadpool(object_store, request.app.state.settings)
    link = await run_in_threadpool(store.presign_fetch, PLATFORM, key, "application/pdf", f"{row.name}.pdf")
    return FileLinkOut(url=link.url, expires_at=link.expires_at)


@router.get("/sub-processors")
async def sub_processors(session: Public, page: Paging) -> Page[SubProcessor]:
    trust = await _copy(session)
    return _page([] if trust is None else trust.sub_processors, page)


@router.get("/residency-report")
async def residency_report(auth: Reader, request: Request) -> ResidencyReportOut:
    """Where this tenant's data is, as the operator of the installation states it. Not stated: no report."""
    stores = request.app.state.settings.residency_stores
    if not stores:
        raise not_found()
    session = auth.ctx.db
    home = await session.scalar(text("SELECT region FROM tenants WHERE id = :t"), {"t": auth.ctx.tenant.tenant_id})
    now = datetime.now(UTC).replace(microsecond=0)
    trust = await _copy(session)
    used = [
        row.id
        for row in ([] if trust is None else trust.sub_processors)
        if home in row.regions and row.since <= now.date() and (row.until is None or row.until > now.date())
    ]
    return ResidencyReportOut(
        tenant_id=auth.ctx.tenant.tenant_id,
        home_region=home,
        generated_at=now,
        stores=stores,
        outside_home_region=any(store.region != home for store in stores),
        sub_processor_ids=used[:100],
        report_file_id=None,
    )
