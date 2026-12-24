"""M47 staff records and positions: the staff list with names, create and edit (NEX-790).

The caller owns the transaction. A record belongs to one staff profile, and its writer must hold the right where that
person works. Audit rows carry field names only (V-7).
"""

from collections.abc import Sequence
from typing import Any

from sqlalchemy import and_, false, func, or_, select, text
from sqlalchemy.exc import IntegrityError

from nexus.core.ids import new_id
from nexus.core.pagination import Page, PageQuery
from nexus.core.permissions import Authorized
from nexus.modules.m01.models import Institution
from nexus.modules.m02.models import Person, RoleProfile
from nexus.modules.m47 import service
from nexus.modules.m47.models import Position, StaffEmployment
from nexus.modules.m47.schemas import (
    PositionIn,
    PositionOut,
    RecordFields,
    StaffEmploymentOut,
    StaffMemberOut,
    StaffRecordIn,
    StaffRecordUpdateIn,
)
from nexus.modules.m47.service import _audit, _locked, _now, _today

#: A chain of managers longer than this is taken for a loop.
MAX_MANAGERS = 50


async def member_page(auth: Authorized, page: PageQuery) -> Page[StaffMemberOut]:
    """Staff profiles with names, only for the places where the caller holds the read right."""
    scopes = auth.grants.scopes(service.READ)
    within = {kind: [s.target_id for s in scopes if s.kind == kind] for kind in ("group", "institution", "campus")}
    statement = (
        select(
            RoleProfile.id.label("staff_profile_id"),
            Person.legal_name.label("name"),
            RoleProfile.institution_id,
            RoleProfile.campus_id,
            RoleProfile.effective_from,
            RoleProfile.effective_to,
            RoleProfile.status,
            StaffEmployment.id.label("staff_employment_id"),
        )
        .join(Person, Person.id == RoleProfile.person_id)
        .join(Institution, Institution.id == RoleProfile.institution_id)
        .outerjoin(StaffEmployment, StaffEmployment.staff_profile_id == RoleProfile.id)
        .where(
            RoleProfile.kind == "staff",
            or_(
                false(),
                Institution.group_id.in_(within["group"]),
                RoleProfile.institution_id.in_(within["institution"]),
                RoleProfile.campus_id.in_(within["campus"]),
            ),
        )
        .order_by(Person.legal_name, RoleProfile.id)
    )
    db = auth.ctx.db
    total = (await db.execute(select(func.count()).select_from(statement.order_by(None).subquery()))).scalar_one()
    rows = (await db.execute(statement.limit(page.page_size).offset(page.offset))).all()
    return Page.of([StaffMemberOut.model_validate(row, from_attributes=True) for row in rows], total, page)


async def _check_position(auth: Authorized, data: PositionIn, own_id: str = "") -> None:
    db = auth.ctx.db
    # One position write at a time per institution, so a free code is still free when it is saved.
    await db.execute(text("SELECT 1 FROM institutions WHERE id = :id FOR UPDATE"), {"id": data.institution_id})
    if data.campus_id is not None:
        campus = await db.execute(
            text("SELECT 1 FROM campuses WHERE id = :id AND institution_id = :i"),
            {"id": data.campus_id, "i": data.institution_id},
        )
        if campus.first() is None:
            raise service.invalid("campusId")
    if not await service.allowed_at(auth, service.MANAGE, data.institution_id, data.campus_id):
        raise service.invalid("institutionId")
    taken = await db.scalar(
        select(Position.id).where(
            Position.institution_id == data.institution_id,
            func.lower(Position.code) == data.code.lower(),
            Position.id != own_id,
        )
    )
    if taken is not None:
        raise service.conflict("code")


POSITION_FIELDS = ["campusId", "code", "title", "department", "employmentType", "headcount"]


async def create_position(auth: Authorized, key: str | None, body: bytes) -> PositionOut:
    service.require_key(key)
    data = service.parse(PositionIn, body)
    await _check_position(auth, data)
    now = _now()
    row = Position(
        id=new_id("pos"),
        tenant_id=auth.ctx.tenant.tenant_id,
        filled_count=0,
        status="open",
        created_at=now,
        updated_at=now,
        **data.model_dump(),
    )
    auth.ctx.db.add(row)
    await auth.ctx.db.flush()
    await _audit(auth, "created", "position", row.id, POSITION_FIELDS)
    return PositionOut.model_validate(row, from_attributes=True)


async def _occupied(auth: Authorized, position_id: str, own_id: str = "") -> int:
    """People in the position, those still starting included."""
    count = await auth.ctx.db.scalar(
        select(func.count()).where(
            StaffEmployment.position_id == position_id,
            StaffEmployment.status != "left",
            StaffEmployment.id != own_id,
        )
    )
    return count or 0


async def update_position(auth: Authorized, position_id: str, key: str | None, body: bytes) -> PositionOut:
    row: Position = await _locked(auth, Position, position_id)
    if not await service.allowed_at(auth, service.MANAGE, row.institution_id, row.campus_id):
        raise service.not_found()
    service.require_key(key)
    data = service.parse(PositionIn, body)
    if data.institution_id != row.institution_id:
        raise service.invalid("institutionId")
    if row.status == "closed":
        raise service.conflict()
    await _check_position(auth, data, row.id)
    if data.headcount < max(row.filled_count, await _occupied(auth, row.id)):
        raise service.conflict("headcount")
    for name, value in data.model_dump().items():
        setattr(row, name, value)
    row.updated_at = max(_now(), row.created_at)
    await auth.ctx.db.flush()
    await _audit(auth, "updated", "position", row.id, POSITION_FIELDS)
    return PositionOut.model_validate(row, from_attributes=True)


async def _lock_positions(auth: Authorized, ids: Sequence[str | None]) -> dict[str, Position]:
    rows = await auth.ctx.db.scalars(
        select(Position)
        .where(Position.id.in_([row_id for row_id in ids if row_id is not None]))
        .order_by(Position.id)
        .with_for_update()
    )
    return {row.id: row for row in rows}


async def _check_record(
    auth: Authorized, data: RecordFields, profile: RoleProfile, old: StaffEmployment | None
) -> None:
    db = auth.ctx.db
    old_position = old.position_id if old else None
    if data.position_id != old_position and data.position_id is not None:
        position = (await _lock_positions(auth, [data.position_id, old_position])).get(data.position_id)
        if position is None or position.institution_id != profile.institution_id:
            raise service.invalid("positionId")
        if position.status != "open" or await _occupied(auth, position.id) >= position.headcount:
            raise service.conflict("positionId")
    manager = data.line_manager_staff_profile_id
    if manager is not None and manager != (old.line_manager_staff_profile_id if old else None):
        await _check_manager(auth, manager, profile.id)
    taken = await db.scalar(
        select(StaffEmployment.id).where(
            StaffEmployment.employee_number == data.employee_number, StaffEmployment.id != (old.id if old else "")
        )
    )
    if taken is not None:
        raise service.conflict("employeeNumber")


async def _check_manager(auth: Authorized, manager: str, profile_id: str) -> None:
    """A current staff member who does not, over any number of steps, report to this person."""
    today = await _today(auth)
    current = await auth.ctx.db.scalar(
        select(RoleProfile.id).where(
            RoleProfile.id == manager,
            RoleProfile.kind == "staff",
            RoleProfile.status == "active",
            or_(RoleProfile.effective_to.is_(None), RoleProfile.effective_to >= today),
        )
    )
    if current is None:
        raise service.invalid("lineManagerStaffProfileId")
    above: str | None = manager
    for _ in range(MAX_MANAGERS):
        if above is None:
            return
        if above == profile_id:
            break
        above = await auth.ctx.db.scalar(
            select(StaffEmployment.line_manager_staff_profile_id).where(
                and_(StaffEmployment.staff_profile_id == above, StaffEmployment.status != "left")
            )
        )
    raise service.invalid("lineManagerStaffProfileId")


RECORD_FIELDS = [
    "positionId",
    "employeeNumber",
    "employmentType",
    "startDate",
    "endDate",
    "probationEndsOn",
    "lineManagerStaffProfileId",
]


async def _flush_record(auth: Authorized, row: StaffEmployment, values: dict[str, Any]) -> None:
    try:
        async with auth.ctx.db.begin_nested():
            for name, value in values.items():
                setattr(row, name, value)
            auth.ctx.db.add(row)
    except IntegrityError:  # another request took the number after the check
        raise service.conflict("employeeNumber") from None


async def create_record(auth: Authorized, key: str | None, body: bytes) -> StaffEmploymentOut:
    service.require_key(key)
    data = service.parse(StaffRecordIn, body)
    profile = await service.staff_place(auth, service.MANAGE, data.staff_profile_id)
    if profile is None or (profile.effective_to is not None and profile.effective_to < await _today(auth)):
        raise service.invalid("staffProfileId")
    exists = select(StaffEmployment.id).where(StaffEmployment.staff_profile_id == profile.id)
    if await auth.ctx.db.scalar(exists) is not None:
        raise service.conflict("staffProfileId")
    await _check_record(auth, data, profile, None)
    now = _now()
    row = StaffEmployment(id=new_id("emp"), tenant_id=auth.ctx.tenant.tenant_id, created_at=now, updated_at=now)
    await _flush_record(auth, row, data.model_dump())
    await service.refresh_filled(auth, row.position_id)
    await _audit(auth, "created", "staffEmployment", row.id, ["staffProfileId", "status", *RECORD_FIELDS])
    return StaffEmploymentOut.model_validate(row, from_attributes=True)


async def update_record(auth: Authorized, employment_id: str, key: str | None, body: bytes) -> StaffEmploymentOut:
    row: StaffEmployment = await _locked(auth, StaffEmployment, employment_id)
    profile = await service.staff_place(auth, service.MANAGE, row.staff_profile_id)
    if profile is None:
        raise service.not_found()
    service.require_key(key)
    data = service.parse(StaffRecordUpdateIn, body)
    if data.line_manager_staff_profile_id == row.staff_profile_id:
        raise service.invalid("lineManagerStaffProfileId")
    if row.status == "left":
        raise service.conflict()
    moved = data.campus_id != profile.campus_id
    if moved:
        await _move(auth, profile, data.campus_id)
    await _check_record(auth, data, profile, row)
    before = row.position_id
    await _flush_record(auth, row, {**data.model_dump(exclude={"campus_id"}), "updated_at": _now()})
    await service.refresh_filled(auth, before, row.position_id)
    await _audit(auth, "updated", "staffEmployment", row.id, RECORD_FIELDS)
    if moved:
        await service.audit_event(auth, "m02.staffProfile.moved", "roleProfile", profile.id, ["campusId"])
    return StaffEmploymentOut.model_validate(row, from_attributes=True)


async def _move(auth: Authorized, profile: RoleProfile, campus_id: str | None) -> None:
    """To another campus of the same institution, where the caller must hold the right too."""
    if campus_id is not None:
        campus = await auth.ctx.db.execute(
            text("SELECT 1 FROM campuses WHERE id = :id AND institution_id = :i"),
            {"id": campus_id, "i": profile.institution_id},
        )
        if campus.first() is None:
            raise service.invalid("campusId")
    if not await service.allowed_at(auth, service.MANAGE, profile.institution_id, campus_id):
        raise service.invalid("campusId")
    profile.campus_id = campus_id
    profile.updated_at = _now()
