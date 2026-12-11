"""Apply practical log writes under the authorized tenant and supervisor scope."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime
from typing import TYPE_CHECKING, Literal
from uuid import UUID, uuid4

from sqlalchemy import select, text

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.permissions import Authorized
from nexus.modules.m13.models import Learner
from nexus.modules.m47.service import conflict, invalid, not_found
from nexus.modules.m50.writes import timestamp
from nexus.modules.m57.models import Asset
from nexus.modules.m89.models import PracticalCompetency, PracticalLogEntry

if TYPE_CHECKING:
    from nexus.modules.m89.write_router import PracticalEntryIn

MANAGE = "m89.lab.manage"
RECORD = "m89.signoff.record"


@dataclass(frozen=True)
class Writer:
    auth: Authorized
    staff_id: str

    async def entry(self, entry_id: str, *, lock: bool = False) -> PracticalLogEntry:
        if "\x00" in entry_id:
            raise not_found()
        statement = select(PracticalLogEntry).where(PracticalLogEntry.id == entry_id)
        if not self.auth.grants.has(MANAGE):
            statement = statement.where(PracticalLogEntry.supervisor_staff_profile_id == self.staff_id)
        if lock:
            statement = statement.with_for_update().execution_options(populate_existing=True)
        row = await self.auth.ctx.db.scalar(statement)
        if row is None:
            raise not_found()
        return row

    async def prior_submission(self, client_id: UUID) -> PracticalLogEntry | None:
        ctx = self.auth.ctx
        # Serialize the lookup and insert even when offline retries use different header keys.
        await ctx.db.execute(
            text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))"),
            {"key": f"m89.entry:{ctx.tenant.tenant_id}:{client_id}"},
        )
        row = await ctx.db.scalar(select(PracticalLogEntry).where(PracticalLogEntry.client_id == client_id))
        if row is not None and row.supervisor_staff_profile_id != self.staff_id and not self.auth.grants.has(MANAGE):
            raise conflict()
        return row

    async def audit(self, row: PracticalLogEntry, action: str, *fields: str) -> None:
        ctx = self.auth.ctx
        await ctx.db.flush()
        await record_audit(
            ctx.db,
            ctx.tenant,
            AuditInput(
                action=f"m89.practical.{action}",
                actor_kind="user",
                actor_id=ctx.user_id,
                target_type="practicalLogEntry",
                target_id=row.id,
                changes=changes(*fields),
            ),
        )


async def record(writer: Writer, data: PracticalEntryIn) -> PracticalLogEntry:
    ctx = writer.auth.ctx
    if await ctx.db.get(PracticalCompetency, data.competency_id) is None:
        raise invalid("competencyId")
    if await ctx.db.get(Learner, data.learner_id) is None:
        raise invalid("learnerId")
    if data.asset_id is not None and await ctx.db.get(Asset, data.asset_id) is None:
        raise invalid("assetId")
    now = datetime.now(UTC)
    if data.ended_at > now:
        raise invalid("endedAt")
    row = PracticalLogEntry(
        **data.model_dump(),
        id=f"plg-{uuid4()}",
        tenant_id=ctx.tenant.tenant_id,
        supervisor_staff_profile_id=writer.staff_id,
        status="submitted",
        created_at=now,
        updated_at=now,
    )
    ctx.db.add(row)
    await writer.audit(
        row,
        "record",
        "clientId",
        "competencyId",
        "learnerId",
        "startedAt",
        "endedAt",
        "assetId",
        "supervisorStaffProfileId",
        "note",
        "evidenceFileIds",
        "status",
    )
    return row


async def decide(
    writer: Writer,
    row: PracticalLogEntry,
    status: Literal["signed_off", "rejected"],
    *,
    note: str | None = None,
    replay: bool,
) -> PracticalLogEntry:
    if row.status == status and (status == "signed_off" or replay):
        return row
    if row.status != "submitted" or replay:
        raise conflict()
    row.status = status
    row.decided_at = row.updated_at = timestamp(row.updated_at, row.ended_at)
    row.rejection_note = note
    fields = ("status", "decidedAt", "updatedAt")
    if status == "rejected":
        await writer.audit(row, "reject", *fields, "rejectionNote")
    else:
        await writer.audit(row, "signOff", *fields)
    return row
