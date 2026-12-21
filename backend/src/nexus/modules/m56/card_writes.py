"""M56 card transitions and offline tap replay."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import TYPE_CHECKING
from uuid import uuid4

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from nexus.modules.m02.models import RoleProfile
from nexus.modules.m47.service import conflict
from nexus.modules.m56 import service
from nexus.modules.m56.models import AccessTap, CampusCard
from nexus.modules.m56.writes import Writer, invalid_field
from nexus.modules.m60.writes import _constraint_name

if TYPE_CHECKING:
    from nexus.modules.m56.write_router import CardIssueIn, CardReplaceIn, TapIn


async def issue_card(writer: Writer, data: CardIssueIn) -> CampusCard:
    return await _new_card(writer, data.holder_kind, data.holder_ref_id, data)


async def _new_card(writer: Writer, holder_kind: str, holder_ref_id: str, data: CardReplaceIn) -> CampusCard:
    ctx = writer.auth.ctx
    tenant_id = ctx.tenant.tenant_id
    scope = f"m56-card:{tenant_id}:{holder_ref_id}"
    await ctx.db.execute(select(func.pg_advisory_xact_lock(func.hashtextextended(scope, 0))))
    holder = await ctx.db.scalar(
        select(RoleProfile.id).where(
            RoleProfile.tenant_id == tenant_id,
            RoleProfile.id == holder_ref_id,
            RoleProfile.kind == holder_kind,
            RoleProfile.status == "active",
        )
    )
    if holder is None:
        raise invalid_field("holderRefId")
    now = datetime.now(UTC)
    if data.expires_on is not None and data.expires_on <= now.date():
        raise invalid_field("expiresOn")
    active = await ctx.db.scalar(
        select(CampusCard.id)
        .where(
            CampusCard.tenant_id == tenant_id,
            CampusCard.holder_ref_id == holder,
            CampusCard.status == "active",
        )
        .limit(1)
    )
    if active is not None:
        raise conflict()
    row = CampusCard(
        id=f"campus-card-{uuid4()}",
        tenant_id=tenant_id,
        status="active",
        issued_on=now.date(),
        created_at=now,
        updated_at=now,
        holder_kind=holder_kind,
        holder_ref_id=holder_ref_id,
        card_number_last4=data.card_number_last4,
        form=data.form,
        expires_on=data.expires_on,
    )
    ctx.db.add(row)
    await writer.audit(
        "campusCard",
        row.id,
        "id",
        "holderKind",
        "holderRefId",
        "cardNumberLast4",
        "form",
        "status",
        "issuedOn",
        "expiresOn",
    )
    return row


async def replace_card(writer: Writer, card: CampusCard, data: CardReplaceIn) -> CampusCard:
    if card.status not in ("lost", "blocked"):
        raise conflict()
    return await _new_card(writer, card.holder_kind, card.holder_ref_id, data)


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
