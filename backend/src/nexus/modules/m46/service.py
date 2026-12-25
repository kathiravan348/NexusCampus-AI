"""M46 reads and the three staff writes (review a risk score, create and update an intervention) as `m46.ts` (NEX-290).
No model is called: scores are read only (scoring through the M11 gateway comes later). A person reviews every score
and plans every intervention (A-4).

Visibility is the mock's `m46Access`, counting only staff profiles active on the institution's date (D103):
`m46.intervention.manage` holders with such a profile see the learners at the places of that right (NEX-881);
everyone also sees learners enrolled (M13 enrolment: class group and academic year) in course spaces
one of those profiles teaches. Guardians and learners hold no M46 permission and get `403` from the guard (A-3).
Review notes, plans, titles and outcomes are never logged, audited or echoed in errors (V-7)."""

import json
from dataclasses import dataclass
from datetime import UTC, date, datetime
from typing import Literal
from zoneinfo import ZoneInfo

from pydantic import BaseModel, ValidationError
from pydantic.alias_generators import to_camel
from sqlalchemy import ColumnElement, Select, and_, exists, false, func, or_, select
from sqlalchemy.dialects.postgresql import array
from sqlalchemy.orm import InstrumentedAttribute

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.fieldcrypto import FieldCipher, FieldUnreadable
from nexus.core.ids import new_id
from nexus.core.pagination import Page, PageQuery
from nexus.core.permissions import Authorized
from nexus.core.schemas import Contract
from nexus.core.vault import KeyDestroyed, key_name
from nexus.modules.m01.models import Institution
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m13.models import Enrolment, Learner
from nexus.modules.m15.places import learners_at
from nexus.modules.m30.models import CourseSpace
from nexus.modules.m30.service import not_found
from nexus.modules.m34.service import require_key
from nexus.modules.m46.models import EngagementSnapshot, Intervention, RiskScore
from nexus.modules.m46.schemas import (
    LEVELS,
    EngagementSnapshotOut,
    InterventionCreateIn,
    InterventionOut,
    InterventionUpdateIn,
    RiskReviewIn,
    RiskScoreOut,
)

READ = "m46.risk.read"
MANAGE = "m46.intervention.manage"
INVALID = "Invalid early warning field"
MAX_KEYS = 50
ID_MAX = 128
REVIEW_NOTE = "risk_scores.review_note"
INTERVENTION_TITLE = "interventions.title"
INTERVENTION_PLAN = "interventions.plan"
INTERVENTION_OUTCOME = "interventions.outcome"


def _forbidden() -> ApiError:
    return ApiError(403, "forbidden", "Your role does not allow this.")


def _invalid(*paths: str) -> ApiError:
    details = [ApiErrorDetail(path=path, message=INVALID) for path in paths]
    return ApiError(422, "invalid_request", "The request is not valid.", details)


def _conflict(message: str) -> ApiError:
    return ApiError(409, "conflict", message)


def _now() -> datetime:
    # The clock behind "today" and score expiry; tests freeze it (D103).
    return datetime.now(UTC)


async def _today(auth: Authorized) -> date:
    """The institution's date (D103), not the UTC or server date."""
    zone = await auth.ctx.db.scalar(select(Institution.time_zone).order_by(Institution.id).limit(1))
    if zone is None:
        raise _forbidden()
    return _now().astimezone(ZoneInfo(zone)).date()


def _active_staff(today: date) -> ColumnElement[bool]:
    return and_(
        RoleProfile.kind == "staff",
        RoleProfile.status == "active",
        RoleProfile.effective_from <= today,
        or_(RoleProfile.effective_to.is_(None), RoleProfile.effective_to >= today),
    )


async def _staff_profiles(auth: Authorized, today: date) -> list[str]:
    """The caller's staff profiles active on the institution's date, in id order."""
    rows = await auth.ctx.db.scalars(
        select(RoleProfile.id)
        .where(RoleProfile.person_id == auth.ctx.person_id, _active_staff(today))
        .order_by(RoleProfile.id)
    )
    return list(rows)


@dataclass(frozen=True)
class Access:
    """The mock's `m46Access` for one caller."""

    #: Learners at the places of `m46.intervention.manage`; `None` without that right or an active staff profile.
    managed: Select[str] | None
    staff_ids: list[str]
    today: date

    def learners(self, column: InstrumentedAttribute[str]) -> ColumnElement[bool]:
        """`column` is a learner the caller may see: one they manage or one in a space they teach."""
        if not self.staff_ids:
            return false()
        taught = CourseSpace.staff_profile_ids.overlap(
            array(self.staff_ids, type_=CourseSpace.staff_profile_ids.type.item_type)
        )
        in_space = exists().where(
            Enrolment.learner_id == column,
            Enrolment.class_group_id == func.any(CourseSpace.class_group_ids),
            or_(CourseSpace.academic_year_id.is_(None), Enrolment.academic_year_id == CourseSpace.academic_year_id),
            taught,
        )
        return or_(in_space, self.manages(column))

    def manages(self, column: InstrumentedAttribute[str]) -> ColumnElement[bool]:
        return false() if self.managed is None else column.in_(self.managed)


async def access(auth: Authorized) -> Access:
    """`m46.intervention.manage` widens the view only for a caller with an active staff profile: risk data never reaches
    anyone who is not staff today, whatever role a tenant builds (A-3, deny by default)."""
    today = await _today(auth)
    staff = await _staff_profiles(auth, today)
    return Access(learners_at(auth, MANAGE) if auth.grants.has(MANAGE) and staff else None, staff, today)


async def _check_learner(auth: Authorized, view: Access, learner_id: str | None, *, manage: bool = False) -> None:
    """`404` for an unknown, foreign (RLS) or inaccessible learner; `manage` for a write that needs that right there."""
    if learner_id is None:
        return
    here = view.manages(Learner.id) if manage else view.learners(Learner.id)
    found = await auth.ctx.db.scalar(select(Learner.id).where(Learner.id == learner_id, here))
    if found is None:
        raise not_found()


async def _page_rows[Row](auth: Authorized, statement: Select[Row], page: PageQuery) -> tuple[list[Row], int]:
    db = auth.ctx.db
    total = (await db.execute(select(func.count()).select_from(statement.order_by(None).subquery()))).scalar_one()
    rows = list((await db.scalars(statement.limit(page.page_size).offset(page.offset))).all())
    return rows, int(total)


async def _page[Row, Out: Contract](
    auth: Authorized, statement: Select[Row], page: PageQuery, out: type[Out]
) -> Page[Out]:
    rows, total = await _page_rows(auth, statement, page)
    return Page.of([out.model_validate(row, from_attributes=True) for row in rows], total, page)


async def _seal(auth: Authorized, cipher: FieldCipher, field: str, value: str) -> str:
    try:
        return await cipher.encrypt(key_name(auth.ctx.tenant.tenant_id, "tenant_data"), field, value)
    except KeyDestroyed:
        raise ApiError(500, "internal", "Unable to store the early warning record.") from None


async def _unseal_score(row: RiskScore, cipher: FieldCipher) -> RiskScoreOut:
    values = {column: getattr(row, column) for column in RiskScoreOut.model_fields}
    try:
        if values["review_note"] is not None:
            values["review_note"] = await cipher.decrypt(
                key_name(row.tenant_id, "tenant_data"), REVIEW_NOTE, values["review_note"]
            )
        return RiskScoreOut.model_validate(values)
    except (FieldUnreadable, ValidationError):
        raise ApiError(500, "internal", "Unable to read the early warning record.") from None


async def _unseal_intervention(row: Intervention, cipher: FieldCipher) -> InterventionOut:
    values = {column: getattr(row, column) for column in InterventionOut.model_fields}
    key = key_name(row.tenant_id, "tenant_data")
    try:
        values["title"] = await cipher.decrypt(key, INTERVENTION_TITLE, values["title"])
        values["plan"] = await cipher.decrypt(key, INTERVENTION_PLAN, values["plan"])
        if values["outcome"] is not None:
            values["outcome"] = await cipher.decrypt(key, INTERVENTION_OUTCOME, values["outcome"])
        return InterventionOut.model_validate(values)
    except (FieldUnreadable, ValidationError):
        raise ApiError(500, "internal", "Unable to read the early warning record.") from None


async def _sensitive_read(auth: Authorized, action: str, target_type: str, target_id: str) -> None:
    event = AuditInput(
        action=action,
        actor_kind="user",
        actor_id=auth.ctx.user_id,
        target_type=target_type,
        target_id=target_id,
        changes=(),
    )
    await record_audit(auth.ctx.db, auth.ctx.tenant, event)


def _level(level: str | None) -> str | None:
    if level is not None and level not in LEVELS:
        raise ApiError(
            400,
            "invalid_request",
            "The request is not valid.",
            [ApiErrorDetail(path="level", message="must be low, medium, or high")],
        )
    return level


def _active_score() -> ColumnElement[bool]:
    return RiskScore.valid_until >= _now()


async def engagement(auth: Authorized, page: PageQuery, learner_id: str | None) -> Page[EngagementSnapshotOut]:
    view = await access(auth)
    await _check_learner(auth, view, learner_id)
    statement = select(EngagementSnapshot).where(view.learners(EngagementSnapshot.learner_id))
    if learner_id is not None:
        statement = statement.where(EngagementSnapshot.learner_id == learner_id)
    return await _page(auth, statement.order_by(EngagementSnapshot.id), page, EngagementSnapshotOut)


async def risk_scores(
    auth: Authorized, page: PageQuery, learner_id: str | None, level: str | None, cipher: FieldCipher
) -> Page[RiskScoreOut]:
    view = await access(auth)
    await _check_learner(auth, view, learner_id)
    wanted = _level(level)
    statement = select(RiskScore).where(_active_score(), view.learners(RiskScore.learner_id))
    if learner_id is not None:
        statement = statement.where(RiskScore.learner_id == learner_id)
    if wanted is not None:
        statement = statement.where(RiskScore.level == wanted)
    rows, total = await _page_rows(auth, statement.order_by(RiskScore.id), page)
    items = [await _unseal_score(row, cipher) for row in rows]
    if any(item.review_note is not None for item in items):
        await _sensitive_read(auth, "m46.riskScore.sensitiveRead", "riskScore", learner_id or "riskScoreList")
    return Page.of(items, total, page)


async def risk_score(auth: Authorized, score_id: str, cipher: FieldCipher) -> RiskScoreOut:
    view = await access(auth)
    found = await auth.ctx.db.scalar(
        select(RiskScore).where(RiskScore.id == score_id, _active_score(), view.learners(RiskScore.learner_id))
    )
    if found is None:
        raise not_found()
    out = await _unseal_score(found, cipher)
    if out.review_note is not None:
        await _sensitive_read(auth, "m46.riskScore.sensitiveRead", "riskScore", out.id)
    return out


async def interventions(
    auth: Authorized, page: PageQuery, learner_id: str | None, cipher: FieldCipher
) -> Page[InterventionOut]:
    view = await access(auth)
    await _check_learner(auth, view, learner_id)
    statement = select(Intervention).where(view.learners(Intervention.learner_id))
    if learner_id is not None:
        statement = statement.where(Intervention.learner_id == learner_id)
    rows, total = await _page_rows(auth, statement.order_by(Intervention.id), page)
    items = [await _unseal_intervention(row, cipher) for row in rows]
    if items:
        await _sensitive_read(auth, "m46.intervention.sensitiveRead", "intervention", learner_id or "interventionList")
    return Page.of(items, total, page)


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
    """The checks every M46 write runs first, in the mock's order: module and `m46.risk.read` (guard), an active staff
    profile on the institution's date and (interventions) `m46.intervention.manage` (`403`)."""

    view: Access
    staff_id: str
    now: datetime


async def _writer(auth: Authorized, needs_manage: bool) -> Writer:
    view = await access(auth)
    if not view.staff_ids or (needs_manage and view.managed is None):
        raise _forbidden()
    return Writer(view, view.staff_ids[0], _now())


def _replay_key(auth: Authorized, route: Literal["c", "u"], key: str) -> str:
    """Scoped like the mock's key: tenant (RLS), user and route (create or update)."""
    return f"{route}:{auth.ctx.user_id}:{key}"


async def _audit(auth: Authorized, action: str, target: tuple[str, str], fields: list[str]) -> None:
    event = AuditInput(
        action=action,
        actor_kind="user",
        actor_id=auth.ctx.user_id,
        target_type=target[0],
        target_id=target[1],
        # Field names only: never the note, plan, title or outcome text.
        changes=changes(*fields, sensitive=["reviewNote", "title", "plan", "outcome"]),
    )
    await record_audit(auth.ctx.db, auth.ctx.tenant, event)


def _present(data: BaseModel, names: tuple[str, ...]) -> list[str]:
    present = data.model_dump(by_alias=True, exclude_none=True)
    return [name for name in names if name in present]


async def review_score(
    auth: Authorized, score_id: str, key: str | None, body: bytes, cipher: FieldCipher
) -> RiskScoreOut:
    """`POST /risk-scores/:id/review`: a person confirms or dismisses an open, unexpired score (A-4)."""
    w = await _writer(auth, needs_manage=False)
    db = auth.ctx.db
    score = await db.scalar(select(RiskScore).where(RiskScore.id == score_id).with_for_update())
    if score is None:
        raise not_found()
    await _check_learner(auth, w.view, score.learner_id)
    checked = require_key(key)
    replay = _replay_key(auth, "u", checked)
    if score.review_key == replay:  # the same user and key after the 24 h key window
        return await _unseal_score(score, cipher)
    if score.valid_until < w.now or score.status != "open":
        raise _conflict("This risk score is no longer open for review.")
    data = parse(RiskReviewIn, body)
    if data.status == "dismissed" and data.review_note is None:
        raise _invalid("reviewNote")
    score.status = data.status
    score.review_note = None if data.review_note is None else await _seal(auth, cipher, REVIEW_NOTE, data.review_note)
    # Never before the score was computed (DB check), even when the scorer's clock ran ahead.
    score.reviewed_by_staff_profile_id, score.reviewed_at = w.staff_id, max(w.now, score.computed_at)
    score.review_key = replay
    await db.flush()
    await _audit(auth, "m46.risk.reviewed", ("riskScore", score.id), _present(data, ("status", "reviewNote")))
    return await _unseal_score(score, cipher)


async def create_intervention(
    auth: Authorized, key: str | None, body: bytes, cipher: FieldCipher
) -> tuple[InterventionOut, bool]:
    """`POST /interventions`; returns the intervention and whether it was created (`201`) or replayed (`200`)."""
    w = await _writer(auth, needs_manage=True)
    db = auth.ctx.db
    learner = _learner_id(body)
    if learner is not None:
        await _check_learner(auth, w.view, learner, manage=True)
    replay = _replay_key(auth, "c", require_key(key))
    stored = await db.scalar(select(Intervention).where(Intervention.request_keys.any_() == replay))
    if stored is not None:
        return await _unseal_intervention(stored, cipher), False
    data = parse(InterventionCreateIn, body)
    if data.review_on is not None and data.review_on < data.start_on:
        raise _invalid("reviewOn")
    if data.risk_score_id is not None:
        score = await db.scalar(
            select(RiskScore.id).where(
                RiskScore.id == data.risk_score_id, RiskScore.learner_id == data.learner_id, _active_score()
            )
        )
        if score is None:
            raise _invalid("riskScoreId")
    owner = await db.scalar(
        select(RoleProfile.id).where(RoleProfile.id == data.owner_staff_profile_id, _active_staff(w.view.today))
    )
    if owner is None:
        raise _invalid("ownerStaffProfileId")
    row = Intervention(
        id=new_id("itv"),
        tenant_id=auth.ctx.tenant.tenant_id,
        learner_id=data.learner_id,
        risk_score_id=data.risk_score_id,
        kind=data.kind,
        title=await _seal(auth, cipher, INTERVENTION_TITLE, data.title),
        plan=await _seal(auth, cipher, INTERVENTION_PLAN, data.plan),
        owner_staff_profile_id=data.owner_staff_profile_id,
        created_by_staff_profile_id=w.staff_id,
        status="planned",
        start_on=data.start_on,
        review_on=data.review_on,
        outcome=None,
        created_at=w.now,
        updated_at=w.now,
        request_keys=[replay],
    )
    db.add(row)
    await db.flush()
    fields = _present(data, ("learnerId", "riskScoreId", "kind", "title", "plan", "ownerStaffProfileId", "startOn"))
    await _audit(auth, "m46.intervention.created", ("intervention", row.id), [*fields, "reviewOn", "status"])
    return await _unseal_intervention(row, cipher), True


def _learner_id(body: bytes) -> str | None:
    """The body's `learnerId` when it is a valid id, so a hidden learner is `404` before the key and body checks."""
    try:
        value = json.loads(body or b"null")
    except ValueError:
        return None
    learner = value.get("learnerId") if isinstance(value, dict) else None
    return learner if isinstance(learner, str) and 1 <= len(learner) <= ID_MAX else None


async def update_intervention(
    auth: Authorized, intervention_id: str, key: str | None, body: bytes, cipher: FieldCipher
) -> InterventionOut:
    """`PATCH /interventions/:id`: status, review date and outcome; never from `completed` or `cancelled`."""
    w = await _writer(auth, needs_manage=True)
    db = auth.ctx.db
    row = await db.scalar(select(Intervention).where(Intervention.id == intervention_id).with_for_update())
    if row is None:
        raise not_found()
    await _check_learner(auth, w.view, row.learner_id, manage=True)
    replay = _replay_key(auth, "u", require_key(key))
    if replay in row.request_keys:
        return await _unseal_intervention(row, cipher)
    if row.status in ("completed", "cancelled"):
        raise _conflict("This intervention is closed.")
    data = parse(InterventionUpdateIn, body)
    if data.status == "completed" and data.outcome is None:
        raise _invalid("outcome")
    if data.review_on is not None and data.review_on < row.start_on:
        raise _invalid("reviewOn")
    row.status, row.review_on = data.status, data.review_on
    row.outcome = None if data.outcome is None else await _seal(auth, cipher, INTERVENTION_OUTCOME, data.outcome)
    row.updated_at = max(w.now, row.created_at)
    row.request_keys = [*row.request_keys[-(MAX_KEYS - 1) :], replay]
    await db.flush()
    await _audit(auth, "m46.intervention.updated", ("intervention", row.id), ["status", "reviewOn", "outcome"])
    return await _unseal_intervention(row, cipher)
