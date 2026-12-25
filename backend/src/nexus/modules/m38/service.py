"""M38 reads and access checks as `m38.ts` (NEX-305). No model
is called: AI goal drafts are read only (drafting and approval through the M11 gateway come later).

Visibility is the mock's `m38Access` (need to know, G-6): `m38.plan.manage` holders see the plans of the learners at the
places of that right (NEX-881); everyone also sees plans where one of their staff profiles active on the
institution's date (D103) is the coordinator or on the team. Guardians and learners hold no M38 permission and get
`403` from the guard. `needsSummary`, strengths and notes are never logged, audited or echoed in errors."""

from dataclasses import dataclass
from datetime import UTC, date, datetime
from zoneinfo import ZoneInfo

from pydantic import ValidationError
from sqlalchemy import ColumnElement, Select, func, or_, select
from sqlalchemy.dialects.postgresql import array

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.errors import ApiError
from nexus.core.fieldcrypto import FieldCipher, FieldUnreadable
from nexus.core.pagination import Page, PageQuery
from nexus.core.permissions import Authorized
from nexus.core.schemas import Contract
from nexus.core.vault import key_name
from nexus.modules.m01.models import Institution
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m13.models import Learner
from nexus.modules.m15.places import learners_at
from nexus.modules.m30.service import not_found
from nexus.modules.m38.models import (
    SupportAccommodation,
    SupportGoal,
    SupportGoalProgress,
    SupportPlan,
    SupportSession,
)
from nexus.modules.m38.schemas import (
    AccommodationOut,
    GoalProgressOut,
    SupportGoalOut,
    SupportPlanOut,
    SupportSessionOut,
)

READ = "m38.plan.read"
MANAGE = "m38.plan.manage"
SESSION_NOTE = "support_sessions.note"
PROGRESS_NOTE = "support_goal_progress.note"


def _forbidden() -> ApiError:
    return ApiError(403, "forbidden", "Your role does not allow this.")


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

    #: Learners at the places of `m38.plan.manage`.
    managed: Select[str]
    staff_ids: list[str]

    def plans(self) -> ColumnElement[bool]:
        team = array(self.staff_ids, type_=SupportPlan.team_staff_profile_ids.type.item_type)
        return or_(
            SupportPlan.learner_id.in_(self.managed),
            SupportPlan.coordinator_staff_profile_id.in_(self.staff_ids),
            SupportPlan.team_staff_profile_ids.overlap(team),
        )


async def access(auth: Authorized, today: date | None = None) -> Access:
    day = today if today is not None else await _today(auth)
    return Access(learners_at(auth, MANAGE), await _staff_profiles(auth, day))


async def _check_learner(auth: Authorized, view: Access, learner_id: str | None) -> None:
    """`404` for an unknown, foreign (RLS) or inaccessible learner."""
    if learner_id is None:
        return
    found = await auth.ctx.db.scalar(view.managed.where(Learner.id == learner_id))
    if found is None:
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


@dataclass(frozen=True)
class SealedPage:
    cipher: FieldCipher
    plan_id: str
    action: str
    fields: tuple[str, ...]


async def _unseal[Out: Contract](out: type[Out], row: object, cipher: FieldCipher, *fields: str) -> Out:
    values = {column: getattr(row, column) for column in out.model_fields}
    key = key_name(values["tenant_id"], "field_health")
    try:
        for field in fields:
            column = field.split(".")[1]
            if values[column] is not None:
                values[column] = await cipher.decrypt(key, field, values[column])
        return out.model_validate(values)
    except (FieldUnreadable, ValidationError):
        raise ApiError(500, "internal", "Unable to read the support record.") from None


async def _page[Row, Out: Contract](
    auth: Authorized, statement: Select[Row], page: PageQuery, out: type[Out], sealed: SealedPage | None = None
) -> Page[Out]:
    db = auth.ctx.db
    total = (await db.execute(select(func.count()).select_from(statement.order_by(None).subquery()))).scalar_one()
    rows = (await db.scalars(statement.limit(page.page_size).offset(page.offset))).all()
    if sealed is None:
        return Page.of([out.model_validate(row, from_attributes=True) for row in rows], total, page)
    items = [await _unseal(out, row, sealed.cipher, *sealed.fields) for row in rows]
    if any(getattr(item, field.split(".")[1]) is not None for item in items for field in sealed.fields):
        await _audit(auth, sealed.action, ("supportPlan", sealed.plan_id), [])
    return Page.of(items, total, page)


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


async def goals(auth: Authorized, plan_id: str, page: PageQuery, cipher: FieldCipher) -> Page[SupportGoalOut]:
    found = await _plan(auth, await access(auth), plan_id)
    statement = select(SupportGoal).where(SupportGoal.plan_id == found.id).order_by(SupportGoal.id)
    sealed = SealedPage(
        cipher, found.id, "m38.goal.sensitiveRead", ("support_goals.statement", "support_goals.ai_draft_statement")
    )
    return await _page(auth, statement, page, SupportGoalOut, sealed)


async def accommodations(
    auth: Authorized, plan_id: str, page: PageQuery, cipher: FieldCipher
) -> Page[AccommodationOut]:
    found = await _plan(auth, await access(auth), plan_id)
    statement = (
        select(SupportAccommodation).where(SupportAccommodation.plan_id == found.id).order_by(SupportAccommodation.id)
    )
    sealed = SealedPage(cipher, found.id, "m38.accommodation.sensitiveRead", ("support_accommodations.details",))
    return await _page(auth, statement, page, AccommodationOut, sealed)


async def sessions(auth: Authorized, plan_id: str, page: PageQuery, cipher: FieldCipher) -> Page[SupportSessionOut]:
    found = await _plan(auth, await access(auth), plan_id)
    statement = select(SupportSession).where(SupportSession.plan_id == found.id).order_by(SupportSession.id)
    sealed = SealedPage(cipher, found.id, "m38.session.sensitiveRead", (SESSION_NOTE,))
    return await _page(auth, statement, page, SupportSessionOut, sealed)


async def progress(auth: Authorized, plan_id: str, page: PageQuery, cipher: FieldCipher) -> Page[GoalProgressOut]:
    found = await _plan(auth, await access(auth), plan_id)
    statement = (
        select(SupportGoalProgress)
        .join(SupportGoal, SupportGoal.id == SupportGoalProgress.goal_id)
        .where(SupportGoal.plan_id == found.id)
        .order_by(SupportGoalProgress.id)
    )
    sealed = SealedPage(cipher, found.id, "m38.progress.sensitiveRead", (PROGRESS_NOTE,))
    return await _page(auth, statement, page, GoalProgressOut, sealed)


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
