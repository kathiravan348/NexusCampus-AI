"""M88 statutory return lookup helpers on top of the active tenant's RLS context (NEX-452)."""

from sqlalchemy import select

from nexus.core.permissions import Authorized
from nexus.modules.m47.service import not_found
from nexus.modules.m88.models import StatutoryReturnPack, StatutoryReturnRun

RETURN_MANAGE = "m88.return.manage"


async def pack(auth: Authorized, pack_id: str) -> StatutoryReturnPack:
    row = await auth.ctx.db.scalar(select(StatutoryReturnPack).where(StatutoryReturnPack.id == pack_id))
    if row is None:
        raise not_found()
    return row


async def run(auth: Authorized, run_id: str) -> StatutoryReturnRun:
    row = await auth.ctx.db.scalar(select(StatutoryReturnRun).where(StatutoryReturnRun.id == run_id))
    if row is None:
        raise not_found()
    return row
