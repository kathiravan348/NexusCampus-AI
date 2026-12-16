"""M88 statutory return and archive lookup helpers on top of the active tenant's RLS context (NEX-452, NEX-483)."""

from sqlalchemy import select

from nexus.core.permissions import Authorized
from nexus.modules.m47.service import not_found
from nexus.modules.m88.models import ArchiveRecord, StatutoryReturnPack, StatutoryReturnRun

RETURN_MANAGE = "m88.return.manage"
ARCHIVE_READ = "m88.archive.read"
ARCHIVE_MANAGE = "m88.archive.manage"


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


async def archive_record(auth: Authorized, record_id: str) -> ArchiveRecord:
    row = await auth.ctx.db.scalar(select(ArchiveRecord).where(ArchiveRecord.id == record_id))
    if row is None:
        raise not_found()
    return row
