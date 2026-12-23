"""M73 list routes (D216 rules 1 and 2): group totals only, franchise terms behind their own right."""

from typing import Annotated, get_args

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select

from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m01.models import Campus, Institution
from nexus.modules.m47.service import read_page
from nexus.modules.m73.models import (
    KINDS,
    KPI_CODES,
    Adoption,
    Agreement,
    CatalogueItem,
    Comparison,
    GroupSetting,
    KpiValue,
    SettingOverride,
    Statement,
)
from nexus.modules.m73.schemas import (
    AdoptionOut,
    AgreementOut,
    CatalogueItemOut,
    CatalogueStatus,
    ComparisonOut,
    Decision,
    GroupSettingOut,
    KpiValueOut,
    SettingOverrideOut,
    StatementOut,
    StatementStatus,
)
from nexus.modules.online import filter_value, not_found, own_filter, read_any

READ = "m73.group.read"
CATALOGUE = "m73.catalogue.manage"
SETTINGS = "m73.settings.manage"
FRANCHISE = "m73.franchise.manage"

router = APIRouter(prefix="/api/v1", tags=["m73"])
Group = Annotated[Authorized, Depends(require(READ, "M73"), scope="function")]
Catalogue = Annotated[Authorized, Depends(read_any("M73", READ, CATALOGUE), scope="function")]
Settings = Annotated[Authorized, Depends(read_any("M73", READ, SETTINGS), scope="function")]
Franchise = Annotated[Authorized, Depends(require(FRANCHISE, "M73"), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]
InstitutionId = Annotated[str | None, Query(alias="institutionId")]


@router.get("/group-kpis")
async def kpis(
    auth: Group,
    page: Paging,
    code: str | None = None,
    institution_id: InstitutionId = None,
    campus_id: Annotated[str | None, Query(alias="campusId")] = None,
) -> Page[KpiValueOut]:
    code = filter_value(code, "code", KPI_CODES)
    institution = await own_filter(auth, Institution, institution_id, "institutionId")
    campus = await own_filter(auth, Campus, campus_id, "campusId")
    stmt = select(KpiValue).order_by(KpiValue.row_id)
    if code is not None:
        stmt = stmt.where(KpiValue.code == code)
    if institution is not None:
        stmt = stmt.where(KpiValue.institution_id == institution)
    if campus is not None:
        stmt = stmt.where(KpiValue.campus_id == campus)
    return await read_page(auth, stmt, KpiValueOut, page)


@router.get("/comparison-suggestions")
async def comparisons(auth: Group, page: Paging, decision: str | None = None) -> Page[ComparisonOut]:
    decision = filter_value(decision, "decision", get_args(Decision))
    stmt = select(Comparison).order_by(Comparison.created_at.desc(), Comparison.id)
    if decision is not None:
        stmt = stmt.where(Comparison.decision == decision)
    return await read_page(auth, stmt, ComparisonOut, page)


@router.get("/group-catalogue-items")
async def catalogue(
    auth: Catalogue, page: Paging, kind: str | None = None, status: str | None = None
) -> Page[CatalogueItemOut]:
    kind = filter_value(kind, "kind", KINDS)
    status = filter_value(status, "status", get_args(CatalogueStatus))
    stmt = select(CatalogueItem).order_by(CatalogueItem.created_at, CatalogueItem.id)
    if not auth.grants.has(CATALOGUE):  # drafts are visible only to people who manage the catalogue
        stmt = stmt.where(CatalogueItem.status != "draft")
    if kind is not None:
        stmt = stmt.where(CatalogueItem.kind == kind)
    if status is not None:
        stmt = stmt.where(CatalogueItem.status == status)
    return await read_page(auth, stmt, CatalogueItemOut, page)


@router.get("/catalogue-adoptions")
async def adoptions(
    auth: Catalogue, page: Paging, item_id: Annotated[str | None, Query(alias="itemId")] = None
) -> Page[AdoptionOut]:
    item = filter_value(item_id, "itemId")
    visible = select(CatalogueItem.id)
    if not auth.grants.has(CATALOGUE):
        visible = visible.where(CatalogueItem.status != "draft")
    stmt = select(Adoption).where(Adoption.item_id.in_(visible)).order_by(Adoption.adopted_at, Adoption.id)
    if item is not None:
        if await auth.ctx.db.scalar(visible.where(CatalogueItem.id == item)) is None:
            raise not_found()
        stmt = stmt.where(Adoption.item_id == item)
    return await read_page(auth, stmt, AdoptionOut, page)


@router.get("/group-settings")
async def settings(auth: Settings, page: Paging) -> Page[GroupSettingOut]:
    return await read_page(
        auth, select(GroupSetting).order_by(GroupSetting.key, GroupSetting.id), GroupSettingOut, page
    )


@router.get("/setting-overrides")
async def overrides(auth: Settings, page: Paging, institution_id: InstitutionId = None) -> Page[SettingOverrideOut]:
    institution = await own_filter(auth, Institution, institution_id, "institutionId")
    stmt = select(SettingOverride).order_by(SettingOverride.key, SettingOverride.id)
    if institution is not None:
        stmt = stmt.where(SettingOverride.institution_id == institution)
    return await read_page(auth, stmt, SettingOverrideOut, page)


@router.get("/franchise-agreements")
async def agreements(auth: Franchise, page: Paging, institution_id: InstitutionId = None) -> Page[AgreementOut]:
    institution = await own_filter(auth, Institution, institution_id, "institutionId")
    stmt = select(Agreement).order_by(Agreement.starts_on, Agreement.id)
    if institution is not None:
        stmt = stmt.where(Agreement.institution_id == institution)
    return await read_page(auth, stmt, AgreementOut, page)


@router.get("/royalty-statements")
async def statements(
    auth: Franchise,
    page: Paging,
    agreement_id: Annotated[str | None, Query(alias="agreementId")] = None,
    status: str | None = None,
) -> Page[StatementOut]:
    agreement = await own_filter(auth, Agreement, agreement_id, "agreementId")
    status = filter_value(status, "status", get_args(StatementStatus))
    stmt = select(Statement).order_by(Statement.period_from, Statement.created_at, Statement.id)
    if agreement is not None:
        stmt = stmt.where(Statement.agreement_id == agreement)
    if status is not None:
        stmt = stmt.where(Statement.status == status)
    return await read_page(auth, stmt, StatementOut, page)
