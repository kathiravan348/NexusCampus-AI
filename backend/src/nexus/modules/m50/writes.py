"""M50 goal and observation writes, with metadata-only audit events."""

import re
from dataclasses import dataclass
from datetime import UTC, date, datetime
from typing import Annotated, Literal
from uuid import uuid4

from pydantic import BeforeValidator, ConfigDict, Field, StringConstraints, ValidationError, field_validator
from pydantic.alias_generators import to_camel
from sqlalchemy import select
from sqlalchemy.exc import DBAPIError

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.fieldcrypto import FieldCipher
from nexus.core.permissions import Authorized
from nexus.core.schemas import Contract
from nexus.core.vault import KeyDestroyed, key_name
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m15.models import ClassGroup
from nexus.modules.m47.models import StaffEmployment
from nexus.modules.m47.service import conflict, forbidden, not_found
from nexus.modules.m48.service import exists
from nexus.modules.m50 import service
from nexus.modules.m50.models import AppraisalCycle, StaffGoal, StaffObservation
from nexus.modules.m50.schemas import StaffGoalOut, StaffObservationOut

type RecordId = Annotated[str, Field(min_length=1, max_length=128, pattern=r"^[^\x00]+$")]
type ShortText = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200, pattern=r"^[^\x00]+$")
]
type GoalStatus = Literal["draft", "agreed", "achieved", "partly_achieved", "not_achieved", "dropped"]
type ObservationStatus = Literal["shared", "acknowledged"]
GOAL_TRANSITIONS: dict[str, tuple[GoalStatus, ...]] = {
    "draft": ("agreed", "dropped"),
    "agreed": ("achieved", "partly_achieved", "not_achieved", "dropped"),
}
UTC_TIMESTAMP = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(?::[0-9]{2}(?:\.[0-9]+)?)?Z")


class WriteInput(Contract):
    model_config = ConfigDict(strict=True, populate_by_name=False, hide_input_in_errors=True)


def _invalid(*paths: str) -> ApiError:
    details = [ApiErrorDetail(path=path, message="Invalid appraisal field") for path in paths]
    return ApiError(422, "invalid_request", "The request is not valid.", details)


def parse[Input: WriteInput](schema: type[Input], body: bytes) -> Input:
    try:
        return schema.model_validate_json(body or b"null")
    except ValidationError as exc:
        paths = []
        for issue in exc.errors(include_input=False):
            loc = issue["loc"]
            if issue["type"] == "extra_forbidden":
                loc = loc[:-1]  # Strict objects report unknown keys at the object path.
            paths.append(".".join(to_camel(part) if isinstance(part, str) else str(part) for part in loc) or "body")
        raise _invalid(*dict.fromkeys(paths)) from None


class GoalIn(WriteInput):
    staff_employment_id: RecordId
    appraisal_cycle_id: RecordId | None
    title: ShortText
    due_on: date | None


class GoalStatusIn(WriteInput):
    # The mock accepts draft as input and rejects it as a state conflict.
    status: GoalStatus


def numeric_integer(value: object) -> object:
    # JSON numbers such as 3.0 are integers in the frontend contract.
    if type(value) not in (int, float):
        raise ValueError("Expected a number")
    return value


class RatingIn(WriteInput):
    criterion: ShortText
    score: Annotated[int, Field(ge=1, le=4, strict=False), BeforeValidator(numeric_integer)]


class ObservationIn(WriteInput):
    observed_staff_profile_id: RecordId
    class_group_id: RecordId | None
    observed_at: datetime
    focus: ShortText
    ratings: list[RatingIn] = Field(max_length=20)
    comments: Annotated[str, StringConstraints(strip_whitespace=True, max_length=4000)] | None

    @field_validator("observed_at", mode="before")
    @classmethod
    def utc_timestamp(cls, value: object) -> datetime:
        if not isinstance(value, str) or not UTC_TIMESTAMP.fullmatch(value):
            raise ValueError("Expected a UTC timestamp")
        try:
            return datetime.fromisoformat(value)
        except ValueError:
            raise ValueError("Expected a UTC timestamp") from None

    @field_validator("ratings")
    @classmethod
    def unique_criteria(cls, ratings: list[RatingIn]) -> list[RatingIn]:
        if len({rating.criterion for rating in ratings}) != len(ratings):
            raise ValueError("Expected unique rating criteria")
        return ratings


@dataclass(frozen=True)
class Writer:
    auth: Authorized
    staff_id: str
    manager: bool
    replay: bool


def timestamp(previous: datetime, milestone: datetime | None = None) -> datetime:
    return max(datetime.now(UTC), previous, milestone or previous)


async def seal(writer: Writer, cipher: FieldCipher, field: str, value: str) -> str:
    try:
        return await cipher.encrypt(key_name(writer.auth.ctx.tenant.tenant_id, "tenant_data"), field, value)
    except KeyDestroyed:
        raise conflict() from None


async def owns_employment(writer: Writer, employment_id: str) -> bool:
    return (
        await writer.auth.ctx.db.scalar(
            select(StaffEmployment.id).where(
                StaffEmployment.id == employment_id, StaffEmployment.staff_profile_id == writer.staff_id
            )
        )
        is not None
    )


async def audit(writer: Writer, target: str, action: str, row_id: str, *fields: str) -> None:
    ctx = writer.auth.ctx
    try:
        await ctx.db.flush()
    except DBAPIError:
        # SQL driver errors can include the bound ratings and sealed comments.
        raise ApiError(500, "internal", "Could not save the appraisal record.") from None
    await record_audit(
        ctx.db,
        ctx.tenant,
        AuditInput(
            action=f"m50.{target}.{action}",
            actor_kind="user",
            actor_id=ctx.user_id,
            target_type=target,
            target_id=row_id,
            changes=changes(*fields),
        ),
    )


async def create_goal(writer: Writer, body: bytes) -> StaffGoalOut:
    data = parse(GoalIn, body)
    ctx = writer.auth.ctx
    employment = await ctx.db.get(StaffEmployment, data.staff_employment_id)
    if employment is None:
        raise not_found()
    if not writer.manager and employment.staff_profile_id != writer.staff_id:
        raise forbidden()
    if data.appraisal_cycle_id is not None:
        cycle = await ctx.db.get(AppraisalCycle, data.appraisal_cycle_id)
        if cycle is None:
            raise not_found()
        if cycle.status == "closed":
            raise conflict()
    at = datetime.now(UTC)
    row = StaffGoal(
        **data.model_dump(),
        id=str(uuid4()),
        tenant_id=ctx.tenant.tenant_id,
        status="draft",
        created_at=at,
        updated_at=at,
    )
    ctx.db.add(row)
    await audit(
        writer, "staffGoal", "created", row.id, "staffEmploymentId", "appraisalCycleId", "title", "dueOn", "status"
    )
    return StaffGoalOut.model_validate(row, from_attributes=True)


async def goal_status(writer: Writer, goal_id: str, body: bytes) -> StaffGoalOut:
    row = await writer.auth.ctx.db.get(StaffGoal, goal_id, with_for_update=not writer.replay)
    if row is None:
        raise not_found()
    if not writer.manager:
        raise forbidden() if await owns_employment(writer, row.staff_employment_id) else not_found()
    if not writer.replay:
        status = parse(GoalStatusIn, body).status
        if status not in GOAL_TRANSITIONS.get(row.status, ()):
            raise conflict()
        row.status = status
        row.updated_at = timestamp(row.updated_at)
        await audit(writer, "staffGoal", "statusChanged", row.id, "status", "updatedAt")
    return StaffGoalOut.model_validate(row, from_attributes=True)


async def record_observation(writer: Writer, body: bytes, cipher: FieldCipher) -> StaffObservationOut:
    if not writer.manager:
        raise forbidden()
    data = parse(ObservationIn, body)
    if data.observed_staff_profile_id == writer.staff_id:
        raise _invalid("observedStaffProfileId")
    ctx = writer.auth.ctx
    observed = await ctx.db.get(RoleProfile, data.observed_staff_profile_id)
    if observed is None or observed.kind != "staff":
        raise not_found()
    await exists(writer.auth, ClassGroup, data.class_group_id)
    at = datetime.now(UTC)
    comments = (
        await seal(writer, cipher, "staff_observations.comments", data.comments) if data.comments is not None else None
    )
    row = StaffObservation(
        **data.model_dump(exclude={"comments"}),
        id=str(uuid4()),
        tenant_id=ctx.tenant.tenant_id,
        observer_staff_profile_id=writer.staff_id,
        status="draft",
        comments=comments,
        created_at=at,
        updated_at=at,
    )
    ctx.db.add(row)
    await audit(
        writer,
        "staffObservation",
        "recorded",
        row.id,
        "observedStaffProfileId",
        "observerStaffProfileId",
        "classGroupId",
        "observedAt",
        "focus",
        "ratings",
        "comments",
        "status",
    )
    return await service.observation_out(row, cipher)


async def observation_status(
    writer: Writer, observation_id: str, status: ObservationStatus, cipher: FieldCipher
) -> StaffObservationOut:
    row = await writer.auth.ctx.db.get(StaffObservation, observation_id, with_for_update=not writer.replay)
    if row is None:
        raise not_found()
    observer = row.observer_staff_profile_id == writer.staff_id
    observed = row.observed_staff_profile_id == writer.staff_id
    if not (writer.manager or observer or (observed and row.status != "draft")):
        raise not_found()
    sharing = status == "shared"
    if not (observer if sharing else observed):
        raise forbidden()
    if not writer.replay:
        if row.status != ("draft" if sharing else "shared"):
            raise conflict()
        at = timestamp(row.updated_at, row.shared_at)
        row.status = status
        row.updated_at = at
        if sharing:
            row.shared_at = at
        else:
            row.acknowledged_at = at
        await audit(
            writer,
            "staffObservation",
            status,
            row.id,
            "status",
            "updatedAt",
            "sharedAt" if sharing else "acknowledgedAt",
        )
    return await service.observation_out(row, cipher)
