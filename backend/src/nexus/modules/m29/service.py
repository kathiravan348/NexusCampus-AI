"""M29 curriculum reads and the lesson-plan workflow (order, errors and coverage as `m29.ts`). The caller owns the
transaction; `Idempotency-Key` replays are handled by the guard (`core/idempotency.py`)."""

from datetime import UTC, date, datetime
from typing import Any
from zoneinfo import ZoneInfo

from pydantic import BaseModel, ValidationError
from pydantic.alias_generators import to_camel
from sqlalchemy import Select, func, or_, select

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.ids import new_id
from nexus.core.pagination import Page, PageQuery
from nexus.core.permissions import Authorized
from nexus.core.schemas import Contract
from nexus.modules.m01.models import Institution
from nexus.modules.m15.models import ClassGroup, SubjectOffering
from nexus.modules.m16.models import TimetableSlot
from nexus.modules.m17.service import active_staff
from nexus.modules.m29.models import CoverageEntry, LessonPlan, Outcome, OutcomeMapping, SyllabusUnit
from nexus.modules.m29.schemas import (
    CoverageEntryOut,
    CoverageOut,
    LessonPlanDeliveredIn,
    LessonPlanIn,
    LessonPlanOut,
    LessonPlanReviewIn,
    LessonPlanSubmitIn,
    SyllabusCoverage,
)

WRITE = "m29.lessonplan.write"
REVIEW = "m29.lessonplan.review"
EDITABLE = ("draft", "returned")


def forbidden() -> ApiError:
    return ApiError(403, "forbidden", "You do not have permission for this action.")


def not_found() -> ApiError:
    return ApiError(404, "not_found", "Not found.")


def conflict(details: list[ApiErrorDetail] | None = None) -> ApiError:
    return ApiError(409, "conflict", "The lesson plan is not in a state that allows this.", details)


def bad_field(path: str, message: str) -> ApiError:
    return ApiError(400, "invalid_request", "The request is not valid.", [ApiErrorDetail(path=path, message=message)])


async def read_page[Row, Out: Contract](
    auth: Authorized, statement: Select[Row], schema: type[Out], page: PageQuery
) -> Page[Out]:
    db = auth.ctx.db
    total = (await db.execute(select(func.count()).select_from(statement.order_by(None).subquery()))).scalar_one()
    rows = await db.scalars(statement.limit(page.page_size).offset(page.offset))
    return Page.of([schema.model_validate(row, from_attributes=True) for row in rows], total, page)


async def exists(auth: Authorized, model: Any, row_id: str) -> None:
    """`404` unless the row exists for this tenant (RLS limits the lookup)."""
    if await auth.ctx.db.scalar(select(model.id).where(model.id == row_id)) is None:
        raise not_found()


def plan_out(row: LessonPlan) -> LessonPlanOut:
    data = {c.key: getattr(row, c.key) for c in LessonPlan.__mapper__.column_attrs}
    data["date"] = data.pop("lesson_date")
    return LessonPlanOut.model_validate(data)


async def plan_page(auth: Authorized, page: PageQuery, offering_id: str | None) -> Page[LessonPlanOut]:
    if not (auth.grants.has(WRITE) or auth.grants.has(REVIEW)):
        raise forbidden()
    statement = select(LessonPlan).order_by(LessonPlan.id)
    if offering_id is not None:
        await exists(auth, SubjectOffering, offering_id)
        statement = statement.where(LessonPlan.subject_offering_id == offering_id)
    db = auth.ctx.db
    total = (await db.execute(select(func.count()).select_from(statement.order_by(None).subquery()))).scalar_one()
    rows = await db.scalars(statement.limit(page.page_size).offset(page.offset))
    return Page.of([plan_out(row) for row in rows], total, page)


def mapping_filter(framework_id: str) -> Any:
    ids = select(Outcome.id).where(Outcome.framework_id == framework_id)
    return or_(OutcomeMapping.from_outcome_id.in_(ids), OutcomeMapping.to_outcome_id.in_(ids))


async def coverage(auth: Authorized, offering_id: str | None) -> CoverageOut:
    if offering_id is None:
        raise ApiError(400, "invalid_request", "The request is not valid.")
    db = auth.ctx.db
    offering = await db.scalar(select(SubjectOffering).where(SubjectOffering.id == offering_id))
    if offering is None:
        raise not_found()
    group = await db.scalar(select(ClassGroup).where(ClassGroup.id == offering.class_group_id))
    if group is None:
        raise not_found()
    units = await db.scalars(
        select(SyllabusUnit).where(
            SyllabusUnit.subject_id == offering.subject_id,
            or_(SyllabusUnit.year_level_id.is_(None), SyllabusUnit.year_level_id == group.year_level_id),
        )
    )
    topics = {topic["id"] for unit in units for topic in unit.topics}
    rows = list(
        await db.scalars(
            select(CoverageEntry).where(CoverageEntry.subject_offering_id == offering_id).order_by(CoverageEntry.id)
        )
    )
    covered = {row.topic_id for row in rows if row.status == "covered" and row.topic_id in topics}
    total = len(topics)
    return CoverageOut(
        coverage=SyllabusCoverage(
            subject_offering_id=offering_id,
            topics_total=total,
            topics_covered=len(covered),
            percent_bps=0 if total == 0 else round(len(covered) * 10000 / total),
        ),
        entries=[CoverageEntryOut.model_validate(row, from_attributes=True) for row in rows],
    )


def parse[In: BaseModel](schema: type[In], body: bytes, model_path: str = "") -> In:
    """`400` with the first key of each issue (unknown keys and bad JSON → `""`), as the mock."""
    try:
        return schema.model_validate_json(body or b"null")
    except ValidationError as exc:
        paths = []
        for issue in exc.errors(include_input=False):
            loc = issue["loc"]
            if issue["type"] == "extra_forbidden":
                paths.append("")
            else:
                paths.append(to_camel(str(loc[0])) if loc else model_path)
        details = [ApiErrorDetail(path=path, message="Invalid lesson plan field") for path in paths]
        raise ApiError(400, "invalid_request", "The request is not valid.", details) from None


async def validated(auth: Authorized, staff_id: str, body: bytes) -> LessonPlanIn:
    data = parse(LessonPlanIn, body)
    if data.staff_profile_id != staff_id:
        raise forbidden()
    db = auth.ctx.db
    offering = await db.scalar(select(SubjectOffering).where(SubjectOffering.id == data.subject_offering_id))
    if offering is None:
        raise bad_field("subjectOfferingId", "Invalid subject offering")
    if data.timetable_slot_id is not None:
        slot = await db.scalar(
            select(TimetableSlot.id).where(
                TimetableSlot.published,
                TimetableSlot.id == data.timetable_slot_id,
                TimetableSlot.subject_offering_id == offering.id,
            )
        )
        if slot is None:
            raise bad_field("timetableSlotId", "Invalid timetable slot")
    units = await db.scalars(select(SyllabusUnit.topics).where(SyllabusUnit.subject_id == offering.subject_id))
    topics = {topic["id"] for unit_topics in units for topic in unit_topics}
    if any(topic not in topics for topic in data.topic_ids):
        raise bad_field("topicIds", "Invalid syllabus topic")
    if data.outcome_ids:
        found = set(await db.scalars(select(Outcome.id).where(Outcome.id.in_(data.outcome_ids))))
        if any(outcome not in found for outcome in data.outcome_ids):
            raise bad_field("outcomeIds", "Invalid outcome")
    return data


def _columns(data: LessonPlanIn) -> dict[str, Any]:
    values = data.model_dump(mode="json")
    values["lesson_date"] = data.date
    del values["date"]
    return values


async def _audit(auth: Authorized, action: str, plan_id: str, fields: list[str]) -> None:
    await record_audit(
        auth.ctx.db,
        auth.ctx.tenant,
        AuditInput(
            action=f"m29.lessonPlan.{action}",
            actor_kind="user",
            actor_id=auth.ctx.user_id,
            target_type="lessonPlan",
            target_id=plan_id,
            changes=changes(*fields),
        ),
    )


async def create_plan(auth: Authorized, body: bytes) -> LessonPlanOut:
    staff_id = await active_staff(auth)
    data = await validated(auth, staff_id, body)
    now = datetime.now(UTC)
    row = LessonPlan(
        id=new_id("lpl"),
        tenant_id=auth.ctx.tenant.tenant_id,
        status="draft",
        reviewed_by_staff_profile_id=None,
        reviewed_at=None,
        review_note=None,
        created_at=now,
        updated_at=now,
        **_columns(data),
    )
    auth.ctx.db.add(row)
    await auth.ctx.db.flush()
    await _audit(auth, "created", row.id, list(data.model_dump(by_alias=True).keys()))
    return plan_out(row)


async def _own_plan(auth: Authorized, plan_id: str, reviewer: bool) -> tuple[LessonPlan, str]:
    staff_id = await active_staff(auth)
    plan = await auth.ctx.db.scalar(select(LessonPlan).where(LessonPlan.id == plan_id).with_for_update())
    if plan is None:
        raise not_found()
    own = plan.staff_profile_id == staff_id
    if own if reviewer else not own:
        raise forbidden()
    return plan, staff_id


async def update_plan(auth: Authorized, plan_id: str, body: bytes) -> LessonPlanOut:
    plan, staff_id = await _own_plan(auth, plan_id, reviewer=False)
    if plan.status not in EDITABLE:
        raise conflict([ApiErrorDetail(path="status", message="Plan is not editable")])
    data = await validated(auth, staff_id, body)
    for key, value in _columns(data).items():
        setattr(plan, key, value)
    plan.updated_at = datetime.now(UTC)
    await auth.ctx.db.flush()
    await _audit(auth, "updated", plan.id, list(data.model_dump(by_alias=True).keys()))
    return plan_out(plan)


async def submit_plan(auth: Authorized, plan_id: str, body: bytes) -> LessonPlanOut:
    plan, _ = await _own_plan(auth, plan_id, reviewer=False)
    if plan.status not in EDITABLE:
        raise conflict()
    parse(LessonPlanSubmitIn, body)
    plan.status = "submitted"
    plan.reviewed_by_staff_profile_id = None
    plan.reviewed_at = None
    plan.review_note = None
    plan.updated_at = datetime.now(UTC)
    await auth.ctx.db.flush()
    await _audit(auth, "submitted", plan.id, ["status"])
    return plan_out(plan)


async def review_plan(auth: Authorized, plan_id: str, body: bytes) -> LessonPlanOut:
    plan, staff_id = await _own_plan(auth, plan_id, reviewer=True)
    if plan.status != "submitted":
        raise conflict()
    data = parse(LessonPlanReviewIn, body, model_path="note")
    now = datetime.now(UTC)
    plan.status = "approved" if data.decision == "approve" else "returned"
    plan.reviewed_by_staff_profile_id = staff_id
    plan.reviewed_at = now
    plan.review_note = data.note
    plan.updated_at = now
    await auth.ctx.db.flush()
    await _audit(auth, "reviewed", plan.id, ["status", "reviewNote"])
    return plan_out(plan)


def _now() -> datetime:
    # The clock behind "today" in day rules; tests freeze it (D103). Stored timestamps keep the real time.
    return datetime.now(UTC)


async def _today(auth: Authorized) -> date:
    # "Today" is the institution's date, not the UTC or server date (D103), as `m28.service._today`.
    zone = await auth.ctx.db.scalar(select(Institution.time_zone).order_by(Institution.id).limit(1))
    if zone is None:
        raise ApiError(403, "forbidden", "You do not have permission to do this.")
    return _now().astimezone(ZoneInfo(zone)).date()


async def deliver_plan(auth: Authorized, plan_id: str, body: bytes) -> LessonPlanOut:
    plan, _ = await _own_plan(auth, plan_id, reviewer=False)
    if plan.status != "approved":
        raise conflict()
    data = parse(LessonPlanDeliveredIn, body)
    if data.delivered_on > await _today(auth):
        raise bad_field("deliveredOn", "Date is in the future")
    now = datetime.now(UTC)
    plan.status = "delivered"
    plan.updated_at = now
    await _cover(auth, plan, data.delivered_on, now)
    await auth.ctx.db.flush()
    await _audit(auth, "delivered", plan.id, ["status", "deliveredOn"])
    return plan_out(plan)


async def _cover(auth: Authorized, plan: LessonPlan, covered_on: date, now: datetime) -> None:
    db = auth.ctx.db
    existing = {
        row.topic_id: row
        for row in await db.scalars(
            select(CoverageEntry).where(
                CoverageEntry.subject_offering_id == plan.subject_offering_id,
                CoverageEntry.topic_id.in_(plan.topic_ids),
            )
        )
    }
    for topic_id in plan.topic_ids:
        row = existing.get(topic_id)
        if row is None:
            db.add(
                CoverageEntry(
                    id=new_id("cve"),
                    tenant_id=plan.tenant_id,
                    subject_offering_id=plan.subject_offering_id,
                    topic_id=topic_id,
                    status="covered",
                    covered_on=covered_on,
                    lesson_plan_id=plan.id,
                    updated_at=now,
                )
            )
        else:
            row.status = "covered"
            row.covered_on = covered_on
            row.lesson_plan_id = plan.id
            row.updated_at = now
