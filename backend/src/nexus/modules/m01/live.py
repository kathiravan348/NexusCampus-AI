"""Setup and live (NEX-792, D317): before an institution is live, nothing of it reaches a family.

A family member is a guardian or learner who is not staff today. Staff, administrators and partners are never held, so
they can test everything during setup."""

from datetime import UTC, datetime
from typing import Any

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.permissions import Authorized
from nexus.core.school_day import day_at_sql
from nexus.modules.m01.places import allowed_at
from nexus.modules.m01.schemas import ReadinessCheckOut, ReadinessOut

MANAGE = "m01.institution.manage"
HELD = "Institution is not live yet"

_STAFF_DAY = day_at_sql("s.institution_id")
_FAMILY = text(
    "SELECT i.id, i.live_at IS NOT NULL AS live FROM institutions i WHERE i.id IN ("  # noqa: S608
    "  SELECT institution_id FROM role_profiles WHERE person_id = :p AND kind IN ('guardian', 'learner')"
    "  UNION SELECT institution_id FROM learners WHERE person_id = :p"
    "  UNION SELECT l.institution_id FROM learners l JOIN current_guardians g ON g.learner_person_id = l.person_id"
    "    WHERE g.guardian_person_id = :p"
    ") AND NOT EXISTS (SELECT 1 FROM role_profiles s WHERE s.person_id = :p AND s.kind = 'staff'"
    f"  AND s.status = 'active' AND s.effective_from <= {_STAFF_DAY}"
    f"  AND (s.effective_to IS NULL OR s.effective_to >= {_STAFF_DAY}))"
)

_TODAY = day_at_sql(":i")
#: What each check counts, and whether going live needs it. The keys are part of the API.
_CHECKS: tuple[tuple[str, bool, str], ...] = (
    ("campus", True, "SELECT 1 FROM campuses WHERE institution_id = :i"),
    ("academicYear", True, f"SELECT 1 FROM academic_calendars WHERE institution_id = :i AND ends_on >= {_TODAY}"),  # noqa: S608
    ("classGroups", False, "SELECT 1 FROM class_groups WHERE institution_id = :i"),
    ("subjects", False, "SELECT 1 FROM subjects WHERE institution_id = :i AND active"),
    (
        "staff",
        False,
        "SELECT 1 FROM role_profiles WHERE institution_id = :i AND kind = 'staff' AND status = 'active' "  # noqa: S608
        f"AND (effective_to IS NULL OR effective_to >= {_TODAY})",
    ),
    ("notifications", False, "SELECT 1 FROM notification_templates WHERE enabled"),
)


async def family_places(db: AsyncSession, person_id: str) -> dict[str, bool]:
    """The institutions of a family member and whether each is live; empty for everybody else."""
    rows = await db.execute(_FAMILY, {"p": person_id})
    return {row.id: row.live for row in rows}


async def is_held(db: AsyncSession, person_id: str, institution_id: str | None = None) -> bool:
    """A message to this person must not go out. An event that names its institution is judged by that one."""
    places = await family_places(db, person_id)
    if not places:
        return False
    if institution_id is not None:
        live = await db.scalar(
            text("SELECT live_at IS NOT NULL FROM institutions WHERE id = :i"), {"i": institution_id}
        )
        return live is not True
    return not any(places.values())


async def hidden_from(db: AsyncSession, person_id: str | None) -> set[str]:
    """Institutions in setup whose content this viewer must not see: all of them for a family member, else none."""
    if person_id is None or not await family_places(db, person_id):
        return set()
    return set((await db.scalars(text("SELECT id FROM institutions WHERE live_at IS NULL"))).all())


async def _place(auth: Authorized, institution_id: str) -> Any:
    row = (
        await auth.ctx.db.execute(
            text("SELECT id, live_at FROM institutions WHERE id = :i FOR UPDATE"), {"i": institution_id}
        )
    ).first()
    if row is None or not await allowed_at(auth, MANAGE, institution_id, None):
        raise ApiError(404, "not_found", "Not found.")
    return row


async def _readiness(db: AsyncSession, institution_id: str, live_at: datetime | None) -> ReadinessOut:
    checks = []
    for key, required, query in _CHECKS:
        done = bool(await db.scalar(text(f"SELECT EXISTS ({query})"), {"i": institution_id}))
        checks.append(ReadinessCheckOut.model_validate({"key": key, "required": required, "done": done}))
    return ReadinessOut(institution_id=institution_id, live_at=live_at, checks=checks)


async def readiness(auth: Authorized, institution_id: str) -> ReadinessOut:
    row = await _place(auth, institution_id)
    return await _readiness(auth.ctx.db, institution_id, row.live_at)


async def go_live(auth: Authorized, institution_id: str) -> ReadinessOut:
    """Switches the institution live once; a second call changes nothing."""
    db = auth.ctx.db
    row = await _place(auth, institution_id)
    state = await _readiness(db, institution_id, row.live_at)
    if row.live_at is not None:
        return state
    missing = [check.key for check in state.checks if check.required and not check.done]
    if missing:
        raise ApiError(
            409,
            "conflict",
            "The institution is not ready.",
            [ApiErrorDetail(path=key, message="This is missing") for key in missing],
        )
    now = datetime.now(UTC)
    await db.execute(
        text("UPDATE institutions SET live_at = :n, updated_at = greatest(:n, updated_at) WHERE id = :i"),
        {"n": now, "i": institution_id},
    )
    await record_audit(
        db,
        auth.ctx.tenant,
        AuditInput(
            action="m01.institution.wentLive",
            actor_kind="user",
            actor_id=auth.ctx.user_id,
            target_type="institution",
            target_id=institution_id,
            changes=changes("liveAt"),
        ),
    )
    return state.model_copy(update={"live_at": now})
