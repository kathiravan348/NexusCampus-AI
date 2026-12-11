"""Read-only M89 laboratory safety routes."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select

from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m47.service import read_page
from nexus.modules.m89 import service
from nexus.modules.m89.models import LabSafetyLogEntry
from nexus.modules.m89.schemas import EquipmentCalibrationOut, LabRiskCheckOut, LabSafetyLogEntryOut

router = APIRouter(prefix="/api/v1", tags=["m89"])
LabRead = Annotated[Authorized, Depends(require("m89.lab.read", "M89"), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]
RoomFilter = Annotated[str | None, Query(alias="roomId")]
AssetFilter = Annotated[str | None, Query(alias="assetId")]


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
