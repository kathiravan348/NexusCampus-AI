"""Read-only M89 laboratory safety and practical sign-off routes."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select

from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m47.service import read_page
from nexus.modules.m89 import service
from nexus.modules.m89.models import LabSafetyLogEntry, PracticalCompetency, PracticalLogEntry
from nexus.modules.m89.schemas import (
    EquipmentCalibrationOut,
    LabRiskCheckOut,
    LabSafetyLogEntryOut,
    PracticalCompetencyOut,
    PracticalLogEntryOut,
    PracticalProgressOut,
)

router = APIRouter(prefix="/api/v1", tags=["m89"])
LabRead = Annotated[Authorized, Depends(require("m89.lab.read", "M89"), scope="function")]
Entitled = Annotated[Authorized, Depends(require(None, "M89"), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]
RoomFilter = Annotated[str | None, Query(alias="roomId")]
AssetFilter = Annotated[str | None, Query(alias="assetId")]
LearnerFilter = Annotated[str | None, Query(alias="learnerId")]


@router.get("/lab-safety-log-entries")
async def log_entries(auth: LabRead, page: Paging) -> Page[LabSafetyLogEntryOut]:
    statement = select(LabSafetyLogEntry).order_by(LabSafetyLogEntry.id)
    return await read_page(auth, statement, LabSafetyLogEntryOut, page)


@router.get("/lab-risk-checks")
async def risk_checks(auth: LabRead, page: Paging, room_id: RoomFilter = None) -> Page[LabRiskCheckOut]:
    return await read_page(auth, await service.risk_checks(auth, room_id), LabRiskCheckOut, page)


@router.get("/equipment-calibrations")
async def calibrations(auth: LabRead, page: Paging, asset_id: AssetFilter = None) -> Page[EquipmentCalibrationOut]:
    return await read_page(auth, await service.calibrations(auth, asset_id), EquipmentCalibrationOut, page)


@router.get("/practical-competencies")
async def practical_competencies(auth: LabRead, page: Paging) -> Page[PracticalCompetencyOut]:
    statement = select(PracticalCompetency).order_by(PracticalCompetency.id)
    return await read_page(auth, statement, PracticalCompetencyOut, page)


@router.get("/practical-log-entries")
async def practical_entries(
    auth: Entitled, page: Paging, learner_id: LearnerFilter = None
) -> Page[PracticalLogEntryOut]:
    matched = await service.practical_learner_filter(auth, learner_id)
    statement = select(PracticalLogEntry).order_by(PracticalLogEntry.id)
    if matched is not None:
        statement = statement.where(PracticalLogEntry.learner_id == matched)
    return await read_page(auth, statement, PracticalLogEntryOut, page)


@router.get("/practical-progress")
async def practical_progress(
    auth: Entitled, page: Paging, learner_id: LearnerFilter = None
) -> Page[PracticalProgressOut]:
    matched = await service.practical_learner_filter(auth, learner_id)
    return await service.practical_progress(auth, page, matched)
