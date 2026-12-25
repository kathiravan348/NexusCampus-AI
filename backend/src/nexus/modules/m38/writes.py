"""M38 staff writes and durable offline replay for support sessions and goal progress."""

from dataclasses import dataclass
from datetime import date

from pydantic import BaseModel, ValidationError
from pydantic.alias_generators import to_camel
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.fieldcrypto import FieldCipher
from nexus.core.ids import new_id
from nexus.core.permissions import Authorized
from nexus.core.vault import KeyDestroyed, Vault
from nexus.modules.m15.places import learners_at
from nexus.modules.m30.service import not_found
from nexus.modules.m34.service import require_key
from nexus.modules.m38.models import SupportGoal, SupportGoalProgress, SupportPlan, SupportSession
from nexus.modules.m38.schemas import GoalProgressIn, GoalProgressOut, SupportSessionIn, SupportSessionOut
from nexus.modules.m38.service import (
    MANAGE,
    PROGRESS_NOTE,
    SESSION_NOTE,
    Access,
    _audit,
    _forbidden,
    _plan,
    _staff_profiles,
    _today,
    _unseal,
)
from nexus.modules.m83.keys import ensure_key

INVALID = "Invalid support record field"


def _invalid(*paths: str) -> ApiError:
    details = [ApiErrorDetail(path=path, message=INVALID) for path in paths]
    return ApiError(422, "invalid_request", "The request is not valid.", details)


def _conflict(message: str) -> ApiError:
    return ApiError(409, "conflict", message)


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
    found = await _plan(auth, Access(learners_at(auth, MANAGE), own), plan_id)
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


async def _seal_note(auth: Authorized, cipher: FieldCipher, vault: Vault, field: str, note: str | None) -> str | None:
    if note is None:
        return None
    try:
        key = await ensure_key(auth.ctx.db, auth.ctx.tenant, vault, "field_health")
        return await cipher.encrypt(key, field, note)
    except KeyDestroyed as exc:
        raise _conflict("The health key for this institution was destroyed") from exc


async def record_session(
    auth: Authorized,
    plan_id: str,
    key: str | None,
    body: bytes,
    cipher: FieldCipher,
    vault: Vault,
    *,
    replay_only: bool,
) -> tuple[SupportSessionOut, bool]:
    """`recordSupportSession`; returns the session and whether it was created (`201`) or replayed (`200`)."""
    w = await _writer(auth, plan_id, key)
    stored = await _stored_session(auth, w)
    if stored is not None:
        return await _unseal(SupportSessionOut, stored, cipher, SESSION_NOTE), False
    if replay_only:
        raise _conflict("The original support record is unavailable for replay.")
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
        note=await _seal_note(auth, cipher, vault, SESSION_NOTE, data.note),
        request_key=w.key,
    )
    try:
        await _insert(auth, row)
    except IntegrityError:
        # The same recorder and key were stored concurrently: answer as a replay.
        again = await _stored_session(auth, w)
        if again is None:
            raise
        return await _unseal(SupportSessionOut, again, cipher, SESSION_NOTE), False
    fields = _present(data, ("goalId", "date", "minutes", "note"))
    await _audit(auth, "m38.session.recorded", ("supportSession", row.id), fields)
    return await _unseal(SupportSessionOut, row, cipher, SESSION_NOTE), True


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
    auth: Authorized,
    plan_id: str,
    goal_id: str,
    key: str | None,
    body: bytes,
    cipher: FieldCipher,
    vault: Vault,
    *,
    replay_only: bool,
) -> tuple[GoalProgressOut, bool]:
    """`recordGoalProgress`; returns the rating and whether it was created (`201`) or replayed (`200`)."""
    w = await _writer(auth, plan_id, key)
    stored = await _stored_progress(auth, w, goal_id)
    if stored is not None:
        return await _unseal(GoalProgressOut, stored, cipher, PROGRESS_NOTE), False
    if replay_only:
        raise _conflict("The original support record is unavailable for replay.")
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
        note=await _seal_note(auth, cipher, vault, PROGRESS_NOTE, data.note),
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
        return await _unseal(GoalProgressOut, again, cipher, PROGRESS_NOTE), False
    fields = _present(data, ("recordedOn", "rating", "note"))
    await _audit(auth, "m38.progress.recorded", ("goalProgress", row.id), fields)
    return await _unseal(GoalProgressOut, row, cipher, PROGRESS_NOTE), True
