"""Library access and atomic circulation. All mutations of a title share one transaction lock."""

import hashlib
import json
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from math import floor
from zoneinfo import ZoneInfo

from pydantic import TypeAdapter, ValidationError
from sqlalchemy import func, or_, select, update

from nexus.core.audit import AuditInput, record_audit
from nexus.core.errors import ApiError
from nexus.core.ids import new_id
from nexus.core.permissions import Authorized
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m30.service import not_found
from nexus.modules.m34.service import require_key
from nexus.modules.m39.models import CatalogueRecord, Hold, LibraryCopy, Loan
from nexus.modules.m39.schemas import ClientId, HoldPlaceIn, LoanIssueIn, fields, invalid, parse

READ = "m39.library.read"
MANAGE = "m39.circulation.manage"
OPEN = ("waiting", "ready")


def _now() -> datetime:
    return datetime.now(UTC)


def forbidden() -> ApiError:
    return ApiError(403, "forbidden", "Your role does not allow this.")


def conflict() -> ApiError:
    return ApiError(409, "conflict", "The circulation record cannot be changed.")


@dataclass
class Scope:
    history: set[str]
    children: set[str]
    writable: set[str]
    staff: str | None


@dataclass
class Writer:
    auth: Authorized
    view: Scope
    now: datetime
    zone: ZoneInfo

    @property
    def today(self) -> date:
        return self.now.astimezone(self.zone).date()

    async def lock(self, *parts: str) -> None:
        # Lock in request, client, title order. Unrelated titles remain independent.
        digest = _digest("m39", self.auth.ctx.tenant.tenant_id, *parts)
        key = int.from_bytes(bytes.fromhex(digest)[:8], signed=True, byteorder="big")
        await self.auth.ctx.db.execute(select(func.pg_advisory_xact_lock(key)))

    async def audit(self, action: str, row: Loan | Hold) -> None:
        await self.auth.ctx.db.flush()
        await record_audit(
            self.auth.ctx.db,
            self.auth.ctx.tenant,
            AuditInput(
                action=action,
                actor_kind="user",
                actor_id=self.auth.ctx.user_id,
                target_type="loan" if isinstance(row, Loan) else "hold",
                target_id=row.id,
                changes=(),
            ),
        )


def _digest(*parts: str) -> str:
    return hashlib.sha256(json.dumps(parts, separators=(",", ":")).encode()).hexdigest()


def _id(raw: dict[str, object], name: str) -> str | None:
    value = raw.get(name)
    return value if isinstance(value, str) and 1 <= len(value) <= 128 else None


async def _borrower(w: Writer, profile_id: str) -> RoleProfile:
    profile = await w.auth.ctx.db.scalar(
        select(RoleProfile).where(
            RoleProfile.id == profile_id,
            RoleProfile.kind.in_(("staff", "learner")),
            RoleProfile.status == "active",
            RoleProfile.effective_from <= w.today,
            or_(RoleProfile.effective_to.is_(None), RoleProfile.effective_to >= w.today),
        )
    )
    if profile is None:
        raise invalid("borrowerProfileId")
    return profile


async def _next(w: Writer, record: str) -> bool:
    hold = await w.auth.ctx.db.scalar(
        select(Hold).where(Hold.record_id == record, Hold.status == "waiting").order_by(Hold.position, Hold.id).limit(1)
    )
    if hold is None:
        return False
    hold.status, hold.ready_until = "ready", w.now + timedelta(days=3)
    return True


async def _close(w: Writer, hold: Hold, status: str) -> None:
    hold.status, hold.ready_until = status, None
    await w.auth.ctx.db.flush()
    await w.auth.ctx.db.execute(
        update(Hold)
        .where(Hold.record_id == hold.record_id, Hold.status.in_(OPEN), Hold.position > hold.position)
        .values(position=Hold.position - 1)
    )


async def _kept(w: Writer, record: str) -> None:
    copy = await w.auth.ctx.db.scalar(
        select(LibraryCopy)
        .where(LibraryCopy.record_id == record, LibraryCopy.status == "on_hold")
        .order_by(LibraryCopy.id)
        .limit(1)
    )
    if copy is not None and not await _next(w, record):
        copy.status = "available"


async def issue(w: Writer, key: str | None, body: bytes) -> tuple[Loan, bool]:
    auth, db = w.auth, w.auth.ctx.db
    raw = fields(body)
    copy_id = _id(raw, "copyId")
    copy = await db.get(LibraryCopy, copy_id) if copy_id is not None else None
    if copy_id is not None and copy is None:
        raise not_found()
    checked = require_key(key.strip() if key else None)
    await w.lock("issue", auth.ctx.user_id, checked)
    saved = await db.scalar(select(Loan).where(Loan.request_user_id == auth.ctx.user_id, Loan.request_key == checked))
    if saved is not None:
        return saved, False
    try:
        client = TypeAdapter(ClientId).validate_python(raw.get("clientId")).lower()
    except ValidationError:
        pass
    else:
        await w.lock("client", client)
        saved = await db.scalar(select(Loan).where(Loan.client_id == client))
        if saved is not None:
            return saved, False
    data = parse(LoanIssueIn, body)
    borrower = await _borrower(w, data.borrower_profile_id)
    if not w.today <= data.due_on <= w.today + timedelta(days=120):
        raise invalid("dueOn")
    if copy is None:
        raise not_found()
    await w.lock("title", copy.record_id)
    await db.refresh(copy)
    ready = await db.scalar(
        select(Hold)
        .where(Hold.record_id == copy.record_id, Hold.borrower_profile_id == borrower.id, Hold.status == "ready")
        .order_by(Hold.position, Hold.id)
        .limit(1)
    )
    if w.view.staff is None or not (copy.status == "available" or (copy.status == "on_hold" and ready is not None)):
        raise conflict()
    if data.due_on < w.now.astimezone(UTC).date():
        raise invalid("dueOn")
    if ready is not None:
        await _close(w, ready, "fulfilled")
        if copy.status == "available":
            await _kept(w, copy.record_id)
    copy.status = "on_loan"
    loan = Loan(
        id=new_id("loan"),
        tenant_id=auth.ctx.tenant.tenant_id,
        copy_id=copy.id,
        borrower_profile_id=borrower.id,
        borrower_kind=borrower.kind,
        issued_at=w.now,
        due_on=data.due_on,
        renewals=0,
        status="active",
        returned_at=None,
        issued_by_staff_profile_id=w.view.staff,
        client_id=data.client_id.lower(),
        device_id=data.device_id,
        request_key=checked,
        request_user_id=auth.ctx.user_id,
    )
    db.add(loan)
    await w.audit("m39.loan.issued", loan)
    return loan, True


async def loan_action(w: Writer, loan_id: str, key: str | None, *, renew: bool) -> Loan:
    db = w.auth.ctx.db
    loan = await db.scalar(select(Loan).where(Loan.id == loan_id, Loan.borrower_profile_id.in_(w.view.writable)))
    if loan is None:
        raise not_found()
    checked = require_key(key.strip() if key else None)
    copy = await db.get(LibraryCopy, loan.copy_id)
    if copy is None:
        raise not_found()
    await w.lock("title", copy.record_id)
    await db.refresh(loan)
    await db.refresh(copy)
    action = "m39.loan.renewed" if renew else "m39.loan.returned"
    replay = _digest(w.auth.ctx.user_id, action, checked)
    if replay in loan.action_keys:
        return loan
    if renew:
        waiting = await db.scalar(
            select(Hold.id).where(Hold.record_id == copy.record_id, Hold.status == "waiting").limit(1)
        )
        if loan.status != "active" or loan.renewals >= 3 or waiting is not None:
            raise conflict()
        days = (loan.due_on - loan.issued_at.astimezone(w.zone).date()).days
        loan.due_on += timedelta(days=max(1, floor(days / (loan.renewals + 1) + 0.5)))
        loan.renewals += 1
    else:
        if loan.status not in ("active", "overdue") or w.now < loan.issued_at:
            raise conflict()
        loan.status, loan.returned_at = "returned", w.now
        copy.status = "on_hold" if await _next(w, copy.record_id) else "available"
    loan.action_keys = [*loan.action_keys, replay]
    await w.audit(action, loan)
    return loan


async def place(w: Writer, key: str | None, body: bytes) -> tuple[Hold, bool]:
    db, ctx = w.auth.ctx.db, w.auth.ctx
    raw = fields(body)
    record_id, borrower_id = _id(raw, "recordId"), _id(raw, "borrowerProfileId")
    if record_id is not None and await db.get(CatalogueRecord, record_id) is None:
        raise not_found()
    if borrower_id is not None and borrower_id not in w.view.writable:
        raise not_found()
    checked = require_key(key.strip() if key else None)
    await w.lock("place", ctx.user_id, checked)
    saved = await db.scalar(select(Hold).where(Hold.request_user_id == ctx.user_id, Hold.request_key == checked))
    if saved is not None:
        if saved.borrower_profile_id not in w.view.writable:
            raise not_found()
        return saved, False
    data = parse(HoldPlaceIn, body)
    await w.lock("title", data.record_id)
    record = await db.get(CatalogueRecord, data.record_id)
    if record is None:
        raise not_found()
    profile = await _borrower(w, data.borrower_profile_id)
    shelf = await db.scalar(
        select(LibraryCopy.id).where(LibraryCopy.record_id == record.id, LibraryCopy.status == "available").limit(1)
    )
    queue = select(Hold).where(Hold.record_id == record.id, Hold.status.in_(OPEN))
    duplicate = await db.scalar(queue.where(Hold.borrower_profile_id == profile.id).limit(1))
    if record.digital_access is not None or shelf is not None or duplicate is not None:
        raise conflict()
    count = (await db.execute(select(func.count()).select_from(queue.subquery()))).scalar_one()
    hold = Hold(
        id=new_id("hold"),
        tenant_id=ctx.tenant.tenant_id,
        record_id=record.id,
        borrower_profile_id=profile.id,
        placed_at=w.now,
        position=count + 1,
        status="waiting",
        request_key=checked,
        request_user_id=ctx.user_id,
    )
    db.add(hold)
    await w.audit("m39.hold.placed", hold)
    return hold, True


async def cancel(w: Writer, hold_id: str, key: str | None) -> Hold:
    db = w.auth.ctx.db
    hold = await db.scalar(select(Hold).where(Hold.id == hold_id, Hold.borrower_profile_id.in_(w.view.writable)))
    if hold is None:
        raise not_found()
    checked = require_key(key.strip() if key else None)
    await w.lock("title", hold.record_id)
    await db.refresh(hold)
    replay = _digest(w.auth.ctx.user_id, "m39.hold.cancelled", checked)
    if replay in hold.action_keys:
        return hold
    if hold.status not in OPEN:
        raise conflict()
    was_ready = hold.status == "ready"
    await _close(w, hold, "cancelled")
    if was_ready:
        await _kept(w, hold.record_id)
    hold.action_keys = [*hold.action_keys, replay]
    await w.audit("m39.hold.cancelled", hold)
    return hold
