"""Tenant-wide staff visibility and atomic M40 writes, in D107 check order."""

import hashlib
import json
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from zoneinfo import ZoneInfo

from pydantic import ValidationError
from sqlalchemy import ColumnElement, Select, func, or_, select
from sqlalchemy.orm import InstrumentedAttribute

from nexus.core.audit import AuditInput, record_audit
from nexus.core.errors import ApiError
from nexus.core.fieldcrypto import FieldCipher, FieldUnreadable
from nexus.core.ids import new_id
from nexus.core.pagination import Page, PageQuery
from nexus.core.permissions import Authorized
from nexus.core.schemas import Contract
from nexus.core.vault import KeyDestroyed, key_name
from nexus.modules.m01.models import Institution
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m13.models import Learner
from nexus.modules.m30.service import not_found
from nexus.modules.m34.service import require_key
from nexus.modules.m40.models import Doubt, DoubtAnswer, ParentReport, TestPrepRow, WeakTopicPlan
from nexus.modules.m40.schemas import parse_answer

READ = "m40.series.read"
ANSWER = "m40.doubt.answer"


def visible(auth: Authorized, tenant_id: InstrumentedAttribute[str]) -> ColumnElement[bool]:
    """The M40 read grant sees every record in the viewer's tenant, as in the mock."""
    return tenant_id == auth.ctx.tenant.tenant_id


async def check_learner(auth: Authorized, learner_id: str | None) -> None:
    if learner_id is not None:
        await _found(auth, select(Learner.id).where(visible(auth, Learner.tenant_id), Learner.id == learner_id))


async def _found[R](auth: Authorized, statement: Select[R]) -> R:
    row = await auth.ctx.db.scalar(statement)
    if row is None:
        raise not_found()
    return row


async def check_parent[R: TestPrepRow](auth: Authorized, model: type[R], row_id: str) -> None:
    await _found(auth, select(model.id).where(visible(auth, model.tenant_id), model.id == row_id))


async def page[R: TestPrepRow, O: Contract](
    auth: Authorized,
    paging: PageQuery,
    model: type[R],
    out: type[O],
    *filters: ColumnElement[bool],
    view: Callable[[R], Awaitable[O]] | None = None,
) -> Page[O]:
    statement = select(model).where(visible(auth, model.tenant_id), *filters)
    db = auth.ctx.db
    total = (await db.execute(select(func.count()).select_from(statement.subquery()))).scalar_one()
    rows = await db.scalars(statement.order_by(model.id).limit(paging.page_size).offset(paging.offset))
    items = (
        [await view(row) for row in rows]
        if view is not None
        else [out.model_validate(row, from_attributes=True) for row in rows]
    )
    return Page.of(items, total, paging)


async def learner_page[R: TestPrepRow, O: Contract](
    auth: Authorized,
    paging: PageQuery,
    model: type[R],
    out: type[O],
    learner_column: InstrumentedAttribute[str],
    learner_id: str | None,
    *,
    view: Callable[[R], Awaitable[O]] | None = None,
) -> Page[O]:
    await check_learner(auth, learner_id)
    filters = () if learner_id is None else (learner_column == learner_id,)
    return await page(auth, paging, model, out, *filters, view=view)


async def unseal_record[O: Contract](out: type[O], cipher: FieldCipher, row: Doubt | DoubtAnswer | ParentReport) -> O:
    column = "teacher_comment" if isinstance(row, ParentReport) else "text"
    stored = row.teacher_comment if isinstance(row, ParentReport) else row.text
    values = {field: getattr(row, field) for field in out.model_fields}
    try:
        if stored is not None:
            values[column] = await cipher.decrypt(
                key_name(row.tenant_id, "tenant_data"), f"{row.__tablename__}.{column}", stored
            )
        return out.model_validate(values)
    except (FieldUnreadable, ValidationError):
        raise ApiError(500, "internal", "Unable to read the test prep record.") from None


def _now() -> datetime:
    return datetime.now(UTC)


def _forbidden() -> ApiError:
    return ApiError(403, "forbidden", "Your role does not allow this.")


def _conflict() -> ApiError:
    return ApiError(409, "conflict", "The test prep record cannot be changed.")


@dataclass(frozen=True)
class Writer:
    auth: Authorized
    staff_id: str
    now: datetime

    async def audit(self, action: str, target_type: str, target_id: str) -> None:
        ctx = self.auth.ctx
        await ctx.db.flush()
        await record_audit(
            ctx.db,
            ctx.tenant,
            AuditInput(
                action=action,
                actor_kind="user",
                actor_id=ctx.user_id,
                target_type=target_type,
                target_id=target_id,
                changes=(),
            ),
        )


async def writer(auth: Authorized) -> Writer:
    if not auth.grants.has(ANSWER):
        raise _forbidden()
    db = auth.ctx.db
    zone = await db.scalar(select(Institution.time_zone).order_by(Institution.id).limit(1))
    if zone is None:
        raise _forbidden()
    now = _now()
    today = now.astimezone(ZoneInfo(zone)).date()
    staff = await db.scalar(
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
    if staff is None:
        raise _forbidden()
    return Writer(auth, staff, now)


def _replay_key(header: str | None, *scope: str) -> str:
    checked = require_key(header.strip() if header else None)
    # JSON tuples keep the scope unambiguous and the persisted key bounded.
    return hashlib.sha256(json.dumps((*scope, checked), separators=(",", ":")).encode()).hexdigest()


async def _locked[R: TestPrepRow](auth: Authorized, model: type[R], row_id: str) -> R:
    return await _found(auth, select(model).where(visible(auth, model.tenant_id), model.id == row_id).with_for_update())


async def answer_doubt(
    w: Writer, doubt_id: str, header: str | None, body: bytes, cipher: FieldCipher
) -> tuple[DoubtAnswer, bool]:
    # The doubt lock serializes answer/close and same-path retries until their audit commits.
    doubt = await _locked(w.auth, Doubt, doubt_id)
    key = _replay_key(header, doubt_id)
    ctx = w.auth.ctx
    saved = await ctx.db.scalar(
        select(DoubtAnswer).where(
            visible(w.auth, DoubtAnswer.tenant_id),
            DoubtAnswer.request_user_id == ctx.user_id,
            DoubtAnswer.request_key == key,
        )
    )
    if saved is not None:
        return saved, False
    data = parse_answer(body)
    if doubt.status == "closed":
        raise _conflict()
    try:
        sealed = await cipher.encrypt(key_name(ctx.tenant.tenant_id, "tenant_data"), "doubt_answers.text", data.text)
    except KeyDestroyed:
        raise ApiError(500, "internal", "Unable to store the doubt answer.") from None
    answer = DoubtAnswer(
        id=new_id("dba"),
        tenant_id=ctx.tenant.tenant_id,
        doubt_id=doubt.id,
        kind="staff",
        text=sealed,
        ai_generated=False,
        tier=None,
        sources=[],
        answered_by_staff_profile_id=w.staff_id,
        verified_by_staff_profile_id=None,
        created_at=w.now,
        request_user_id=ctx.user_id,
        request_key=key,
    )
    ctx.db.add(answer)
    doubt.status = "answered"
    await w.audit("m40.doubt.answered", "doubt", doubt.id)
    return answer, True


async def verify_answer(w: Writer, doubt_id: str, answer_id: str, header: str | None) -> DoubtAnswer:
    await check_parent(w.auth, Doubt, doubt_id)
    answer = await _found(
        w.auth,
        select(DoubtAnswer)
        .where(visible(w.auth, DoubtAnswer.tenant_id), DoubtAnswer.id == answer_id, DoubtAnswer.doubt_id == doubt_id)
        .with_for_update(),
    )
    key = _replay_key(header, w.auth.ctx.user_id)
    if answer.verify_key == key:
        return answer
    if answer.kind != "ai" or answer.verified_by_staff_profile_id is not None:
        raise _conflict()
    answer.verified_by_staff_profile_id, answer.verify_key = w.staff_id, key
    await w.audit("m40.answer.verified", "doubtAnswer", answer.id)
    return answer


async def close_doubt(w: Writer, doubt_id: str, header: str | None) -> Doubt:
    doubt = await _locked(w.auth, Doubt, doubt_id)
    key = _replay_key(header, w.auth.ctx.user_id)
    if doubt.close_key == key:
        return doubt
    if doubt.status == "closed":
        raise _conflict()
    doubt.status, doubt.close_key = "closed", key
    await w.audit("m40.doubt.closed", "doubt", doubt.id)
    return doubt


async def share_plan(w: Writer, plan_id: str, header: str | None) -> WeakTopicPlan:
    plan = await _locked(w.auth, WeakTopicPlan, plan_id)
    key = _replay_key(header, w.auth.ctx.user_id)
    if plan.share_key == key:
        return plan
    if plan.status != "draft":
        raise _conflict()
    plan.status, plan.share_key = "shared", key
    plan.shared_by_staff_profile_id, plan.shared_at = w.staff_id, w.now
    await w.audit("m40.plan.shared", "weakTopicPlan", plan.id)
    return plan
