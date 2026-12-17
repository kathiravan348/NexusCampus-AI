"""M49 writes (rules and order as `m49-writes.ts`, NEX-465): L2 clock in / out (`clientId` dedupe), L1 leave writes.

Order: guard (module, permission, key replay) → own active staff profile (`403`) → row (`404`; deciding your own
request `403`) → `Idempotency-Key` (`400`) → body (`422`, field paths only) → state (`409`). Leave balances move in
the same transaction under a per-person advisory lock. Reasons are sealed (`field_health`, D175) and never written to
audit, logs or errors; audit rows carry field names only.
"""

import hashlib
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Annotated, Literal, Self
from uuid import UUID

from pydantic import AwareDatetime, Field, StringConstraints, TypeAdapter, ValidationError, model_validator
from sqlalchemy import func, select

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.fieldcrypto import FieldCipher
from nexus.core.ids import new_id
from nexus.core.permissions import Authorized
from nexus.core.schemas import Contract
from nexus.modules.m47.service import conflict, forbidden, not_found, own_active_staff, parse, require_key
from nexus.modules.m49 import service
from nexus.modules.m49.models import LeaveBalance, LeaveType, StaffClockEvent, StaffLeaveRequest
from nexus.modules.m49.schemas import StaffClockEventOut, StaffLeaveRequestOut

CLOCK = "m49.attendance.clock"
INVALID_FIELD = "Invalid attendance or leave field"
Text500 = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]
Id = Annotated[str, StringConstraints(min_length=1, max_length=128)]


def invalid(*paths: str) -> ApiError:
    details = [ApiErrorDetail(path=path, message=INVALID_FIELD) for path in paths]
    return ApiError(422, "invalid_request", "The request is not valid.", details)


def _parse[In: Contract](schema: type[In], body: bytes) -> In:
    try:
        return parse(schema, body)
    except ApiError as exc:
        raise invalid(*[detail.path for detail in exc.details or []]) from None


class ClockEventIn(Contract):
    client_id: UUID
    kind: Literal["in", "out"]
    at: AwareDatetime
    method: Literal["app", "kiosk_qr", "nfc"]
    device_id: Id | None


class LeaveRequestIn(Contract):
    leave_type_id: Id
    from_: date = Field(alias="from")
    to: date
    half_day: Literal["none", "first_half", "second_half"]
    reason: Text500 | None
    cover_needed: bool

    @model_validator(mode="after")
    def _dates(self) -> Self:
        paths = ["to"] if self.to < self.from_ else []
        if self.half_day != "none" and self.from_ != self.to:
            paths.append("halfDay")
        if paths:
            raise ValueError(",".join(paths))
        return self


class LeaveDecisionIn(Contract):
    decision: Literal["approved", "rejected"]
    note: Text500 | None

    @model_validator(mode="after")
    def _note(self) -> Self:
        if self.decision == "rejected" and self.note is None:
            raise ValueError("note")
        return self


def _checked[In: Contract](schema: type[In], body: bytes) -> In:
    """`_parse` plus the contract's refinements, reported on their own field path."""
    try:
        return schema.model_validate_json(body or b"null")
    except ValidationError as exc:
        refine = [e for e in exc.errors(include_input=False) if e["type"] == "value_error" and not e["loc"]]
        if refine and len(refine) == len(exc.errors()):
            raise invalid(*[path for e in refine for path in str(e["ctx"]["error"]).split(",")]) from None
    return _parse(schema, body)


async def _lock(auth: Authorized, *parts: str) -> None:
    digest = hashlib.sha256("\x1f".join(("m49", auth.ctx.tenant.tenant_id, *parts)).encode()).digest()
    await auth.ctx.db.execute(select(func.pg_advisory_xact_lock(int.from_bytes(digest[:8], "big", signed=True))))


async def _audit(auth: Authorized, action: str, target_type: str, target_id: str, fields: list[str]) -> None:
    entry = AuditInput(
        action=f"m49.{target_type}.{action}",
        actor_kind="user",
        actor_id=auth.ctx.user_id,
        target_type=target_type,
        target_id=target_id,
        changes=changes(*fields),
    )
    await record_audit(auth.ctx.db, auth.ctx.tenant, entry)


async def record_clock(auth: Authorized, key: str | None, body: bytes) -> tuple[StaffClockEventOut, bool]:
    staff = await own_active_staff(auth)
    require_key(key)
    db = auth.ctx.db
    try:
        raw = TypeAdapter(dict[str, object]).validate_json(body or b"null").get("clientId")
        client = TypeAdapter(UUID).validate_python(raw)
    except ValidationError:
        pass
    else:
        await _lock(auth, "clock", str(client))
        saved = await db.scalar(select(StaffClockEvent).where(StaffClockEvent.client_id == client))
        if saved is not None:
            if saved.staff_profile_id != staff:
                raise conflict()
            return StaffClockEventOut.model_validate(saved, from_attributes=True), False
    data = _parse(ClockEventIn, body)
    now = datetime.now(UTC)
    if data.at - now > timedelta(minutes=5):
        raise invalid("at")
    await _lock(auth, "clock", str(data.client_id))
    row = StaffClockEvent(
        id=new_id("clock"),
        tenant_id=auth.ctx.tenant.tenant_id,
        client_id=data.client_id,
        staff_profile_id=staff,
        kind=data.kind,
        at=data.at,
        method=data.method,
        device_id=data.device_id,
        recorded_by_staff_profile_id=None,
        manual_reason=None,
        geofence="not_checked",
        created_at=now,
    )
    db.add(row)
    await db.flush()
    await _audit(auth, "recorded", "staffClockEvent", row.id, ["kind", "at", "method"])
    return StaffClockEventOut.model_validate(row, from_attributes=True), True


async def _move_balance(auth: Authorized, row: StaffLeaveRequest, pending: Decimal, taken: Decimal) -> None:
    balance = await auth.ctx.db.scalar(
        select(LeaveBalance)
        .where(
            LeaveBalance.staff_profile_id == row.staff_profile_id,
            LeaveBalance.leave_type_id == row.leave_type_id,
            LeaveBalance.year == row.from_.year,
        )
        .with_for_update()
    )
    if balance is None:
        return
    balance.pending += pending
    balance.taken += taken
    if balance.pending < 0 or balance.taken < 0:
        raise conflict()
    balance.available = balance.granted + balance.carried_forward - balance.taken - balance.pending


async def apply_leave(auth: Authorized, key: str | None, body: bytes, cipher: FieldCipher) -> StaffLeaveRequestOut:
    staff = await own_active_staff(auth)
    require_key(key)
    data = _checked(LeaveRequestIn, body)
    db = auth.ctx.db
    leave_type = await db.scalar(
        select(LeaveType).where(LeaveType.id == data.leave_type_id, LeaveType.active.is_(True))
    )
    if leave_type is None:
        raise invalid("leaveTypeId")
    if data.half_day != "none" and not leave_type.half_day_allowed:
        raise invalid("halfDay")
    days = Decimal((data.to - data.from_).days + 1) if data.half_day == "none" else Decimal("0.5")
    if days > 365:
        raise invalid("to")
    await _lock(auth, "leave", staff)
    overlap = await db.scalar(
        select(StaffLeaveRequest.id)
        .where(
            StaffLeaveRequest.staff_profile_id == staff,
            StaffLeaveRequest.status.in_(("pending", "approved")),
            StaffLeaveRequest.from_ <= data.to,
            StaffLeaveRequest.to >= data.from_,
        )
        .limit(1)
    )
    balance = await db.scalar(
        select(LeaveBalance)
        .where(
            LeaveBalance.staff_profile_id == staff,
            LeaveBalance.leave_type_id == leave_type.id,
            LeaveBalance.year == data.from_.year,
        )
        .with_for_update()
    )
    if overlap is not None or balance is None or balance.available < days:
        raise conflict()
    now = datetime.now(UTC)
    reason = None if data.reason is None else await service.seal_reason(cipher, auth.ctx.tenant.tenant_id, data.reason)
    row = StaffLeaveRequest(
        id=new_id("leave"),
        tenant_id=auth.ctx.tenant.tenant_id,
        staff_profile_id=staff,
        leave_type_id=leave_type.id,
        from_=data.from_,
        to=data.to,
        half_day=data.half_day,
        days=days,
        reason=reason,
        cover_needed=data.cover_needed,
        document=None,
        status="pending",
        decided_by_staff_profile_id=None,
        decided_at=None,
        decision_note=None,
        created_at=now,
        updated_at=now,
    )
    db.add(row)
    await db.flush()
    await _move_balance(auth, row, days, Decimal(0))
    await _audit(auth, "applied", "staffLeaveRequest", row.id, ["leaveTypeId", "from", "to", "halfDay", "reason"])
    return await service.reveal(auth, row, staff, cipher)


async def _locked_request(auth: Authorized, request_id: str) -> StaffLeaveRequest:
    row = await auth.ctx.db.scalar(
        select(StaffLeaveRequest).where(StaffLeaveRequest.id == request_id).with_for_update()
    )
    if row is None:
        raise not_found()
    await _lock(auth, "leave", row.staff_profile_id)
    return row


async def cancel_leave(auth: Authorized, request_id: str, key: str | None, cipher: FieldCipher) -> StaffLeaveRequestOut:
    staff = await own_active_staff(auth)
    row = await _locked_request(auth, request_id)
    if row.staff_profile_id != staff:
        raise not_found()
    require_key(key)
    if row.status != "pending":
        raise conflict()
    row.status = "cancelled"
    row.updated_at = datetime.now(UTC)
    await _move_balance(auth, row, -row.days, Decimal(0))
    await auth.ctx.db.flush()
    await _audit(auth, "cancelled", "staffLeaveRequest", row.id, ["status"])
    return await service.reveal(auth, row, staff, cipher)


async def decide_leave(
    auth: Authorized, request_id: str, key: str | None, body: bytes, cipher: FieldCipher
) -> StaffLeaveRequestOut:
    staff = await own_active_staff(auth)
    row = await _locked_request(auth, request_id)
    if row.staff_profile_id == staff:
        raise forbidden()
    require_key(key)
    data = _checked(LeaveDecisionIn, body)
    if row.status != "pending":
        raise conflict()
    now = datetime.now(UTC)
    row.status = data.decision
    row.decided_by_staff_profile_id = staff
    row.decided_at = now
    tenant = auth.ctx.tenant.tenant_id
    row.decision_note = None if data.note is None else await service.seal_note(cipher, tenant, data.note)
    row.updated_at = now
    await _move_balance(auth, row, -row.days, row.days if data.decision == "approved" else Decimal(0))
    await auth.ctx.db.flush()
    await _audit(auth, "decided", "staffLeaveRequest", row.id, ["status", "decisionNote"])
    return await service.reveal(auth, row, staff, cipher)
