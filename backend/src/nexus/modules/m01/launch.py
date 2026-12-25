"""Launch sign-offs (NEX-817, D326): the institution says that its imports, training, first roll call and first billing
are finished. The records stay here; `nexus.agent.launch` sends Control counts and days only."""

from datetime import datetime
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import text

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.permissions import Authorized
from nexus.modules.m01.live import MANAGE
from nexus.modules.m01.places import allowed_at
from nexus.modules.m01.schemas import LaunchOut, LaunchStep, LaunchStepOut

#: Step, what counts as a record of it, and whether signing needs one. Imports belong to the whole tenant,
#: and people can be typed in instead, so that step and training are the institution's own word.
STEPS: tuple[tuple[LaunchStep, str | None, bool], ...] = (
    ("imports", "SELECT count(*) FROM import_jobs WHERE status = 'completed'", False),
    ("training", None, False),
    (
        "firstRollCall",
        "SELECT count(*) FROM attendance_sessions WHERE institution_id = :i AND status <> 'open'",
        True,
    ),
    (
        "firstBilling",
        "SELECT count(*) FROM fee_invoices f JOIN learners l ON l.id = f.learner_id "
        "WHERE l.institution_id = :i AND f.status <> 'void'",
        True,
    ),
)


_PLACE = "SELECT id, time_zone FROM institutions WHERE id = :i"
_LOCKED = "SELECT id, time_zone FROM institutions WHERE id = :i FOR UPDATE"


async def _place(auth: Authorized, institution_id: str, *, lock: bool = False) -> Any:
    row = (
        await auth.ctx.db.execute(
            text(_LOCKED if lock else _PLACE),
            {"i": institution_id},
        )
    ).first()
    if row is None or not await allowed_at(auth, MANAGE, institution_id, None):
        raise ApiError(404, "not_found", "Not found.")
    return row


async def _steps(auth: Authorized, institution_id: str) -> LaunchOut:
    db = auth.ctx.db
    rows = await db.execute(
        text("SELECT step, signed_on FROM launch_signoffs WHERE institution_id = :i"), {"i": institution_id}
    )
    signed = {row.step: row.signed_on for row in rows}
    steps = []
    for key, query, _ in STEPS:
        params = {"i": institution_id} if query and ":i" in query else {}
        count = int(await db.scalar(text(query), params) or 0) if query else None
        steps.append(LaunchStepOut(key=key, count=count, signed_on=signed.get(key)))
    return LaunchOut(institution_id=institution_id, steps=steps)


async def launch(auth: Authorized, institution_id: str) -> LaunchOut:
    await _place(auth, institution_id)
    return await _steps(auth, institution_id)


async def sign(auth: Authorized, institution_id: str, step: LaunchStep, signed: bool) -> LaunchOut:
    """Signs a step today, in the institution's time zone, or takes it back; saying the same again changes nothing."""
    db = auth.ctx.db
    place = await _place(auth, institution_id, lock=True)
    state = await _steps(auth, institution_id)
    now = next(row for row in state.steps if row.key == step)
    if signed == (now.signed_on is not None):
        return state
    if signed:
        needs_record = next(row[2] for row in STEPS if row[0] == step)
        if needs_record and not now.count:
            raise ApiError(
                409, "conflict", "There is no record of this step yet.", [ApiErrorDetail(path="count", message="None")]
            )
        await db.execute(
            text("INSERT INTO launch_signoffs (institution_id, step, tenant_id, signed_on) VALUES (:i, :s, :t, :d)"),
            {
                "i": institution_id,
                "s": step,
                "t": auth.ctx.tenant.tenant_id,
                "d": datetime.now(ZoneInfo(place.time_zone)).date(),
            },
        )
    else:
        await db.execute(
            text("DELETE FROM launch_signoffs WHERE institution_id = :i AND step = :s"),
            {"i": institution_id, "s": step},
        )
    await record_audit(
        db,
        auth.ctx.tenant,
        AuditInput(
            action="m01.launch.signed" if signed else "m01.launch.takenBack",
            actor_kind="user",
            actor_id=auth.ctx.user_id,
            target_type="institution",
            target_id=institution_id,
            changes=changes(step),
        ),
    )
    return await _steps(auth, institution_id)
