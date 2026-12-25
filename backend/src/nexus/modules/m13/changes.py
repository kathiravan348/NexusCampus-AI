"""Preserve the learner and dated class history through registrar changes."""

from datetime import UTC, date, datetime, timedelta

from sqlalchemy import select

from nexus.core.hashchain import normalize_instant
from nexus.core.permissions import Authorized
from nexus.modules.m01.places import allowed_at
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m02.service import audit, not_found
from nexus.modules.m13 import writes
from nexus.modules.m13.models import Enrolment, Learner
from nexus.modules.m13.schemas import LearnerChangeIn
from nexus.modules.m15.models import ClassGroup
from nexus.modules.m15.service import invalid
from nexus.modules.m15.writes import conflict

STATES = {
    "pause": {"enrolled"},
    "resume": {"on_leave"},
    "withdraw": {"enrolled", "on_leave"},
    "return": {"withdrawn"},
    "move": {"enrolled", "on_leave"},
}


async def close(auth: Authorized, row: Enrolment, last: date, now: datetime) -> None:
    if last < row.effective_from:
        raise invalid("lastDay", "Earlier than an active enrolment")
    row.effective_to, row.updated_at, row.status = last, now, "withdrawn"
    await audit(auth, "m13.enrolment.withdrawn", "enrolment", row.id, ["status", "effectiveTo"])


async def change(auth: Authorized, identity: str, data: LearnerChangeIn) -> Learner:
    db = auth.ctx.db
    learner, institution = await writes._own_learner(auth, identity)
    if (
        learner.retention_state != "active"
        or learner.status not in STATES[data.action]
        or data.expected_at != normalize_instant(learner.updated_at)
    ):
        raise conflict("status", "Reload learner")
    rows = (
        await db.scalars(
            select(Enrolment)
            .where(Enrolment.learner_id == identity, Enrolment.status == "active")
            .order_by(Enrolment.id)
            .with_for_update()
        )
    ).all()
    active = {r.id: r for r in rows}
    if set(active) != set(data.active_ids):
        raise conflict("activeIds", "Reload enrolments")
    for row in rows:
        group = await db.get_one(ClassGroup, row.class_group_id)
        if group.institution_id != institution.id or not await allowed_at(
            auth, writes.MANAGE, institution.id, group.campus_id or learner.campus_id
        ):
            raise not_found()
    now = datetime.now(UTC)
    today = writes._today(institution)
    profile = await db.get_one(RoleProfile, learner.role_profile_id, with_for_update=True)
    if profile.institution_id != institution.id or not await allowed_at(
        auth, writes.MANAGE, institution.id, profile.campus_id
    ):
        raise not_found()
    if profile.status != ("inactive" if data.action == "return" else "active") or profile.kind != "learner":
        raise conflict("status", "Check role profile")
    if data.action == "move":
        source = active.get(data.source_id or "")
        assert data.enrolment
        dest = await db.get(ClassGroup, data.enrolment.class_group_id)
        if (
            not source
            or not dest
            or source.class_group_id == dest.id
            or source.program_id != dest.program_id
            or source.academic_year_id != dest.academic_year_id
        ):
            raise invalid("classGroupId", "Choose another class in the same programme and year")
        first = data.enrolment.effective_from
        if first <= source.effective_from or first > today:
            raise invalid("effectiveFrom", "Check move date")
        await close(auth, source, first - timedelta(days=1), now)
    elif data.action == "withdraw":
        assert data.last_day
        if not max(learner.admission_date, profile.effective_from) <= data.last_day <= today:
            raise invalid("lastDay", "Check leaving date")
        for row in rows:
            await close(auth, row, data.last_day, now)
        learner.status, learner.left_on = "withdrawn", data.last_day
        profile.status, profile.effective_to, profile.updated_at = "inactive", data.last_day, now
    elif data.action == "return":
        assert data.enrolment
        if rows or not learner.left_on or not learner.left_on < data.enrolment.effective_from <= today:
            raise invalid("effectiveFrom", "Check return date")
        learner.status, learner.left_on = "enrolled", None
        profile.status, profile.effective_to, profile.updated_at = "active", None, now
    else:
        learner.status = "on_leave" if data.action == "pause" else "enrolled"
    learner.updated_at = now
    await db.flush()
    if data.enrolment:
        await writes.enrol(auth, learner.id, data.enrolment)
    await audit(
        auth,
        "m13.learner." + data.action,
        "learner",
        learner.id,
        list(data.model_dump(by_alias=True, exclude_none=True)),
    )
    return learner
