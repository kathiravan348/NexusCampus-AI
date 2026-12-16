"""M88 statutory return run and archive legal hold writes with metadata-only audit events (NEX-484)."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime
from typing import TYPE_CHECKING
from uuid import uuid4

from sqlalchemy import func, or_, select, text

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.permissions import Authorized
from nexus.modules.m01.models import Institution
from nexus.modules.m47.service import _today, conflict, not_found
from nexus.modules.m88.models import ArchiveRecord, StatutoryReturnIssue, StatutoryReturnPack, StatutoryReturnRun

if TYPE_CHECKING:
    from nexus.modules.m88.write_router import LegalHoldIn, OutcomeIn, RunIn, SubmitIn

INVALID_FIELD = "Invalid statutory return or archive field"
VALIDATABLE = frozenset({"draft", "needs_fixes"})


def invalid_field(*paths: str) -> ApiError:
    details = [ApiErrorDetail(path=path, message=INVALID_FIELD) for path in paths]
    return ApiError(422, "invalid_request", "The request is not valid.", details)


def _timestamp(*previous: datetime | None) -> datetime:
    return max(datetime.now(UTC), *(value for value in previous if value is not None))


@dataclass(frozen=True)
class Writer:
    auth: Authorized
    staff_id: str | None

    async def lock[Row: (StatutoryReturnRun, ArchiveRecord)](self, model: type[Row], row_id: str) -> Row:
        if "\x00" in row_id:
            raise not_found()
        statement = select(model).where(model.id == row_id).with_for_update()
        row = await self.auth.ctx.db.scalar(statement.execution_options(populate_existing=True))
        if row is None:
            raise not_found()
        return row

    async def audit(self, target: str, action: str, row_id: str, *fields: str) -> None:
        ctx = self.auth.ctx
        await ctx.db.flush()
        await record_audit(
            ctx.db,
            ctx.tenant,
            AuditInput(
                action=f"m88.{target}.{action}",
                actor_kind="user",
                actor_id=ctx.user_id,
                target_type=target,
                target_id=row_id,
                changes=changes(*fields),
            ),
        )

    def staff(self) -> str:
        if self.staff_id is None:  # pragma: no cover - the route guard always resolves it
            raise not_found()
        return self.staff_id


async def start_run(writer: Writer, data: RunIn) -> tuple[StatutoryReturnRun, bool]:
    ctx = writer.auth.ctx
    tenant_id = ctx.tenant.tenant_id
    await ctx.db.execute(text("SELECT pg_advisory_xact_lock(hashtext(:key))"), {"key": f"m88.run:{tenant_id}"})
    existing = await ctx.db.scalar(select(StatutoryReturnRun).where(StatutoryReturnRun.client_id == data.client_id))
    if existing is not None:
        if existing.prepared_by_staff_profile_id != writer.staff():
            raise conflict()
        return existing, False
    today = await _today(writer.auth)
    pack = await ctx.db.scalar(
        select(StatutoryReturnPack).where(
            StatutoryReturnPack.id == data.pack_id,
            StatutoryReturnPack.effective_from <= today,
            or_(StatutoryReturnPack.effective_to.is_(None), StatutoryReturnPack.effective_to >= today),
        )
    )
    if pack is None:
        raise invalid_field("packId")
    institution = await ctx.db.scalar(select(Institution).where(Institution.id == data.institution_id))
    if institution is None or institution.type not in pack.institution_types:
        raise invalid_field("institutionId")
    open_run = await ctx.db.scalar(
        select(StatutoryReturnRun.id).where(
            StatutoryReturnRun.pack_id == pack.id,
            StatutoryReturnRun.institution_id == institution.id,
            StatutoryReturnRun.period_label == data.period_label,
            StatutoryReturnRun.status != "rejected",
        )
    )
    if open_run is not None:
        raise conflict()
    at = datetime.now(UTC)
    row = StatutoryReturnRun(
        id=f"srr-{uuid4()}",
        tenant_id=tenant_id,
        institution_id=institution.id,
        pack_id=pack.id,
        client_id=data.client_id,
        period_label=data.period_label,
        status="draft",
        prepared_by_staff_profile_id=writer.staff(),
        error_count=0,
        warning_count=0,
        output_file_id=None,
        submitted_by_staff_profile_id=None,
        submitted_at=None,
        authority_reference=None,
        rejection_note=None,
        created_at=at,
        updated_at=at,
    )
    ctx.db.add(row)
    fields = ("packId", "institutionId", "periodLabel", "status", "preparedByStaffProfileId")
    await writer.audit("statutoryReturnRun", "started", row.id, *fields)
    return row, True


async def validate_run(writer: Writer, row: StatutoryReturnRun) -> None:
    if row.status not in VALIDATABLE:
        raise conflict()
    result = await writer.auth.ctx.db.execute(
        select(StatutoryReturnIssue.severity, func.count())
        .where(StatutoryReturnIssue.run_id == row.id, StatutoryReturnIssue.resolved_at.is_(None))
        .group_by(StatutoryReturnIssue.severity)
    )
    counts: dict[str, int] = {severity: count for severity, count in result}
    errors, warnings = counts.get("error", 0), counts.get("warning", 0)
    row.status = "needs_fixes" if errors else "ready"
    row.error_count, row.warning_count = errors, warnings
    row.output_file_id = None if errors else f"srf-{uuid4()}"
    row.updated_at = _timestamp(row.updated_at, row.created_at)
    fields = ("status", "errorCount", "warningCount", "outputFileId", "updatedAt")
    await writer.audit("statutoryReturnRun", "validated", row.id, *fields)


async def submit_run(writer: Writer, row: StatutoryReturnRun, data: SubmitIn) -> None:
    if row.status != "ready":
        raise conflict()
    at = _timestamp(row.updated_at, row.created_at)
    row.status, row.submitted_by_staff_profile_id, row.submitted_at = "submitted", writer.staff(), at
    row.authority_reference, row.updated_at = data.authority_reference, at
    fields = ("status", "submittedByStaffProfileId", "submittedAt", "authorityReference", "updatedAt")
    await writer.audit("statutoryReturnRun", "submitted", row.id, *fields)


async def record_outcome(writer: Writer, row: StatutoryReturnRun, data: OutcomeIn) -> None:
    if row.status != "submitted":
        raise conflict()
    row.status, row.rejection_note = data.outcome, data.rejection_note
    row.updated_at = _timestamp(row.updated_at, row.submitted_at)
    await writer.audit("statutoryReturnRun", data.outcome, row.id, "status", "rejectionNote", "updatedAt")


async def set_legal_hold(writer: Writer, row: ArchiveRecord, data: LegalHoldIn) -> None:
    if row.retention_state == "crypto_shredded" or row.legal_hold == data.legal_hold:
        raise conflict()
    row.legal_hold, row.legal_hold_note = data.legal_hold, data.note
    row.updated_at = _timestamp(row.updated_at, row.created_at)
    action = "legalHoldSet" if data.legal_hold else "legalHoldLifted"
    await writer.audit("archiveRecord", action, row.id, "legalHold", "legalHoldNote", "updatedAt")
