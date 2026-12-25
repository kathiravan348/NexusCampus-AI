"""M62 audited read routes."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import Select, false, func, or_, select

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.models import Base
from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.core.schemas import Contract
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m47.service import forbidden, own_active_staff
from nexus.modules.m60.service import parse_enum
from nexus.modules.m61.places import require_learner_at
from nexus.modules.m62 import service
from nexus.modules.m62.models import (
    BehaviourIncident,
    BehaviourIncidentLearner,
    BehaviourPoint,
    CounsellingSession,
    RiskSignal,
    SafeguardingCase,
    SafeguardingChronologyEntry,
)
from nexus.modules.m62.places import reaches
from nexus.modules.m62.schemas import CaseOut, ChronologyOut, IncidentOut, PointOut, RiskOut, SessionOut, SettingOut

router = APIRouter(prefix="/api/v1", tags=["m62"])
Entitled = Annotated[Authorized, Depends(require(None, "M62"), scope="function")]
Read = Annotated[Authorized, Depends(require(service.READ, "M62"), scope="function")]
Counselling = Annotated[Authorized, Depends(require(service.COUNSELLING, "M62"), scope="function")]
Safeguarding = Annotated[Authorized, Depends(require(service.SAFEGUARDING, "M62"), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]
LearnerFilter = Annotated[str | None, Query(alias="learnerId")]


async def _page[Row: Base, Out: Contract](
    auth: Authorized,
    page: PageQuery,
    stmt: Select[Row],
    schema: type[Out],
    request: Request,
    target: str,
    target_id: str | None = None,
) -> Page[Out]:
    db = auth.ctx.db
    total = (await db.execute(select(func.count()).select_from(stmt.order_by(None).subquery()))).scalar_one()
    rows = await db.scalars(stmt.limit(page.page_size).offset(page.offset))
    cipher: FieldCipher = request.app.state.field_cipher
    result = Page.of([await service.reveal(auth, row, schema, cipher) for row in rows], total, page)
    await service.audit(auth, service.AUDIT_READ, target, target_id)
    return result


@router.get("/behaviour-points")
async def points(
    auth: Entitled, page: Paging, request: Request, learner_id: LearnerFilter = None, kind: str | None = None
) -> Page[PointOut]:
    stmt = select(BehaviourPoint).order_by(BehaviourPoint.awarded_at.desc(), BehaviourPoint.id)
    if auth.grants.has(service.READ):
        own = select(RoleProfile.id).where(RoleProfile.person_id == auth.ctx.person_id, RoleProfile.kind == "staff")
        given = BehaviourPoint.awarded_by_staff_profile_id.in_(own) if auth.grants.has(service.RECORD) else false()
        stmt = stmt.where(or_(reaches(auth, BehaviourPoint, service.READ), given))
    elif auth.grants.has(service.RECORD):
        staff = await own_active_staff(auth)
        stmt = stmt.where(BehaviourPoint.awarded_by_staff_profile_id == staff)
    else:
        raise forbidden()
    await require_learner_at(auth, learner_id, service.READ, service.RECORD)
    kind = parse_enum(kind, "kind", frozenset({"positive", "negative"}))
    if learner_id is not None:
        stmt = stmt.where(BehaviourPoint.learner_id == learner_id)
    if kind is not None:
        stmt = stmt.where(BehaviourPoint.kind == kind)
    return await _page(auth, page, stmt, PointOut, request, "behaviourPoint")


@router.get("/behaviour-incidents")
async def incidents(
    auth: Read, page: Paging, request: Request, learner_id: LearnerFilter = None, severity: str | None = None
) -> Page[IncidentOut]:
    await require_learner_at(auth, learner_id, service.READ)
    severity = parse_enum(severity, "severity", frozenset({"low", "medium", "high"}))
    stmt = (
        select(BehaviourIncident)
        .where(reaches(auth, BehaviourIncident, service.READ))
        .order_by(BehaviourIncident.occurred_at.desc(), BehaviourIncident.id)
    )
    if learner_id is not None:
        stmt = stmt.where(
            BehaviourIncident.id.in_(
                select(BehaviourIncidentLearner.incident_id).where(BehaviourIncidentLearner.learner_id == learner_id)
            )
        )
    if severity is not None:
        stmt = stmt.where(BehaviourIncident.severity == severity)
    return await _page(auth, page, stmt, IncidentOut, request, "behaviourIncident")


@router.get("/counselling-sessions")
async def sessions(
    auth: Counselling, page: Paging, request: Request, learner_id: LearnerFilter = None
) -> Page[SessionOut]:
    await require_learner_at(auth, learner_id, service.COUNSELLING)
    stmt = (
        select(CounsellingSession)
        .where(reaches(auth, CounsellingSession, service.COUNSELLING))
        .order_by(CounsellingSession.starts_at.desc(), CounsellingSession.id)
    )
    if learner_id is not None:
        stmt = stmt.where(CounsellingSession.learner_id == learner_id)
    return await _page(auth, page, stmt, SessionOut, request, "counsellingSession")


@router.get("/safeguarding-cases")
async def cases(
    auth: Safeguarding,
    page: Paging,
    request: Request,
    learner_id: LearnerFilter = None,
    status: str | None = None,
    level: str | None = None,
) -> Page[CaseOut]:
    await require_learner_at(auth, learner_id, service.SAFEGUARDING)
    status = parse_enum(status, "status", frozenset({"open", "monitoring", "closed"}))
    level = parse_enum(level, "level", frozenset({"concern", "early_help", "referral", "statutory"}))
    stmt = (
        select(SafeguardingCase)
        .where(reaches(auth, SafeguardingCase, service.SAFEGUARDING))
        .order_by(SafeguardingCase.opened_at.desc(), SafeguardingCase.id)
    )
    if learner_id is not None:
        stmt = stmt.where(SafeguardingCase.learner_id == learner_id)
    if status is not None:
        stmt = stmt.where(SafeguardingCase.status == status)
    if level is not None:
        stmt = stmt.where(SafeguardingCase.level == level)
    return await _page(auth, page, stmt, CaseOut, request, "safeguardingCase")


@router.get("/safeguarding-cases/{row_id}/chronology")
async def chronology(auth: Safeguarding, page: Paging, request: Request, row_id: str) -> Page[ChronologyOut]:
    row = await service.own_row(auth, SafeguardingCase, row_id, service.SAFEGUARDING)
    stmt = (
        select(SafeguardingChronologyEntry)
        .where(SafeguardingChronologyEntry.case_id == row.id)
        .order_by(SafeguardingChronologyEntry.at, SafeguardingChronologyEntry.id)
    )
    return await _page(auth, page, stmt, ChronologyOut, request, "safeguardingChronology", row.id)


@router.get("/risk-signals")
async def signals(
    auth: Safeguarding, page: Paging, request: Request, decision: str | None = None, level: str | None = None
) -> Page[RiskOut]:
    decision = parse_enum(decision, "decision", frozenset({"pending", "acted_on", "dismissed"}))
    level = parse_enum(level, "level", frozenset({"watch", "elevated"}))
    stmt = (
        select(RiskSignal)
        .where(reaches(auth, RiskSignal, service.SAFEGUARDING))
        .order_by(RiskSignal.created_at.desc(), RiskSignal.id)
    )
    await service.setting_lock(auth)
    if not (await service.setting(auth)).enabled:
        stmt = stmt.where(false())
    if decision is not None:
        stmt = stmt.where(RiskSignal.decision == decision)
    if level is not None:
        stmt = stmt.where(RiskSignal.level == level)
    return await _page(auth, page, stmt, RiskOut, request, "riskSignal")


@router.get("/risk-signal-setting")
async def setting(auth: Safeguarding) -> SettingOut:
    result = await service.setting(auth)
    await service.audit(auth, service.AUDIT_READ, "riskSignalSetting", result.tenant_id)
    return result


@router.get("/behaviour-incidents/{row_id}")
async def incident(auth: Read, row_id: str, request: Request) -> IncidentOut:
    row = await service.own_row(auth, BehaviourIncident, row_id, service.READ)
    result = await service.reveal(auth, row, IncidentOut, request.app.state.field_cipher)
    await service.audit(auth, service.AUDIT_READ, "behaviourIncident", row.id)
    return result


@router.get("/safeguarding-cases/{row_id}")
async def case(auth: Safeguarding, row_id: str, request: Request) -> CaseOut:
    row = await service.own_row(auth, SafeguardingCase, row_id, service.SAFEGUARDING)
    result = await service.reveal(auth, row, CaseOut, request.app.state.field_cipher)
    await service.audit(auth, service.AUDIT_READ, "safeguardingCase", row.id)
    return result
