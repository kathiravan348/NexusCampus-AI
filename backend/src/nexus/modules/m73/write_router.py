"""M73 changes (NEX-763, 773, 774; D259 to D261): AI comparisons, shared catalogue, group settings, royalties."""

from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy import select

from nexus.core.ids import new_id
from nexus.core.validation import is_locale
from nexus.modules.m01.models import Institution
from nexus.modules.m73.models import (
    Adoption,
    Agreement,
    CatalogueItem,
    Comparison,
    GroupSetting,
    SettingOverride,
    Statement,
)
from nexus.modules.m73.router import CATALOGUE, FRANCHISE, SETTINGS
from nexus.modules.m73.schemas import (
    AdoptionIn,
    AdoptionOut,
    CatalogueItemOut,
    CatalogueStatusIn,
    ComparisonDecisionIn,
    ComparisonOut,
    CorrectionIn,
    GroupSettingIn,
    GroupSettingOut,
    SettingOverrideIn,
    SettingOverrideOut,
    StatementOut,
)
from nexus.modules.online import Writer, all_fields, conflict, invalid_field, online_writer, out, own_row, parse

router = APIRouter(prefix="/api/v1", tags=["m73"])
Compare = Annotated[Writer, Depends(online_writer("M73", "m73.comparison.decide"), scope="function")]
Catalogue = Annotated[Writer, Depends(online_writer("M73", CATALOGUE), scope="function")]
Settings = Annotated[Writer, Depends(online_writer("M73", SETTINGS), scope="function")]
Franchise = Annotated[Writer, Depends(online_writer("M73", FRANCHISE), scope="function")]

# The settings people may change today, each with its own limit. Any other key is refused (D260).
NUMBERS = {"attendance.late_after_minutes": 120, "fees.reminder_days": 60}


def check_value(key: str, value: str | int) -> None:
    if key in NUMBERS:
        valid = isinstance(value, int) and 0 <= value <= NUMBERS[key]
    else:
        valid = key == "brand.primary_locale" and isinstance(value, str) and is_locale(value)
    if not valid:
        raise invalid_field("value")


@router.post("/comparison-suggestions/{row_id}/decision")
async def decide(writer: Compare, request: Request, row_id: str) -> ComparisonOut:
    row = await own_row(writer.auth, Comparison, row_id)
    body = parse(ComparisonDecisionIn, await request.body())
    if row.decision != "pending":
        raise conflict()
    row.decision = body.decision
    row.decided_by_staff_profile_id = writer.staff_id
    row.decided_at = datetime.now(UTC)
    await writer.audit("comparisonSuggestion", row.id, "decision", "decidedByStaffProfileId", "decidedAt")
    return out(ComparisonOut, row)


@router.post("/group-catalogue-items/{row_id}/status")
async def item_status(writer: Catalogue, request: Request, row_id: str) -> CatalogueItemOut:
    row = await own_row(writer.auth, CatalogueItem, row_id)
    body = parse(CatalogueStatusIn, await request.body())
    if row.status != ("draft" if body.status == "published" else "published"):
        raise conflict()
    now = datetime.now(UTC)
    row.status = body.status
    row.published_at = row.published_at or now
    row.updated_at = now
    await writer.audit("sharedCatalogueItem", row.id, "status", "publishedAt", "updatedAt")
    return out(CatalogueItemOut, row)


@router.post("/catalogue-adoptions", status_code=201)
async def adopt(writer: Catalogue, request: Request) -> AdoptionOut:
    db = writer.auth.ctx.db
    body = parse(AdoptionIn, await request.body())
    item = await own_row(writer.auth, CatalogueItem, body.item_id)
    await own_row(writer.auth, Institution, body.institution_id)
    used = await db.scalar(
        select(Adoption.id).where(Adoption.item_id == item.id, Adoption.institution_id == body.institution_id)
    )
    if item.status != "published" or used is not None:
        raise conflict()
    row = Adoption(
        id=new_id("cad"),
        tenant_id=item.tenant_id,
        item_id=item.id,
        institution_id=body.institution_id,
        adopted_version=item.version,
        mode=body.mode,
        adopted_at=datetime.now(UTC),
    )
    db.add(row)
    await writer.audit("catalogueAdoption", row.id, *all_fields(AdoptionOut))
    return out(AdoptionOut, row)


@router.patch("/group-settings/{row_id}")
async def change_setting(writer: Settings, request: Request, row_id: str) -> GroupSettingOut:
    row = await own_row(writer.auth, GroupSetting, row_id)
    body = parse(GroupSettingIn, await request.body())
    check_value(row.key, body.value)
    own = select(SettingOverride.id).where(SettingOverride.key == row.key).limit(1)
    # A locked value beside an institution's own one would leave it open which counts.
    if body.lock == "locked" and await writer.auth.ctx.db.scalar(own) is not None:
        raise conflict()
    row.value = body.value
    row.lock = body.lock
    row.updated_by_staff_profile_id = writer.staff_id or ""
    row.updated_at = datetime.now(UTC)
    await writer.audit("groupSetting", row.id, "value", "lock", "updatedByStaffProfileId", "updatedAt")
    return out(GroupSettingOut, row)


@router.post("/group-settings/{row_id}/overrides", status_code=201)
async def override(writer: Settings, request: Request, response: Response, row_id: str) -> SettingOverrideOut:
    db = writer.auth.ctx.db
    setting = await own_row(writer.auth, GroupSetting, row_id)
    body = parse(SettingOverrideIn, await request.body())
    check_value(setting.key, body.value)
    await own_row(writer.auth, Institution, body.institution_id)
    if setting.lock == "locked":
        raise conflict()
    row = await db.scalar(
        select(SettingOverride).where(
            SettingOverride.key == setting.key, SettingOverride.institution_id == body.institution_id
        )
    )
    changed: tuple[str, ...] = ("value", "setByStaffProfileId", "setAt")
    if row is None:
        row = SettingOverride(
            id=new_id("sov"), tenant_id=setting.tenant_id, institution_id=body.institution_id, key=setting.key
        )
        db.add(row)
        changed = all_fields(SettingOverrideOut)
    else:
        response.status_code = 200
    row.value = body.value
    row.set_by_staff_profile_id = writer.staff_id or ""
    row.set_at = datetime.now(UTC)
    await writer.audit("settingOverride", row.id, *changed)
    return out(SettingOverrideOut, row)


@router.delete("/setting-overrides/{row_id}")
async def remove_override(writer: Settings, row_id: str) -> SettingOverrideOut:
    row = await own_row(writer.auth, SettingOverride, row_id)
    answer = out(SettingOverrideOut, row)
    await writer.auth.ctx.db.delete(row)
    await writer.audit("settingOverride", row_id, "removed")
    return answer


@router.post("/royalty-statements/{row_id}/issue")
async def issue(writer: Franchise, row_id: str) -> StatementOut:
    row = await own_row(writer.auth, Statement, row_id)
    if row.status != "draft":
        raise conflict()
    row.status = "issued"
    row.issued_at = datetime.now(UTC)
    await writer.audit("royaltyStatement", row.id, "status", "issuedAt")
    return out(StatementOut, row)


@router.post("/royalty-statements/{row_id}/corrections", status_code=201)
async def correct(writer: Franchise, request: Request, row_id: str) -> StatementOut:
    db = writer.auth.ctx.db
    old = await own_row(writer.auth, Statement, row_id)
    agreement = await own_row(writer.auth, Agreement, old.agreement_id)
    body = parse(CorrectionIn, await request.body())
    replaced = await db.scalar(select(Statement.id).where(Statement.corrects_statement_id == old.id))
    if (
        agreement.rate_bps is None
        or old.status not in ("issued", "disputed")
        or replaced is not None
        or body.base_minor == old.base_minor
    ):
        raise conflict()
    now = datetime.now(UTC)
    # Append-only: the old statement stays as it was sent.
    row = Statement(
        id=new_id("roy"),
        tenant_id=old.tenant_id,
        agreement_id=old.agreement_id,
        institution_id=old.institution_id,
        period_from=old.period_from,
        period_to=old.period_to,
        base_minor=body.base_minor,
        royalty_minor=body.base_minor * agreement.rate_bps // 10_000,
        currency=old.currency,
        status="issued",
        issued_at=now,
        paid_at=None,
        provider_reference=None,
        corrects_statement_id=old.id,
        created_at=now,
    )
    db.add(row)
    await writer.audit("royaltyStatement", row.id, *all_fields(StatementOut))
    return out(StatementOut, row)
