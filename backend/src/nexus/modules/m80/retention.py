"""Expiry is separate from the immutable event. No rule means no automatic expiry."""

from datetime import UTC, datetime, timedelta

import sqlalchemy as sa
from pydantic import Field
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.ids import new_id
from nexus.core.models import Base
from nexus.core.schemas import Contract
from nexus.modules.m60.write_router import RecordId, WriteInput
from nexus.modules.m73.models import Row
from nexus.modules.m80.models import IotAccessEvent
from nexus.modules.online import Writer, forbidden, not_found


class Rule(Row, Base):
    __tablename__ = "door_retention_rules"
    __table_args__ = (
        sa.CheckConstraint("days BETWEEN 1 AND 36500", name="days"),
        sa.Index("ix_door_rule", "tenant_id", "event_id", "created_at"),
    )
    event_id: Mapped[str | None] = mapped_column(sa.String(128))
    days: Mapped[int]
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class Setting(WriteInput):
    event_id: RecordId | None
    days: int = Field(ge=1, le=36500)


class Answer(Contract):
    days: int | None


async def current(db: AsyncSession) -> int | None:
    return await db.scalar(
        sa.select(Rule.days).where(Rule.event_id.is_(None)).order_by(Rule.created_at.desc(), Rule.id.desc()).limit(1)
    )


def visible() -> sa.ColumnElement[bool]:
    days = (
        sa.select(Rule.days)
        .where(Rule.event_id == IotAccessEvent.id)
        .order_by(Rule.created_at.desc(), Rule.id.desc())
        .limit(1)
        .correlate(IotAccessEvent)
        .scalar_subquery()
    )
    expiry = sa.func.coalesce(
        IotAccessEvent.occurred_at + days * sa.literal(timedelta(days=1)), IotAccessEvent.expires_at
    )
    return sa.or_(expiry.is_(None), expiry > sa.func.now())


async def set_days(writer: Writer, body: Setting) -> Answer:
    ctx = writer.auth.ctx
    if not writer.auth.grants.has("m80.access.read"):
        raise forbidden()
    if body.event_id and not await ctx.db.scalar(
        sa.select(IotAccessEvent.id).where(IotAccessEvent.id == body.event_id, visible())
    ):
        raise not_found()
    rule = Rule(
        id=new_id("ret"),
        tenant_id=ctx.tenant.tenant_id,
        event_id=body.event_id,
        days=body.days,
        created_at=datetime.now(UTC),
    )
    ctx.db.add(rule)
    await writer.audit("doorRetention", rule.id, "eventId", "days")
    return Answer(days=rule.days)
