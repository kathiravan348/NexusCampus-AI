"""M60 visitors & gate writes with field sealing and metadata-only audit events (NEX-607)."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import TYPE_CHECKING
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.fieldcrypto import FieldCipher
from nexus.core.permissions import Authorized
from nexus.core.vault import KeyDestroyed, key_name
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m47.service import _today, conflict, not_found
from nexus.modules.m60 import places
from nexus.modules.m60.models import GateLogEntry, GateRestriction, VisitorPass
from nexus.modules.m60.service import GATE_RECORD, VISITOR_MANAGE
from nexus.modules.m61.places import learner_within

if TYPE_CHECKING:
    from nexus.modules.m60.write_router import (
        GateLogEntryIn,
        GateRestrictionCreateIn,
        GateRestrictionEndIn,
        VisitorCheckInIn,
        VisitorDenyIn,
        VisitorPassCreateIn,
    )

INVALID_FIELD = "Invalid field"
FIVE_MINUTES = timedelta(minutes=5)


def invalid_field(*paths: str) -> ApiError:
    details = [ApiErrorDetail(path=path, message=INVALID_FIELD) for path in paths]
    return ApiError(422, "invalid_request", "The request is not valid.", details)


async def _seal(cipher: FieldCipher, tenant_id: str, field: str, value: str) -> str:
    try:
        return await cipher.encrypt(key_name(tenant_id, "tenant_data"), field, value)
    except KeyDestroyed:
        raise conflict() from None


def _check_transition_time(now: datetime, row: VisitorPass) -> None:
    floor = max(row.updated_at, row.checked_in_at or row.created_at)
    if now < floor:
        raise conflict()


@dataclass(frozen=True)
class Writer:
    auth: Authorized
    staff_id: str

    async def lock[Row: (VisitorPass, GateRestriction)](self, model: type[Row], row_id: str) -> Row:
        if "\x00" in row_id:
            raise not_found()
        here = places.reaches(self.auth, model, VISITOR_MANAGE)
        statement = select(model).where(model.id == row_id, here).with_for_update()
        row = await self.auth.ctx.db.scalar(statement.execution_options(populate_existing=True))
        if row is None:
            raise not_found()
        return row

    async def audit(
        self,
        target: str,
        action: str,
        row_id: str,
        *fields: str,
        sensitive: tuple[str, ...] = (),
    ) -> None:
        ctx = self.auth.ctx
        await ctx.db.flush()
        await record_audit(
            ctx.db,
            ctx.tenant,
            AuditInput(
                action=f"m60.{target}.{action}",
                actor_kind="user",
                actor_id=ctx.user_id,
                target_type=target,
                target_id=row_id,
                changes=changes(*fields, sensitive=sensitive),
            ),
        )


async def _staff_profile_exists(writer: Writer, profile_id: str) -> bool:
    if "\x00" in profile_id:
        return False
    found = await writer.auth.ctx.db.scalar(
        select(RoleProfile.id).where(RoleProfile.id == profile_id, RoleProfile.kind == "staff")
    )
    return found is not None


async def create_pass(writer: Writer, data: VisitorPassCreateIn) -> VisitorPass:
    if not await places.campus_within(writer.auth, data.campus_id, VISITOR_MANAGE):
        raise invalid_field("campusId")
    if data.host_staff_profile_id is not None and not await _staff_profile_exists(writer, data.host_staff_profile_id):
        raise invalid_field("hostStaffProfileId")

    ctx = writer.auth.ctx
    now = datetime.now(UTC)
    row = VisitorPass(
        id=f"visitor-pass-{uuid4()}",
        tenant_id=ctx.tenant.tenant_id,
        campus_id=data.campus_id,
        visitor_name=data.visitor_name,
        visitor_phone=data.visitor_phone,
        organisation=data.organisation,
        kind=data.kind,
        purpose=data.purpose,
        host_staff_profile_id=data.host_staff_profile_id,
        expected_from=data.expected_from,
        expected_to=data.expected_to,
        status="pre_registered",
        id_document_kind=None,
        id_document_last4=None,
        badge_number=None,
        photo_file_id=None,
        checked_in_at=None,
        checked_out_at=None,
        denied_reason=None,
        denied_at=None,
        created_by_staff_profile_id=writer.staff_id,
        created_at=now,
        updated_at=now,
    )
    ctx.db.add(row)
    await writer.audit(
        "visitorPass",
        "created",
        row.id,
        "campusId",
        "kind",
        "hostStaffProfileId",
        "expectedFrom",
        "expectedTo",
        "status",
        sensitive=("visitorName", "visitorPhone", "organisation", "purpose"),
    )
    return row


async def check_in_pass(writer: Writer, row: VisitorPass, data: VisitorCheckInIn) -> None:
    if row.status != "pre_registered":
        raise conflict()
    now = datetime.now(UTC)
    _check_transition_time(now, row)
    row.status = "checked_in"
    row.id_document_kind = data.id_document_kind
    row.id_document_last4 = data.id_document_last4
    row.badge_number = data.badge_number
    row.checked_in_at = now
    row.updated_at = now
    await writer.audit(
        "visitorPass",
        "checkedIn",
        row.id,
        "status",
        "idDocumentKind",
        "badgeNumber",
        "checkedInAt",
        "updatedAt",
        sensitive=("idDocumentLast4",),
    )


async def check_out_pass(writer: Writer, row: VisitorPass) -> None:
    if row.status != "checked_in":
        raise conflict()
    now = datetime.now(UTC)
    _check_transition_time(now, row)
    row.status = "checked_out"
    row.checked_out_at = now
    row.updated_at = now
    await writer.audit("visitorPass", "checkedOut", row.id, "status", "checkedOutAt", "updatedAt")


async def deny_pass(writer: Writer, row: VisitorPass, data: VisitorDenyIn, cipher: FieldCipher) -> None:
    if row.status != "pre_registered":
        raise conflict()
    now = datetime.now(UTC)
    _check_transition_time(now, row)
    sealed = await _seal(cipher, writer.auth.ctx.tenant.tenant_id, "visitor_passes.denied_reason", data.reason)
    row.status = "denied"
    row.denied_reason = sealed
    row.denied_at = row.updated_at = now
    await writer.audit(
        "visitorPass",
        "denied",
        row.id,
        "status",
        "deniedAt",
        "updatedAt",
        sensitive=("deniedReason",),
    )


async def cancel_pass(writer: Writer, row: VisitorPass) -> None:
    if row.status != "pre_registered":
        raise conflict()
    now = datetime.now(UTC)
    _check_transition_time(now, row)
    row.status = "cancelled"
    row.updated_at = now
    await writer.audit("visitorPass", "cancelled", row.id, "status", "updatedAt")


def _constraint_name(exc: IntegrityError) -> str:
    diag = getattr(exc.orig, "diag", None)
    return str(getattr(diag, "constraint_name", "") or "")


async def _subject_exists(writer: Writer, kind: str, ref_id: str | None) -> bool:
    if kind == "vehicle":
        return True
    if ref_id is None or "\x00" in ref_id:
        return False
    db = writer.auth.ctx.db
    if kind == "visitor":
        return await db.scalar(select(VisitorPass.id).where(VisitorPass.id == ref_id)) is not None
    return await db.scalar(select(RoleProfile.id).where(RoleProfile.id == ref_id, RoleProfile.kind == kind)) is not None


async def record_gate_entry(writer: Writer, data: GateLogEntryIn) -> tuple[GateLogEntry, bool]:
    ctx = writer.auth.ctx
    existing = await ctx.db.scalar(select(GateLogEntry).where(GateLogEntry.client_id == data.client_id))
    if existing is not None:
        if existing.recorded_by_staff_profile_id != writer.staff_id or existing.device_id != data.device_id:
            raise conflict()
        return existing, False

    now = datetime.now(UTC)
    if data.at - now > FIVE_MINUTES:
        raise invalid_field("at")
    if not await places.campus_within(writer.auth, data.campus_id, GATE_RECORD):
        raise invalid_field("campusId")
    if not await _subject_exists(writer, data.subject_kind, data.subject_ref_id):
        raise invalid_field("subjectRefId")

    if data.corrects_entry_id is not None:
        if "\x00" in data.corrects_entry_id:
            raise invalid_field("correctsEntryId")
        target = await ctx.db.scalar(
            select(GateLogEntry.id).where(
                GateLogEntry.id == data.corrects_entry_id, places.reaches(writer.auth, GateLogEntry, GATE_RECORD)
            )
        )
        if target is None:
            raise invalid_field("correctsEntryId")
        already = await ctx.db.scalar(
            select(GateLogEntry.id).where(GateLogEntry.corrects_entry_id == data.corrects_entry_id)
        )
        if already is not None:
            raise conflict()

    row = GateLogEntry(
        id=f"gate-log-{uuid4()}",
        tenant_id=ctx.tenant.tenant_id,
        campus_id=data.campus_id,
        gate_id=data.gate_id,
        at=data.at,
        direction=data.direction,
        subject_kind=data.subject_kind,
        subject_ref_id=data.subject_ref_id,
        vehicle_plate=data.vehicle_plate,
        method=data.method,
        corrects_entry_id=data.corrects_entry_id,
        client_id=data.client_id,
        device_id=data.device_id,
        recorded_by_staff_profile_id=writer.staff_id,
    )
    try:
        async with ctx.db.begin_nested():
            ctx.db.add(row)
            await ctx.db.flush()
    except IntegrityError as exc:
        cname = _constraint_name(exc)
        if cname == "uq_gate_log_entries_tenant_client_id":
            stored = await ctx.db.scalar(select(GateLogEntry).where(GateLogEntry.client_id == data.client_id))
            if stored is not None:
                if stored.recorded_by_staff_profile_id != writer.staff_id or stored.device_id != data.device_id:
                    raise conflict() from None
                return stored, False
        if cname == "uq_gate_log_entries_tenant_corrects":
            raise conflict() from None
        raise

    await writer.audit(
        "gateLogEntry",
        "recorded",
        row.id,
        "campusId",
        "gateId",
        "at",
        "direction",
        "subjectKind",
        "method",
        "correctsEntryId",
        sensitive=("subjectRefId", "vehiclePlate"),
    )
    return row, True


async def create_restriction(writer: Writer, data: GateRestrictionCreateIn, cipher: FieldCipher) -> GateRestriction:
    ctx = writer.auth.ctx
    if data.learner_id is not None:
        if "\x00" in data.learner_id:
            raise invalid_field("learnerId")
        if not await learner_within(writer.auth, data.learner_id, VISITOR_MANAGE):
            raise invalid_field("learnerId")

    sealed = await _seal(cipher, ctx.tenant.tenant_id, "gate_restrictions.note", data.note)
    row = GateRestriction(
        id=f"gate-restriction-{uuid4()}",
        tenant_id=ctx.tenant.tenant_id,
        kind=data.kind,
        subject_name=data.subject_name,
        learner_id=data.learner_id,
        note=sealed,
        active_from=data.active_from,
        active_to=data.active_to,
        created_by_staff_profile_id=writer.staff_id,
        created_at=datetime.now(UTC),
    )
    ctx.db.add(row)
    await writer.audit(
        "gateRestriction",
        "created",
        row.id,
        "kind",
        "learnerId",
        "activeFrom",
        "activeTo",
        sensitive=("subjectName", "note"),
    )
    return row


async def end_restriction(writer: Writer, row: GateRestriction, data: GateRestrictionEndIn) -> None:
    today = await _today(writer.auth)
    if row.active_to is not None and (row.active_to <= today or data.active_to >= row.active_to):
        raise conflict()
    if data.active_to < row.active_from:
        raise invalid_field("activeTo")
    row.active_to = data.active_to
    await writer.audit("gateRestriction", "ended", row.id, "activeTo")
