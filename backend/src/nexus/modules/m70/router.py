"""M70 tenant-wide list routes."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy import Text, cast, func, select
from sqlalchemy.dialects.postgresql import ARRAY

from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m47.service import read_page
from nexus.modules.m54.service import mapped_page
from nexus.modules.m61.service import audit
from nexus.modules.m69.router import filter_value
from nexus.modules.m70 import appeals, service
from nexus.modules.m70.models import Alumnus, Campaign, Donation, Draft, Event, Fund, Segment
from nexus.modules.m70.outreach_schemas import DraftOut, SegmentOut
from nexus.modules.m70.schemas import AlumnusOut, CampaignOut, DonationOut, EventOut, FundOut

router = APIRouter(prefix="/api/v1", tags=["m70"])
Read = Annotated[Authorized, Depends(require(service.READ, "M70"), scope="function")]
Giving = Annotated[Authorized, Depends(require(service.GIVING, "M70"), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]


@router.get("/alumni")
async def alumni(
    auth: Read,
    page: Paging,
    status: str | None = None,
    graduation_year: Annotated[str | None, Query(alias="graduationYear")] = None,
    consent: Annotated[str | None, Query(alias="consentToContact")] = None,
) -> Page[AlumnusOut]:
    status = filter_value(status, "status", ("active", "unsubscribed", "deceased"))
    consent = filter_value(consent, "consentToContact", ("true", "false"))
    year = filter_value(graduation_year, "graduationYear")
    stmt = select(Alumnus).order_by(Alumnus.name.collate("und-x-icu"), Alumnus.id)
    if status is not None:
        stmt = stmt.where(Alumnus.status == status)
    if consent is not None:
        stmt = stmt.where(Alumnus.consent_to_contact == (consent == "true"))
    if year is not None:
        if len(year) != 4 or not year.isascii() or not year.isdecimal() or not 1900 <= int(year) <= 2100:
            raise ApiError(
                400,
                "invalid_request",
                "The request is not valid.",
                [ApiErrorDetail(path="graduationYear", message="Invalid filter value")],
            )
        stmt = stmt.where(Alumnus.graduation_year == int(year))

    async def mapper(auth: Authorized, row: Alumnus) -> AlumnusOut:
        return service.alumnus_out(row)

    return await mapped_page(auth, stmt, page, mapper)


@router.get("/alumni-events")
async def alumni_events(
    auth: Read,
    page: Paging,
    status: str | None = None,
    mode: str | None = None,
) -> Page[EventOut]:
    stmt = select(Event).order_by(Event.starts_at.desc(), Event.id)
    status = filter_value(status, "status", ("draft", "published", "cancelled", "completed"))
    if status is not None:
        stmt = stmt.where(Event.status == status)
    mode = filter_value(mode, "mode", ("in_person", "online", "hybrid"))
    if mode is not None:
        stmt = stmt.where(Event.mode == mode)
    return await read_page(auth, stmt, EventOut, page)


@router.get("/endowment-funds")
async def endowment_funds(auth: Read, page: Paging) -> Page[FundOut]:
    stmt = select(Fund).order_by(Fund.name.collate("und-x-icu"), Fund.id)
    return await read_page(auth, stmt, FundOut, page)


@router.get("/campaigns")
async def campaigns(
    auth: Read,
    page: Paging,
    status: str | None = None,
    fund_id: Annotated[str | None, Query(alias="fundId")] = None,
) -> Page[CampaignOut]:
    stmt = select(Campaign).order_by(Campaign.starts_on.desc(), Campaign.id)
    status = filter_value(status, "status", ("draft", "live", "closed"))
    if status is not None:
        stmt = stmt.where(Campaign.status == status)
    fund_id = filter_value(fund_id, "fundId")
    if fund_id is not None:
        await service.row_of(auth, Fund, fund_id)
        stmt = stmt.where(Campaign.fund_id == fund_id)
    return await read_page(auth, stmt, CampaignOut, page)


@router.get("/donations")
async def donations(
    auth: Giving,
    page: Paging,
    method: str | None = None,
    campaign_id: Annotated[str | None, Query(alias="campaignId")] = None,
    fund_id: Annotated[str | None, Query(alias="fundId")] = None,
) -> Page[DonationOut]:
    stmt = select(Donation).order_by(Donation.received_at.desc(), Donation.id)
    method = filter_value(method, "method", ("online", "bank_transfer", "cheque", "cash"))
    if method is not None:
        stmt = stmt.where(Donation.method == method)
    campaign_id = filter_value(campaign_id, "campaignId")
    if campaign_id is not None:
        await service.row_of(auth, Campaign, campaign_id)
        stmt = stmt.where(Donation.campaign_id == campaign_id)
    fund_id = filter_value(fund_id, "fundId")
    if fund_id is not None:
        await service.row_of(auth, Fund, fund_id)
        stmt = stmt.where(Donation.fund_id == fund_id)
    result = await read_page(auth, stmt, DonationOut, page)
    await audit(auth, "m70.donation.read", "donation", None)
    return result


@router.get("/donor-segments")
async def donor_segments(
    auth: Read,
    page: Paging,
    decision: str | None = None,
) -> Page[SegmentOut]:
    stmt = select(Segment).order_by(Segment.created_at.desc(), Segment.id)
    decision = filter_value(decision, "decision", ("pending", "accepted", "dismissed"))
    if decision is not None:
        stmt = stmt.where(Segment.decision == decision)
    members = select(cast(func.array_agg(Alumnus.id), ARRAY(Text()))).where(
        Alumnus.status == "active", Alumnus.consent_to_contact.is_(True)
    )
    stmt = stmt.where(Segment.alumnus_ids.overlap(members.scalar_subquery()))
    return await mapped_page(auth, stmt, page, service.segment_out)


@router.get("/appeal-drafts")
async def appeal_drafts(
    auth: Read,
    page: Paging,
    decision: str | None = None,
    campaign_id: Annotated[str | None, Query(alias="campaignId")] = None,
) -> Page[DraftOut]:
    stmt = select(Draft).order_by(Draft.created_at.desc(), Draft.id)
    decision = filter_value(decision, "decision", ("pending", "accepted", "edited", "rejected"))
    if decision is not None:
        stmt = stmt.where(Draft.decision == decision)
    campaign_id = filter_value(campaign_id, "campaignId")
    if campaign_id is not None:
        await service.row_of(auth, Campaign, campaign_id)
        stmt = stmt.where(Draft.campaign_id == campaign_id)
    db = auth.ctx.db
    total = (await db.execute(select(func.count()).select_from(stmt.order_by(None).subquery()))).scalar_one()
    rows = list(await db.scalars(stmt.limit(page.page_size).offset(page.offset)))
    return Page.of(await appeals.with_counts(auth, rows), total, page)
