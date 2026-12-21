"""M68 offline logbook writes and human decisions."""

from datetime import UTC, datetime
from decimal import Decimal
from uuid import uuid4

from pydantic.alias_generators import to_camel
from sqlalchemy import select

from nexus.core.fieldcrypto import FieldCipher
from nexus.modules.m47.service import conflict, not_found
from nexus.modules.m56.writes import Writer
from nexus.modules.m60.writes import invalid_field
from nexus.modules.m67.service import seal_text
from nexus.modules.m68 import service
from nexus.modules.m68.models import Internship, LogbookEntry, LogbookSummary
from nexus.modules.m68.schemas import DecideIn, LogbookEntryOut, LogbookSummaryOut, ReturnIn, WeekIn


async def save(
    writer: Writer, internship: Internship, body: WeekIn, cipher: FieldCipher
) -> tuple[LogbookEntryOut, int]:
    auth = writer.auth
    db = auth.ctx.db
    existing = await db.scalar(select(LogbookEntry).where(LogbookEntry.client_id == body.client_id))
    status = "submitted" if body.submit else "draft"
    now = datetime.now(UTC)
    hours = Decimal(str(body.hours))
    if existing is not None:
        if not await db.scalar(service.own(auth).where(Internship.id == existing.internship_id)):
            raise not_found()
        if existing.internship_id != body.internship_id or existing.week_starting != body.week_starting:
            raise conflict()
        if existing.status in ("submitted", "approved"):
            plain = await service.entry_out(existing, cipher)
            if (
                not body.submit
                or plain.tasks != body.tasks
                or plain.learning != body.learning
                or existing.hours != hours
                or existing.device_id != body.device_id
            ):
                raise conflict()
            return await service.entry_out(existing, cipher), 200
        existing.tasks = await seal_text(cipher, internship.tenant_id, "logbook_entries.tasks", body.tasks)
        existing.learning = await seal_text(cipher, internship.tenant_id, "logbook_entries.learning", body.learning)
        existing.hours = hours
        existing.device_id = body.device_id
        existing.status = status
        existing.updated_at = now
        await writer.audit("logbookEntry", existing.id, "tasks", "learning", "hours", "deviceId", "status", "updatedAt")
        return await service.entry_out(existing, cipher), 200
    if internship.status != "active":
        raise conflict()
    if body.week_starting.weekday() != 0 or not internship.starts_on <= body.week_starting <= internship.ends_on:
        raise invalid_field("weekStarting")
    if await db.scalar(
        select(LogbookEntry.id).where(
            LogbookEntry.internship_id == internship.id, LogbookEntry.week_starting == body.week_starting
        )
    ):
        raise conflict()
    row = LogbookEntry(
        id=f"logbook-entry-{uuid4()}",
        tenant_id=internship.tenant_id,
        status=status,
        supervisor_comment=None,
        approved_at=None,
        created_at=now,
        updated_at=now,
        tasks=await seal_text(cipher, internship.tenant_id, "logbook_entries.tasks", body.tasks),
        learning=await seal_text(cipher, internship.tenant_id, "logbook_entries.learning", body.learning),
        **body.model_dump(exclude={"submit", "tasks", "learning"}),
    )
    db.add(row)
    await writer.audit("logbookEntry", row.id, *(to_camel(name) for name in LogbookEntryOut.model_fields))
    return await service.entry_out(row, cipher), 201


async def approve(writer: Writer, row: LogbookEntry, cipher: FieldCipher) -> LogbookEntryOut:
    if row.status != "submitted":
        raise conflict()
    row.status = "approved"
    row.approved_at = row.updated_at = datetime.now(UTC)
    row.supervisor_comment = None
    await writer.audit("logbookEntry", row.id, "status", "approvedAt", "supervisorComment", "updatedAt")
    return await service.entry_out(row, cipher)


async def return_week(writer: Writer, row: LogbookEntry, body: ReturnIn, cipher: FieldCipher) -> LogbookEntryOut:
    if row.status != "submitted":
        raise conflict()
    row.status = "returned"
    row.supervisor_comment = await seal_text(
        cipher, row.tenant_id, "logbook_entries.supervisor_comment", body.supervisor_comment
    )
    row.updated_at = datetime.now(UTC)
    await writer.audit("logbookEntry", row.id, "status", "supervisorComment", "updatedAt")
    return await service.entry_out(row, cipher)


async def decide(writer: Writer, row: LogbookSummary, body: DecideIn, cipher: FieldCipher) -> LogbookSummaryOut:
    if row.decision != "pending":
        raise conflict()
    row.decision = body.decision
    if body.decision == "edited":
        row.summary = await seal_text(cipher, row.tenant_id, "logbook_summaries.summary", body.summary)
    row.decided_by_staff_profile_id = writer.staff_id
    row.decided_at = datetime.now(UTC)
    await writer.audit(
        "logbookSummary",
        row.id,
        *(to_camel(name) for name in body.model_fields_set),
        "decidedByStaffProfileId",
        "decidedAt",
    )
    return await service.summary_out(row, cipher)
