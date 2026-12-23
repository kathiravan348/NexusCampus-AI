"""M70 funds, campaigns, gifts and human decisions."""

from datetime import UTC, datetime
from uuid import uuid4

from nexus.modules.m47.service import conflict
from nexus.modules.m56.writes import Writer
from nexus.modules.m60.writes import invalid_field
from nexus.modules.m69.writes import fields, transition
from nexus.modules.m70 import service
from nexus.modules.m70.models import Alumnus, Campaign, Donation, Draft, Fund, Segment
from nexus.modules.m70.outreach_schemas import DraftDecision, DraftOut, SegmentDecision, SegmentOut
from nexus.modules.m70.schemas import (
    CampaignIn,
    CampaignOut,
    CampaignPatch,
    CampaignStatusIn,
    DonationIn,
    DonationOut,
    FundIn,
    FundOut,
    FundPatch,
)
from nexus.modules.m70.writes import apply_patch, created, merged, updated_at


async def check_fund(writer: Writer, fund_id: str | None, currency: str) -> None:
    if fund_id is not None:
        fund = await service.row_of(writer.auth, Fund, fund_id)
        if fund.currency != currency:
            raise invalid_field("currency")


async def add_fund(writer: Writer, body: FundIn) -> FundOut:
    row = Fund(
        id=f"endowment-fund-{uuid4()}",
        tenant_id=writer.auth.ctx.tenant.tenant_id,
        created_at=datetime.now(UTC),
        **body.model_dump(),
    )
    writer.auth.ctx.db.add(row)
    await created(writer, "endowmentFund", row.id, FundOut)
    return FundOut.model_validate(row, from_attributes=True)


async def patch_fund(writer: Writer, row: Fund, body: FundPatch) -> FundOut:
    apply_patch(row, body)
    await writer.audit("endowmentFund", row.id, *fields(body))
    return FundOut.model_validate(row, from_attributes=True)


async def add_campaign(writer: Writer, body: CampaignIn) -> CampaignOut:
    await check_fund(writer, body.fund_id, body.currency)
    now = datetime.now(UTC)
    row = Campaign(
        id=f"campaign-{uuid4()}",
        tenant_id=writer.auth.ctx.tenant.tenant_id,
        status="draft",
        created_at=now,
        updated_at=now,
        **body.model_dump(),
    )
    writer.auth.ctx.db.add(row)
    await created(writer, "campaign", row.id, CampaignOut)
    return CampaignOut.model_validate(row, from_attributes=True)


async def patch_campaign(writer: Writer, row: Campaign, body: CampaignPatch) -> CampaignOut:
    data = merged(CampaignIn, CampaignOut.model_validate(row, from_attributes=True), body)
    await check_fund(writer, data.fund_id, data.currency)
    apply_patch(row, body)
    row.updated_at = updated_at(row.created_at)
    await writer.audit("campaign", row.id, *fields(body))
    return CampaignOut.model_validate(row, from_attributes=True)


async def campaign_status(writer: Writer, row: Campaign, body: CampaignStatusIn) -> CampaignOut:
    transition(row.status, body.status, {"draft": ("live",), "live": ("closed",)}, unchanged=False)
    row.status = body.status
    row.updated_at = updated_at(row.created_at)
    await writer.audit("campaign", row.id, "status")
    return CampaignOut.model_validate(row, from_attributes=True)


async def record_donation(writer: Writer, body: DonationIn) -> DonationOut:
    if body.alumnus_id is not None:
        await service.row_of(writer.auth, Alumnus, body.alumnus_id)
    await check_fund(writer, body.fund_id, body.currency)
    if body.campaign_id is not None:
        campaign = await service.row_of(writer.auth, Campaign, body.campaign_id)
        if campaign.status != "live":
            raise conflict()
        if campaign.currency != body.currency:
            raise invalid_field("currency")
    row = Donation(
        id=f"donation-{uuid4()}",
        tenant_id=writer.auth.ctx.tenant.tenant_id,
        provider_reference=None,
        refunded_at=None,
        refund_entry_id=None,
        **body.model_dump(),
    )
    writer.auth.ctx.db.add(row)
    await created(writer, "donation", row.id, DonationOut)
    return DonationOut.model_validate(row, from_attributes=True)


async def refund(writer: Writer, row: Donation) -> DonationOut:
    now = datetime.now(UTC)
    if now < row.received_at:
        raise invalid_field("refundedAt")
    row.refunded_at = now
    await writer.audit("donation", row.id, "refundedAt")
    return DonationOut.model_validate(row, from_attributes=True)


async def decide_segment(writer: Writer, row: Segment, body: SegmentDecision) -> SegmentOut:
    if body.decision == "accepted":
        ids = set(await writer.auth.ctx.db.scalars(service.consenting().where(Alumnus.id.in_(row.alumnus_ids))))
        if ids != set(row.alumnus_ids):
            raise conflict()
    now = datetime.now(UTC)
    if now < row.created_at:
        raise invalid_field("decidedAt")
    row.decision = body.decision
    row.decided_at = now
    row.decided_by_staff_profile_id = writer.staff_id
    await writer.audit("donorSegment", row.id, "decision", "decidedAt", "decidedByStaffProfileId")
    return SegmentOut.model_validate(row, from_attributes=True)


async def decide_draft(writer: Writer, row: Draft, body: DraftDecision) -> DraftOut:
    now = datetime.now(UTC)
    if now < row.created_at:
        raise invalid_field("decidedAt")
    apply_patch(row, body)
    row.decided_at = now
    row.decided_by_staff_profile_id = writer.staff_id
    await writer.audit("appealDraft", row.id, *fields(body), "decidedAt", "decidedByStaffProfileId")
    return DraftOut.of(row, (0, 0))
