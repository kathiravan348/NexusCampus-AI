"""M38 reads and the two staff writes (record a support session, record goal progress) as `m38.ts` (NEX-305). No model
is called: AI goal drafts are read only (drafting and approval through the M11 gateway come later).

Visibility is the mock's `m38Access` (need to know, G-6): `m38.plan.manage` holders see every tenant plan; everyone else
only plans where one of their staff profiles active on the institution's date (D103) is the coordinator or on the team.
Guardians and learners hold no M38 permission and get `403` from the guard. `needsSummary`, strengths and notes are
never logged, audited or echoed in errors."""

from dataclasses import dataclass
from datetime import UTC, date, datetime
from zoneinfo import ZoneInfo

from pydantic import BaseModel, ValidationError
from pydantic.alias_generators import to_camel
from sqlalchemy import ColumnElement, Select, func, or_, select, true
from sqlalchemy.dialects.postgresql import array
from sqlalchemy.exc import IntegrityError

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.ids import new_id
from nexus.core.pagination import Page, PageQuery
from nexus.core.permissions import Authorized
from nexus.core.schemas import Contract
from nexus.modules.m01.models import Institution
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m13.models import Learner
from nexus.modules.m30.service import not_found
from nexus.modules.m34.service import require_key
from nexus.modules.m38.models import (
    SupportAccommodation,
    SupportGoal,
    SupportGoalProgress,
    SupportPlan,
    SupportSession,
)
from nexus.modules.m38.schemas import (
    AccommodationOut,
    GoalProgressIn,
    GoalProgressOut,
    SupportGoalOut,
    SupportPlanOut,
    SupportSessionIn,
    SupportSessionOut,
)

READ = "m38.plan.read"
MANAGE = "m38.plan.manage"
INVALID = "Invalid support record field"


def _forbidden() -> ApiError:
    return ApiError(403, "forbidden", "Your role does not allow this.")


def _invalid(*paths: str) -> ApiError:
    details = [ApiErrorDetail(path=path, message=INVALID) for path in paths]
    return ApiError(422, "invalid_request", "The request is not valid.", details)


def _conflict(message: str) -> ApiError:
    return ApiError(409, "conflict", message)


def _now() -> datetime:
    # The clock behind "today"; tests freeze it (D103).
    return datetime.now(UTC)


async def _today(auth: Authorized) -> date:
    """The institution's date (D103), not the UTC or server date."""
    zone = await auth.ctx.db.scalar(select(Institution.time_zone).order_by(Institution.id).limit(1))
    if zone is None:
        raise _forbidden()
    return _now().astimezone(ZoneInfo(zone)).date()


async def _staff_profiles(auth: Authorized, today: date) -> list[str]:
    """The caller's staff profiles active on the institution's date, in id order."""
    rows = await auth.ctx.db.scalars(
        select(RoleProfile.id)
        .where(
            RoleProfile.person_id == auth.ctx.person_id,
            RoleProfile.kind == "staff",
            RoleProfile.status == "active",
            RoleProfile.effective_from <= today,
            or_(RoleProfile.effective_to.is_(None), RoleProfile.effective_to >= today),
        )
        .order_by(RoleProfile.id)
    )
    return list(rows)


@dataclass(frozen=True)
class Access:
    """The mock's `m38Access` for one caller."""

    manage: bool
    staff_ids: list[str]

    def plans(self) -> ColumnElement[bool]:
        if self.manage:
            return true()
        team = array(self.staff_ids, type_=SupportPlan.team_staff_profile_ids.type.item_type)
        return or_(
            SupportPlan.coordinator_staff_profile_id.in_(self.staff_ids),
            SupportPlan.team_staff_profile_ids.overlap(team),
        )


async def access(auth: Authorized, today: date | None = None) -> Access:
    day = today if today is not None else await _today(auth)
    return Access(auth.grants.has(MANAGE), await _staff_profiles(auth, day))


async def _check_learner(auth: Authorized, view: Access, learner_id: str | None) -> None:
    """`404` for an unknown, foreign (RLS) or inaccessible learner."""
    if learner_id is None:
        return
    if view.manage:
        found = await auth.ctx.db.scalar(select(Learner.id).where(Learner.id == learner_id))
    else:
        found = await auth.ctx.db.scalar(
            select(SupportPlan.id).where(SupportPlan.learner_id == learner_id, view.plans()).limit(1)
        )
    if found is None:
        raise not_found()


async def _plan(auth: Authorized, view: Access, plan_id: str) -> SupportPlan:
    plan = await auth.ctx.db.scalar(select(SupportPlan).where(SupportPlan.id == plan_id, view.plans()))
    if plan is None:
        raise not_found()
    return plan


async def _page[Row, Out: Contract](
    auth: Authorized, statement: Select[Row], page: PageQuery, out: type[Out]
) -> Page[Out]:
    db = auth.ctx.db
    total = (await db.execute(select(func.count()).select_from(statement.order_by(None).subquery()))).scalar_one()
    rows = await db.scalars(statement.limit(page.page_size).offset(page.offset))
    return Page.of([out.model_validate(row, from_attributes=True) for row in rows], total, page)


async def plans(auth: Authorized, page: PageQuery, learner_id: str | None) -> Page[SupportPlanOut]:
    view = await access(auth)
    await _check_learner(auth, view, learner_id)
    statement = select(SupportPlan).where(view.plans())
    if learner_id is not None:
        statement = statement.where(SupportPlan.learner_id == learner_id)
    return await _page(auth, statement.order_by(SupportPlan.id), page, SupportPlanOut)


async def plan(auth: Authorized, plan_id: str) -> SupportPlanOut:
    found = await _plan(auth, await access(auth), plan_id)
    return SupportPlanOut.model_validate(found, from_attributes=True)


async def goals(auth: Authorized, plan_id: str, page: PageQuery) -> Page[SupportGoalOut]:
    found = await _plan(auth, await access(auth), plan_id)
    statement = select(SupportGoal).where(SupportGoal.plan_id == found.id).order_by(SupportGoal.id)
    return await _page(auth, statement, page, SupportGoalOut)


async def accommodations(auth: Authorized, plan_id: str, page: PageQuery) -> Page[AccommodationOut]:
    found = await _plan(auth, await access(auth), plan_id)
    statement = (
        select(SupportAccommodation).where(SupportAccommodation.plan_id == found.id).order_by(SupportAccommodation.id)
    )
    return await _page(auth, statement, page, AccommodationOut)


async def sessions(auth: Authorized, plan_id: str, page: PageQuery) -> Page[SupportSessionOut]:
    found = await _plan(auth, await access(auth), plan_id)
    statement = select(SupportSession).where(SupportSession.plan_id == found.id).order_by(SupportSession.id)
    return await _page(auth, statement, page, SupportSessionOut)


async def progress(auth: Authorized, plan_id: str, page: PageQuery) -> Page[GoalProgressOut]:
    found = await _plan(auth, await access(auth), plan_id)
    statement = (
        select(SupportGoalProgress)
        .join(SupportGoal, SupportGoal.id == SupportGoalProgress.goal_id)
        .where(SupportGoal.plan_id == found.id)
        .order_by(SupportGoalProgress.id)
    )
    return await _page(auth, statement, page, GoalProgressOut)


def parse[In: BaseModel](schema: type[In], body: bytes) -> In:
    """`422` with field paths only (never the submitted values); a non-object body or unknown key reports `body`."""
    try:
        return schema.model_validate_json(body or b"null")
    except ValidationError as exc:
        paths: list[str] = []
        for issue in exc.errors(include_input=False):
            loc = issue["loc"]
            if issue["type"] in {"extra_forbidden", "json_invalid", "model_type", "model_attributes_type"} or not loc:
                paths.append("body")
            else:
                paths.append(".".join(to_camel(part) if isinstance(part, str) else str(part) for part in loc))
        raise _invalid(*paths) from None


@dataclass(frozen=True)
class Writer:
    """The checks every M38 write runs first, in the mock's order: active staff profile (`403`), visible plan (`404`),
    `Idempotency-Key` (`400`), plan `active` (`409`)."""

    plan: SupportPlan
    staff_id: str
    key: str
    today: date


async def _writer(auth: Authorized, plan_id: str, key: str | None) -> Writer:
    today = await _today(auth)
    own = await _staff_profiles(auth, today)
    if not own:
        raise _forbidden()
    found = await _plan(auth, Access(auth.grants.has(MANAGE), own), plan_id)
    checked = require_key(key)
    if found.status != "active":
        raise _conflict("This support plan is not active.")
    return Writer(found, own[0], checked, today)


async def _insert(auth: Authorized, row: SupportSession | SupportGoalProgress) -> None:
    """Insert `row` in a savepoint; an `IntegrityError` leaves the request's transaction usable."""
    db = auth.ctx.db
    async with db.begin_nested():
        db.add(row)
        await db.flush()


async def _audit(auth: Authorized, action: str, target: tuple[str, str], fields: list[str]) -> None:
    event = AuditInput(
        action=action,
        actor_kind="user",
        actor_id=auth.ctx.user_id,
        target_type=target[0],
        target_id=target[1],
        changes=changes(*fields, sensitive=["note"]),  # field names only: never the note or plan texts
    )
    await record_audit(auth.ctx.db, auth.ctx.tenant, event)


def _present(data: BaseModel, names: tuple[str, ...]) -> list[str]:
    present = data.model_dump(by_alias=True, exclude_none=True)
    return [name for name in names if name in present]


async def _stored_session(auth: Authorized, w: Writer) -> SupportSession | None:
    return await auth.ctx.db.scalar(
        select(SupportSession).where(
            SupportSession.plan_id == w.plan.id,
            SupportSession.delivered_by_staff_profile_id == w.staff_id,
            SupportSession.request_key == w.key,
        )
    )


async def record_session(
    auth: Authorized, plan_id: str, key: str | None, body: bytes
) -> tuple[SupportSessionOut, bool]:
    """`recordSupportSession`; returns the session and whether it was created (`201`) or replayed (`200`)."""
    w = await _writer(auth, plan_id, key)
    stored = await _stored_session(auth, w)
    if stored is not None:
        return SupportSessionOut.model_validate(stored, from_attributes=True), False
    data = parse(SupportSessionIn, body)
    if data.goal_id is not None:
        goal = await auth.ctx.db.scalar(
            select(SupportGoal.id).where(
                SupportGoal.id == data.goal_id, SupportGoal.plan_id == w.plan.id, SupportGoal.status == "active"
            )
        )
        if goal is None:
            raise _invalid("goalId")
    if data.date < w.plan.start_on or data.date > w.today:
        raise _invalid("date")
    row = SupportSession(
        id=new_id("sps"),
        tenant_id=auth.ctx.tenant.tenant_id,
        plan_id=w.plan.id,
        goal_id=data.goal_id,
        date=data.date,
        minutes=data.minutes,
        delivered_by_staff_profile_id=w.staff_id,
        note=data.note,
        request_key=w.key,
    )
    try:
        await _insert(auth, row)
    except IntegrityError:
        # The same recorder and key were stored concurrently: answer as a replay.
        again = await _stored_session(auth, w)
        if again is None:
            raise
        return SupportSessionOut.model_validate(again, from_attributes=True), False
    fields = _present(data, ("goalId", "date", "minutes", "note"))
    await _audit(auth, "m38.session.recorded", ("supportSession", row.id), fields)
    return SupportSessionOut.model_validate(row, from_attributes=True), True


async def _stored_progress(auth: Authorized, w: Writer, goal_id: str) -> SupportGoalProgress | None:
    return await auth.ctx.db.scalar(
        select(SupportGoalProgress)
        .join(SupportGoal, SupportGoal.id == SupportGoalProgress.goal_id)
        .where(
            SupportGoal.plan_id == w.plan.id,
            SupportGoalProgress.goal_id == goal_id,
            SupportGoalProgress.recorded_by_staff_profile_id == w.staff_id,
            SupportGoalProgress.request_key == w.key,
        )
    )


async def record_progress(
    auth: Authorized, plan_id: str, goal_id: str, key: str | None, body: bytes
) -> tuple[GoalProgressOut, bool]:
    """`recordGoalProgress`; returns the rating and whether it was created (`201`) or replayed (`200`)."""
    w = await _writer(auth, plan_id, key)
    stored = await _stored_progress(auth, w, goal_id)
    if stored is not None:
        return GoalProgressOut.model_validate(stored, from_attributes=True), False
    goal = await auth.ctx.db.scalar(
        select(SupportGoal).where(SupportGoal.id == goal_id, SupportGoal.plan_id == w.plan.id)
    )
    if goal is None:
        raise not_found()
    if goal.status != "active":
        raise _conflict("This goal is not active.")
    data = parse(GoalProgressIn, body)
    if data.recorded_on < w.plan.start_on or data.recorded_on > w.today:
        raise _invalid("recordedOn")
    row = SupportGoalProgress(
        id=new_id("gpr"),
        tenant_id=auth.ctx.tenant.tenant_id,
        goal_id=goal.id,
        recorded_on=data.recorded_on,
        rating=data.rating,
        note=data.note,
        recorded_by_staff_profile_id=w.staff_id,
        request_key=w.key,
    )
    try:
        await _insert(auth, row)
    except IntegrityError:
        # The same recorder and key were stored concurrently: answer as a replay.
        again = await _stored_progress(auth, w, goal_id)
        if again is None:
            raise
        return GoalProgressOut.model_validate(again, from_attributes=True), False
    fields = _present(data, ("recordedOn", "rating", "note"))
    await _audit(auth, "m38.progress.recorded", ("goalProgress", row.id), fields)
    return GoalProgressOut.model_validate(row, from_attributes=True), True
