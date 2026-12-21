"""Apply a newly recorded gate entry to a hostel out-pass in the same transaction."""

from datetime import UTC, datetime, timedelta

from sqlalchemy import select

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.permissions import Authorized
from nexus.modules.m13.models import Learner
from nexus.modules.m53.models import OutPass
from nexus.modules.m60.models import GateLogEntry


async def apply(writer: Authorized, entry: GateLogEntry) -> None:
    if entry.subject_kind != "learner" or entry.corrects_entry_id is not None:
        return
    ctx = writer.ctx
    learner_id = await ctx.db.scalar(select(Learner.id).where(Learner.role_profile_id == entry.subject_ref_id))
    if learner_id is None:
        return
    stmt = select(OutPass).where(OutPass.learner_id == learner_id)
    if entry.direction == "out":
        stmt = stmt.where(
            OutPass.status == "approved",
            OutPass.leave_at <= entry.at + timedelta(hours=2),
            OutPass.return_by >= entry.at,
        ).order_by(OutPass.leave_at, OutPass.id)
    else:
        stmt = stmt.where(OutPass.status.in_(("out", "overdue"))).order_by(OutPass.left_at.desc(), OutPass.id)
    row = await ctx.db.scalar(stmt.limit(1).with_for_update().execution_options(populate_existing=True))
    if row is None:
        return
    if entry.direction == "out":
        row.status = "out"
        row.left_at = entry.at
        field = "leftAt"
    else:
        assert row.left_at is not None
        row.status = "returned"
        row.returned_at = max(entry.at, row.left_at)
        field = "returnedAt"
    row.updated_at = datetime.now(UTC)
    await ctx.db.flush()
    await record_audit(
        ctx.db,
        ctx.tenant,
        AuditInput(
            action=f"m53.outPass.{row.status}",
            actor_kind="user",
            actor_id=ctx.user_id,
            target_type="outPass",
            target_id=row.id,
            changes=changes("status", field, "updatedAt"),
        ),
    )
