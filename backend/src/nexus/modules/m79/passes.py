"""A pass lets one campus server act for one person who signed in through it (D301).

It owns a session of its own, listed with the person's other sessions as "Campus server · <name>"; ending that session
ends the pass. The session has no secret except while changes are being applied, so nobody can sign in with it.
"""

import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta

import sqlalchemy as sa
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.ids import new_id
from nexus.core.models import Base
from nexus.core.request_context import RequestContext
from nexus.core.sessions import create_session, token_hash
from nexus.modules.m73.models import Row, _ref
from nexus.modules.m79.models import EdgeNode
from nexus.settings import Settings

#: "For days" (L3): longer than a long weekend, shorter than a holiday.
PASS_DAYS = timedelta(days=7)
_at = sa.DateTime(timezone=True)


class EdgePass(Row, Base):
    __tablename__ = "edge_passes"
    __table_args__ = (
        _ref("node_id", "edge_nodes"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"]),
        sa.ForeignKeyConstraint(["origin_session_id"], ["sessions.id"]),
        sa.ForeignKeyConstraint(["session_id"], ["sessions.id"]),
        sa.UniqueConstraint("pass_hash", name="uq_edge_passes_pass"),
        sa.UniqueConstraint("node_id", "origin_session_id", name="uq_edge_passes_origin"),
        sa.CheckConstraint("pass_hash ~ '^[0-9a-f]{64}$'", name="pass_hash"),
        sa.CheckConstraint(
            "expires_at > created_at AND expires_at <= created_at + interval '7 days'", name="expires_at"
        ),
        sa.Index("ix_edge_passes_tenant", "tenant_id"),
    )

    node_id: Mapped[str] = mapped_column(sa.String(128))
    user_id: Mapped[str] = mapped_column(sa.String(128))
    #: The session the person signed in with; once that one is ended, later changes are refused.
    origin_session_id: Mapped[str] = mapped_column(sa.String(128))
    session_id: Mapped[str] = mapped_column(sa.String(128))
    pass_hash: Mapped[str] = mapped_column(sa.String(64))
    created_at: Mapped[datetime] = mapped_column(_at)
    expires_at: Mapped[datetime] = mapped_column(_at)


async def make_pass(ctx: RequestContext, settings: Settings, node: EdgeNode, at: datetime) -> tuple[EdgePass, str]:
    """A new pass for this person and session; asking again replaces the secret of the old one, not its end."""
    db = ctx.db
    secret = secrets.token_urlsafe(32)
    row = await db.scalar(
        sa.select(EdgePass).where(EdgePass.node_id == node.id, EdgePass.origin_session_id == ctx.session_id)
    )
    if row is not None:
        row.pass_hash = token_hash(secret)
        return row, secret
    origin = (
        await db.execute(
            sa.text("SELECT device_id, auth_method, mfa_verified FROM sessions WHERE id = :id"), {"id": ctx.session_id}
        )
    ).one()
    made = await create_session(
        db,
        ctx.tenant,
        settings,
        user_id=ctx.user_id,
        device_id=origin.device_id,
        device_label=f"Campus server · {node.name}",
        auth_method=origin.auth_method,
        mfa_verified=origin.mfa_verified,
        ip_address=None,
    )
    end = {"end": at + PASS_DAYS, "id": made.session_id}
    await db.execute(sa.text("UPDATE sessions SET token_hash = NULL, expires_at = :end WHERE id = :id"), end)
    row = EdgePass(
        id=new_id("eps"),
        tenant_id=ctx.tenant.tenant_id,
        node_id=node.id,
        user_id=ctx.user_id,
        origin_session_id=ctx.session_id,
        session_id=made.session_id,
        pass_hash=token_hash(secret),
        created_at=at,
        expires_at=at + PASS_DAYS,
    )
    db.add(row)
    return row, secret


@dataclass(frozen=True)
class Found:
    row: EdgePass
    #: False once the person's account or the pass itself was ended: then nothing is applied any more.
    usable: bool
    #: Changes made before this moment still count: the pass ran out, or the person's sign-in was ended.
    ends_at: datetime


async def open_pass(db: AsyncSession, node_id: str, secret: str) -> Found | None:
    row = await db.scalar(
        sa.select(EdgePass).where(EdgePass.pass_hash == token_hash(secret), EdgePass.node_id == node_id)
    )
    if row is None:
        return None
    ends = sa.text(
        "SELECT o.revoked_at AS origin, s.revoked_at AS own, u.status FROM sessions o, sessions s, users u "
        "WHERE o.id = :o AND s.id = :s AND u.id = :u"
    )
    found = (await db.execute(ends, {"o": row.origin_session_id, "s": row.session_id, "u": row.user_id})).one()
    usable = found.own is None and found.status == "active"
    return Found(row, usable, min(row.expires_at, found.origin or row.expires_at))


async def wake(db: AsyncSession, row: EdgePass, at: datetime) -> str:
    """Gives the pass's session a secret for one round of changes; returns the cookie."""
    token = secrets.token_urlsafe(32)
    values: dict[str, object] = {"hash": token_hash(token), "now": at, "id": row.session_id}
    values["soon"] = at + timedelta(minutes=5)  # changes made in time may arrive after the pass ran out
    stmt = "UPDATE sessions SET token_hash = :hash, last_seen_at = :now, expires_at = greatest(expires_at, :soon)"
    await db.execute(sa.text(f"{stmt} WHERE id = :id"), values)
    return f"{row.tenant_id}.{row.session_id}.{token}"


async def rest(db: AsyncSession, row: EdgePass) -> None:
    await db.execute(sa.text("UPDATE sessions SET token_hash = NULL WHERE id = :id"), {"id": row.session_id})
