"""M49 reads (scoping, redaction and errors as `m49.ts`, NEX-441).

Attendance rows: everyone's with `m49.policy.manage`, else the caller's own staff profile only. Leave rows: everyone's
with manage or `m49.leave.approve`. A leave `reason` (sealed under `field_health`, D175) and `document` are returned
only to the request's owner or an approver; the approver's `decisionNote` is sealed under the same key (D190) and
returned to everyone who sees the row. An unreadable reason or note is `null`. Neither is ever logged.
"""

from typing import Any

from sqlalchemy import func, select

from nexus.core.fieldcrypto import FieldCipher, FieldUnreadable
from nexus.core.pagination import Page, PageQuery
from nexus.core.permissions import Authorized
from nexus.core.vault import KeyDestroyed, key_name
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m47.service import not_found, read_page
from nexus.modules.m49.models import StaffLeaveRequest
from nexus.modules.m49.schemas import StaffLeaveRequestOut

ATTENDANCE = "m49.attendance.read"
LEAVE = "m49.leave.request"
MANAGE = "m49.policy.manage"
APPROVE = "m49.leave.approve"
REASON_FIELD = "staff_leave_requests.reason"
NOTE_FIELD = "staff_leave_requests.decision_note"


async def seal_reason(cipher: FieldCipher, tenant_id: str, reason: str) -> str:
    return await cipher.encrypt(key_name(tenant_id, "field_health"), REASON_FIELD, reason)


async def seal_note(cipher: FieldCipher, tenant_id: str, note: str) -> str:
    return await cipher.encrypt(key_name(tenant_id, "field_health"), NOTE_FIELD, note)


async def _unseal(cipher: FieldCipher, tenant_id: str, field: str, value: str | None) -> str | None:
    if value is None:
        return None
    try:
        return await cipher.decrypt(key_name(tenant_id, "field_health"), field, value)
    except (FieldUnreadable, KeyDestroyed):
        return None


async def own_staff(auth: Authorized) -> str | None:
    """The caller's staff profile (the mock's `ownStaffProfileId`: any status)."""
    return await auth.ctx.db.scalar(
        select(RoleProfile.id)
        .where(RoleProfile.person_id == auth.ctx.person_id, RoleProfile.kind == "staff")
        .order_by(RoleProfile.id)
        .limit(1)
    )


def sees_all_leave(auth: Authorized) -> bool:
    return auth.grants.has(MANAGE) or auth.grants.has(APPROVE)


async def scoped(auth: Authorized, statement: Any, model: Any, requested: str | None, sees_all: bool) -> Any:
    """`statement` limited to what the caller may see (`None` = nothing), `404` for a filter they may not use."""
    if sees_all:
        if requested is None:
            return statement
        known = await auth.ctx.db.scalar(
            select(RoleProfile.id).where(RoleProfile.id == requested, RoleProfile.kind == "staff")
        )
        if known is None:
            raise not_found()
        return statement.where(model.staff_profile_id == requested)
    own = await own_staff(auth)
    if requested is not None and requested != own:
        raise not_found()
    return None if own is None else statement.where(model.staff_profile_id == own)


async def scoped_page(
    auth: Authorized, page: PageQuery, statement: Any, model: Any, schema: Any, requested: str | None, sees_all: bool
) -> Page[Any]:
    limited = await scoped(auth, statement, model, requested, sees_all)
    if limited is None:
        return Page.of([], 0, page)
    return await read_page(auth, limited, schema, page)


async def reveal(
    auth: Authorized, row: StaffLeaveRequest, own: str | None, cipher: FieldCipher
) -> StaffLeaveRequestOut:
    values = {name: getattr(row, name) for name in StaffLeaveRequestOut.model_fields}
    if row.staff_profile_id != own and not auth.grants.has(APPROVE):
        values["reason"] = values["document"] = None
    else:
        values["reason"] = await _unseal(cipher, row.tenant_id, REASON_FIELD, row.reason)
    values["decision_note"] = await _unseal(cipher, row.tenant_id, NOTE_FIELD, row.decision_note)
    return StaffLeaveRequestOut.model_validate(values)


async def leave_page(
    auth: Authorized, page: PageQuery, requested: str | None, cipher: FieldCipher, status: str | None = None
) -> Page[StaffLeaveRequestOut]:
    """The latest leave first; of the requests that wait, the one that begins next."""
    start = StaffLeaveRequest.from_
    base = select(StaffLeaveRequest).order_by(start if status == "pending" else start.desc(), StaffLeaveRequest.id)
    if status is not None:
        base = base.where(StaffLeaveRequest.status == status)
    statement = await scoped(auth, base, StaffLeaveRequest, requested, sees_all_leave(auth))
    if statement is None:
        return Page.of([], 0, page)
    db = auth.ctx.db
    total = (await db.execute(select(func.count()).select_from(statement.order_by(None).subquery()))).scalar_one()
    rows = await db.scalars(statement.limit(page.page_size).offset(page.offset))
    own = await own_staff(auth)
    return Page.of([await reveal(auth, row, own, cipher) for row in rows], total, page)


async def leave_request(auth: Authorized, request_id: str, cipher: FieldCipher) -> StaffLeaveRequestOut:
    row = await auth.ctx.db.scalar(select(StaffLeaveRequest).where(StaffLeaveRequest.id == request_id))
    own = await own_staff(auth)
    if row is None or (not sees_all_leave(auth) and row.staff_profile_id != own):
        raise not_found()
    return await reveal(auth, row, own, cipher)
