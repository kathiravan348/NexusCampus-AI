"""M47 staff records: reads and the three status writes, rules and order as the mock (`m47-staff-writes.ts`).

The caller owns the transaction; `Idempotency-Key` replays are answered by the guard (`core/idempotency.py`). Audit
rows carry field names only, never names, numbers or dates (V-7).
"""

from datetime import UTC, date, datetime
from typing import Any
from zoneinfo import ZoneInfo

from pydantic import BaseModel, ValidationError
from pydantic.alias_generators import to_camel
from sqlalchemy import Select, func, or_, select, update

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.pagination import Page, PageQuery
from nexus.core.permissions import Authorized
from nexus.core.schemas import Contract
from nexus.modules.m01.models import Institution
from nexus.modules.m01.places import allowed_at, in_places
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m47.models import OnboardingTask, Position, StaffEmployment
from nexus.modules.m47.schemas import (
    EmploymentStatusIn,
    OnboardingTaskOut,
    PositionOut,
    PositionStatusIn,
    StaffEmploymentOut,
)

READ = "m47.staff.read"
MANAGE = "m47.staff.manage"
INVALID_FIELD = "Invalid HR or recruitment field"
POSITION_NEXT: dict[str, tuple[str, ...]] = {"open": ("frozen", "closed"), "frozen": ("open", "closed"), "closed": ()}
EMPLOYMENT_NEXT: dict[str, tuple[str, ...]] = {
    "onboarding": ("active",),
    "active": ("on_notice", "left"),
    "on_notice": ("left",),
    "left": (),
}


def forbidden() -> ApiError:
    return ApiError(403, "forbidden", "You do not have permission for this action.")


def not_found() -> ApiError:
    return ApiError(404, "not_found", "Not found.")


def conflict(path: str | None = None) -> ApiError:
    message = "The record is not in a state that allows this."
    return ApiError(409, "conflict", message, [ApiErrorDetail(path=path, message=message)] if path else None)


def invalid(*paths: str) -> ApiError:
    details = [ApiErrorDetail(path=path, message=INVALID_FIELD) for path in paths]
    return ApiError(422, "invalid_request", "The request is not valid.", details)


def require_key(key: str | None) -> None:
    if key is None or not key.strip():
        details = [ApiErrorDetail(path="Idempotency-Key", message="Idempotency-Key is required")]
        raise ApiError(400, "invalid_request", "The request is not valid.", details)


def parse[In: BaseModel](schema: type[In], body: bytes) -> In:
    """`422` with field paths only; a non-object body or unknown key reports `body`, as the mock."""
    try:
        return schema.model_validate_json(body or b"null")
    except ValidationError as exc:
        paths: list[str] = []
        for issue in exc.errors(include_input=False):
            loc = issue["loc"]
            if path := issue.get("ctx", {}).get("path"):  # a rule over several fields names its own
                paths.append(path)
                continue
            if issue["type"] in {"extra_forbidden", "json_invalid", "model_type", "model_attributes_type"} or not loc:
                paths.append("body")
            else:
                paths.append(".".join(to_camel(part) if isinstance(part, str) else str(part) for part in loc))
        raise invalid(*paths) from None


async def read_page[Row, Out: Contract](
    auth: Authorized, statement: Select[Row], schema: type[Out], page: PageQuery
) -> Page[Out]:
    db = auth.ctx.db
    total = (await db.execute(select(func.count()).select_from(statement.order_by(None).subquery()))).scalar_one()
    rows = await db.scalars(statement.limit(page.page_size).offset(page.offset))
    return Page.of([schema.model_validate(row, from_attributes=True) for row in rows], total, page)


def visible_employments(auth: Authorized) -> Select[StaffEmployment]:
    profiles = select(RoleProfile.id).where(
        RoleProfile.kind == "staff",
        in_places(auth, READ, RoleProfile.institution_id, RoleProfile.campus_id),
    )
    return select(StaffEmployment).where(StaffEmployment.staff_profile_id.in_(profiles)).order_by(StaffEmployment.id)


async def employment(auth: Authorized, employment_id: str) -> StaffEmploymentOut:
    row = await auth.ctx.db.scalar(visible_employments(auth).where(StaffEmployment.id == employment_id))
    if row is None:
        raise not_found()
    return StaffEmploymentOut.model_validate(row, from_attributes=True)


async def task_page(auth: Authorized, page: PageQuery, employment_id: str | None) -> Page[OnboardingTaskOut]:
    visible = visible_employments(auth).with_only_columns(StaffEmployment.id).order_by(None)
    if employment_id is not None:
        visible = visible.where(StaffEmployment.id == employment_id)
        if await auth.ctx.db.scalar(visible) is None:
            raise not_found()
    statement = (
        select(OnboardingTask).where(OnboardingTask.staff_employment_id.in_(visible)).order_by(OnboardingTask.id)
    )
    return await read_page(auth, statement, OnboardingTaskOut, page)


def _now() -> datetime:
    return datetime.now(UTC)


async def _today(auth: Authorized) -> date:
    # The institution's date, as the mock's `tenantDate` (D103).
    zone = await auth.ctx.db.scalar(select(Institution.time_zone).order_by(Institution.id).limit(1))
    if zone is None:
        raise forbidden()
    return _now().astimezone(ZoneInfo(zone)).date()


async def own_active_staff(auth: Authorized) -> str:
    """The caller's own active staff profile today, else `403` (the mock's `ownActiveStaffProfileId`)."""
    today = await _today(auth)
    profile = await auth.ctx.db.scalar(
        select(RoleProfile.id)
        .where(
            RoleProfile.person_id == auth.ctx.person_id,
            RoleProfile.kind == "staff",
            RoleProfile.status == "active",
            RoleProfile.effective_from <= today,
            or_(RoleProfile.effective_to.is_(None), RoleProfile.effective_to >= today),
        )
        .order_by(RoleProfile.id)
        .limit(1)
    )
    if profile is None:
        raise forbidden()
    return profile


async def _locked(auth: Authorized, model: Any, row_id: str) -> Any:
    """The row locked for update, else `404` (RLS limits the lookup to the caller's tenant)."""
    row = await auth.ctx.db.scalar(select(model).where(model.id == row_id).with_for_update())
    if row is None:
        raise not_found()
    return row


async def _audit(auth: Authorized, action: str, target_type: str, target_id: str, fields: list[str]) -> None:
    await audit_event(auth, f"m47.{target_type}.{action}", target_type, target_id, fields)


async def audit_event(auth: Authorized, action: str, target_type: str, target_id: str, fields: list[str]) -> None:
    await record_audit(
        auth.ctx.db,
        auth.ctx.tenant,
        AuditInput(
            action=action,
            actor_kind="user",
            actor_id=auth.ctx.user_id,
            target_type=target_type,
            target_id=target_id,
            changes=changes(*fields),
        ),
    )


async def complete_task(auth: Authorized, task_id: str, key: str | None) -> OnboardingTaskOut:
    staff_id = await own_active_staff(auth)
    task: OnboardingTask = await _locked(auth, OnboardingTask, task_id)
    require_key(key)
    if task.done_at is not None:
        raise conflict()
    task.done_at = _now()
    task.done_by_staff_profile_id = staff_id
    await auth.ctx.db.flush()
    await _audit(auth, "completed", "onboardingTask", task.id, ["doneAt", "doneByStaffProfileId"])
    return OnboardingTaskOut.model_validate(task, from_attributes=True)


async def staff_place(auth: Authorized, permission: str, profile_id: str) -> RoleProfile | None:
    """The staff profile, locked, if the caller holds `permission` where that person works; else `None`."""
    profile: RoleProfile | None = await auth.ctx.db.scalar(
        select(RoleProfile).where(RoleProfile.id == profile_id, RoleProfile.kind == "staff").with_for_update()
    )
    if profile is None or not await allowed_at(auth, permission, profile.institution_id, profile.campus_id):
        return None
    return profile


async def refresh_filled(auth: Authorized, *position_ids: str | None) -> None:
    """`filled_count` follows the records that are active or on notice."""
    await auth.ctx.db.flush()
    ids = [row_id for row_id in position_ids if row_id is not None]
    filled = (
        select(func.count())
        .where(StaffEmployment.position_id == Position.id, StaffEmployment.status.in_(("active", "on_notice")))
        .scalar_subquery()
    )
    await auth.ctx.db.execute(
        update(Position).where(Position.id.in_(ids)).values(filled_count=func.least(filled, Position.headcount))
    )


async def set_position_status(auth: Authorized, position_id: str, key: str | None, body: bytes) -> PositionOut:
    position: Position = await _locked(auth, Position, position_id)
    if not await allowed_at(auth, MANAGE, position.institution_id, position.campus_id):
        raise not_found()
    require_key(key)
    data = parse(PositionStatusIn, body)
    if data.status not in POSITION_NEXT[position.status]:
        raise conflict()
    position.status = data.status
    position.updated_at = _now()
    await auth.ctx.db.flush()
    await _audit(auth, "statusChanged", "position", position.id, ["status"])
    return PositionOut.model_validate(position, from_attributes=True)


async def set_employment_status(
    auth: Authorized, employment_id: str, key: str | None, body: bytes
) -> StaffEmploymentOut:
    row: StaffEmployment = await _locked(auth, StaffEmployment, employment_id)
    profile = await staff_place(auth, MANAGE, row.staff_profile_id)
    if profile is None:
        raise not_found()
    require_key(key)
    data = parse(EmploymentStatusIn, body)
    left = data.status == "left"
    paths = [
        path
        for path, bad in (
            ("leftReason", left != (data.left_reason is not None)),
            ("endDate", left != (data.end_date is not None)),
        )
        if bad
    ]
    if paths:
        raise invalid(*paths)
    if data.status not in EMPLOYMENT_NEXT[row.status]:
        raise conflict()
    if data.end_date is not None and data.end_date < row.start_date:
        raise invalid("endDate")
    if left:
        row.end_date = data.end_date
        if row.probation_ends_on is not None and row.end_date is not None and row.end_date < row.probation_ends_on:
            row.probation_ends_on = row.end_date
    row.status = data.status
    row.left_reason = data.left_reason
    row.updated_at = _now()
    await refresh_filled(auth, row.position_id)
    if row.status == "left" and row.end_date is not None:
        # The staff profile ends with the employment, so the person no longer acts as staff after that day.
        last_day = max(row.end_date, profile.effective_from)
        if profile.effective_to is None or profile.effective_to > last_day:
            profile.effective_to = last_day
            profile.updated_at = _now()
            await auth.ctx.db.flush()
            await audit_event(auth, "m02.staffProfile.ended", "roleProfile", profile.id, ["effectiveTo"])
    fields = ["status", "leftReason", "endDate"] if left else ["status"]
    await _audit(auth, "statusChanged", "staffEmployment", row.id, fields)
    return StaffEmploymentOut.model_validate(row, from_attributes=True)
