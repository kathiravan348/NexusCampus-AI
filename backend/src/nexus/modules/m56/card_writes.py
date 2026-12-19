"""M56 card transitions and offline tap replay."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import TYPE_CHECKING
from uuid import uuid4

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from nexus.modules.m47.service import conflict
from nexus.modules.m56 import service
from nexus.modules.m56.models import AccessTap, CampusCard
from nexus.modules.m56.writes import Writer, invalid_field
from nexus.modules.m60.writes import _constraint_name

if TYPE_CHECKING:
    from nexus.modules.m56.write_router import TapIn


async def change_card(writer: Writer, card: CampusCard, status: str) -> CampusCard:
    if card.status != "active" and not (status == "blocked" and card.status == "lost"):
        raise conflict()
    card.status = status
    card.updated_at = datetime.now(UTC)
    await writer.audit("campusCard", card.id, "status", "updatedAt")
    return card


async def tap(writer: Writer, data: TapIn) -> tuple[AccessTap, bool]:
    ctx = writer.auth.ctx
    scope = f"m56:{ctx.tenant.tenant_id}:{data.client_id}"
    await ctx.db.execute(select(func.pg_advisory_xact_lock(func.hashtextextended(scope, 0))))

    async def saved() -> AccessTap | None:
        existing = await ctx.db.scalar(select(AccessTap).where(AccessTap.client_id == data.client_id))
        if existing is not None and existing.device_id != data.device_id:
            raise conflict()
        return existing

    existing = await saved()
    if existing is not None:
        return existing, False
    await service.held(writer.auth, CampusCard, data.card_id)
    if data.at > datetime.now(UTC) + timedelta(minutes=5):
        raise invalid_field("at")
    row = AccessTap(id=f"access-tap-{uuid4()}", tenant_id=ctx.tenant.tenant_id, **data.model_dump())
    try:
        async with ctx.db.begin_nested():
            ctx.db.add(row)
            await ctx.db.flush()
    except IntegrityError as exc:
        if _constraint_name(exc) == "uq_access_taps_tenant_client_id":
            existing = await saved()
            if existing is not None:
                return existing, False
        raise
    await writer.audit(
        "accessTap",
        row.id,
        "id",
        "tenantId",
        "cardId",
        "readerId",
        "at",
        "result",
        "deniedReason",
        "clientId",
        "deviceId",
    )
    return row, True
