"""Resolve list filters within the authorized tenant's RLS context."""

from sqlalchemy import Select, extract, func, or_, select, true

from nexus.core.errors import ApiError
from nexus.core.pagination import Page, PageQuery
from nexus.core.permissions import Authorized
from nexus.modules.m13.models import Learner
from nexus.modules.m16.models import Room
from nexus.modules.m47.service import not_found
from nexus.modules.m57.models import Asset
from nexus.modules.m89.models import EquipmentCalibration, LabRiskCheck, PracticalCompetency, PracticalLogEntry
from nexus.modules.m89.schemas import PracticalProgressOut


async def risk_checks(auth: Authorized, room_id: str | None) -> Select[LabRiskCheck]:
    statement = select(LabRiskCheck)
    if matched := (room_id or "").strip():
        if await auth.ctx.db.scalar(select(Room.id).where(Room.id == matched)) is None:
            raise not_found()
        statement = statement.where(LabRiskCheck.room_id == matched)
    return statement.order_by(LabRiskCheck.id)


async def calibrations(auth: Authorized, asset_id: str | None) -> Select[EquipmentCalibration]:
    statement = select(EquipmentCalibration)
    if matched := (asset_id or "").strip():
        if await auth.ctx.db.scalar(select(Asset.id).where(Asset.id == matched)) is None:
            raise not_found()
        statement = statement.where(EquipmentCalibration.asset_id == matched)
    return statement.order_by(EquipmentCalibration.id)


async def practical_learner_filter(auth: Authorized, learner_id: str | None) -> str | None:
    if not (auth.grants.has("m89.signoff.record") or auth.grants.has("m89.lab.manage")):
        raise ApiError(403, "forbidden", "Your role does not allow this.")
    matched = (learner_id or "").strip()
    if matched and await auth.ctx.db.scalar(select(Learner.id).where(Learner.id == matched)) is None:
        raise not_found()
    return matched or None


async def practical_progress(auth: Authorized, page: PageQuery, learner_id: str | None) -> Page[PracticalProgressOut]:
    entry = PracticalLogEntry
    competency = PracticalCompetency
    signed = entry.status == "signed_off"
    seconds = extract("epoch", entry.ended_at - entry.started_at)
    counts = func.count().filter(signed)
    hours = func.round(func.coalesce(func.sum(seconds).filter(signed), 0) / 3600, 1)
    statement = (
        select(
            entry.competency_id,
            entry.learner_id,
            competency.required_signoffs,
            competency.required_hours,
            counts.label("signed_off_count"),
            hours.label("signed_off_hours"),
            (
                (counts >= competency.required_signoffs)
                & or_(competency.required_hours.is_(None), hours >= competency.required_hours)
            ).label("complete"),
        )
        .join(competency, (competency.id == entry.competency_id) & (competency.tenant_id == entry.tenant_id))
        .group_by(entry.competency_id, entry.learner_id, competency.required_signoffs, competency.required_hours)
    )
    if learner_id is not None:
        statement = statement.where(entry.learner_id == learner_id)

    grouped = statement.cte("practical_progress")
    total = select(func.count().label("total")).select_from(grouped).subquery()
    paged = (
        select(grouped)
        .order_by(grouped.c.competency_id, grouped.c.learner_id)
        .limit(page.page_size)
        .offset(page.offset)
        .subquery()
    )
    result = await auth.ctx.db.execute(
        select(total.c.total, paged)
        .select_from(total.outerjoin(paged, true()))
        .order_by(paged.c.competency_id, paged.c.learner_id)
    )
    rows = result.all()
    items = [PracticalProgressOut.model_validate(row, from_attributes=True) for row in rows if row.competency_id]
    return Page.of(items, rows[0].total, page)
