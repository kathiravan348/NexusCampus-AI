"""Resolve list filters within the authorized tenant's RLS context."""

from sqlalchemy import Select, select

from nexus.core.permissions import Authorized
from nexus.modules.m16.models import Room
from nexus.modules.m47.service import not_found
from nexus.modules.m57.models import Asset
from nexus.modules.m89.models import EquipmentCalibration, LabRiskCheck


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
