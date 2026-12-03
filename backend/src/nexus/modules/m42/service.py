"""Tenant-wide staff reads and atomic registrar writes in D109 check order."""

import hashlib
import json
from dataclasses import dataclass
from datetime import UTC, datetime
from zoneinfo import ZoneInfo

from sqlalchemy import ColumnElement, Select, func, or_, select
from sqlalchemy.orm import InstrumentedAttribute

from nexus.core.audit import AuditInput, record_audit
from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.pagination import Page, PageQuery
from nexus.core.permissions import Authorized
from nexus.core.schemas import Contract
from nexus.modules.m01.models import Institution
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m13.models import Learner
from nexus.modules.m30.service import not_found
from nexus.modules.m42.models import ElectiveRegistration, HigherEdRow, PathAdvice, RegistrationWindow
from nexus.modules.m42.schemas import parse_decision

REGISTRATION_READ = "m42.registration.read"
AUDIT_READ = "m42.audit.read"
DECIDE = "m42.registration.decide"


def visible(auth: Authorized, tenant_id: InstrumentedAttribute[str]) -> ColumnElement[bool]:
    return tenant_id == auth.ctx.tenant.tenant_id


async def _found[R](auth: Authorized, statement: Select[R]) -> R:
    row = await auth.ctx.db.scalar(statement)
    if row is None:
        raise not_found()
    return row


async def window_filter(auth: Authorized, window_id: str | None) -> tuple[ColumnElement[bool], ...]:
    if window_id is None:
        return ()
    await _found(
        auth,
        select(RegistrationWindow.id).where(
            visible(auth, RegistrationWindow.tenant_id), RegistrationWindow.id == window_id
        ),
    )
    return (ElectiveRegistration.window_id == window_id,)


async def learner_filter(
    auth: Authorized, learner_column: InstrumentedAttribute[str], learner_id: str | None
) -> tuple[ColumnElement[bool], ...]:
    if learner_id is None:
        return ()
    await _found(auth, select(Learner.id).where(visible(auth, Learner.tenant_id), Learner.id == learner_id))
    return (learner_column == learner_id,)


async def page[R: HigherEdRow, O: Contract](
    auth: Authorized, paging: PageQuery, model: type[R], out: type[O], *filters: ColumnElement[bool]
) -> Page[O]:
    statement = select(model).where(visible(auth, model.tenant_id), *filters)
    db = auth.ctx.db
    total = (await db.execute(select(func.count()).select_from(statement.subquery()))).scalar_one()
    rows = await db.scalars(statement.order_by(model.id).limit(paging.page_size).offset(paging.offset))
    return Page.of([out.model_validate(row, from_attributes=True) for row in rows], total, paging)


def _now() -> datetime:
    return datetime.now(UTC)


def _forbidden() -> ApiError:
    return ApiError(403, "forbidden", "Your role does not allow this.")


def _conflict() -> ApiError:
    return ApiError(409, "conflict", "The higher education record cannot be changed.")


@dataclass(frozen=True)
class Writer:
    auth: Authorized
    staff_id: str
    now: datetime

    def replay_key(self, header: str | None, row_id: str) -> str:
        key = header.strip() if header else ""
        if not key:
            raise ApiError(
                400,
                "invalid_request",
                "The request is not valid.",
                [ApiErrorDetail(path="Idempotency-Key", message="Idempotency-Key is required")],
            )
        ctx = self.auth.ctx
        # Each route stores keys on its own target row.
        scope = json.dumps((ctx.tenant.tenant_id, ctx.user_id, row_id, key), separators=(",", ":"))
        return hashlib.sha256(scope.encode()).hexdigest()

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
    if not auth.grants.has(DECIDE):
        raise _forbidden()
    db = auth.ctx.db
    zone = await db.scalar(
        select(Institution.time_zone).where(visible(auth, Institution.tenant_id)).order_by(Institution.id).limit(1)
    )
    if zone is None:
        raise _forbidden()
    now = _now()
    today = now.astimezone(ZoneInfo(zone)).date()
    staff = await db.scalar(
        select(RoleProfile.id)
        .where(
            visible(auth, RoleProfile.tenant_id),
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


async def _locked[R: HigherEdRow](auth: Authorized, model: type[R], row_id: str) -> R:
    return await _found(auth, select(model).where(visible(auth, model.tenant_id), model.id == row_id).with_for_update())


async def decide_registration(w: Writer, row_id: str, header: str | None, body: bytes) -> ElectiveRegistration:
    row = await _locked(w.auth, ElectiveRegistration, row_id)
    key = w.replay_key(header, row.id)
    if key in row.decision_keys:
        return row
    decision = parse_decision(body).status
    window_status = await w.auth.ctx.db.scalar(
        select(RegistrationWindow.status).where(
            visible(w.auth, RegistrationWindow.tenant_id), RegistrationWindow.id == row.window_id
        )
    )
    if row.status not in ("submitted", "waitlisted") or row.status == decision or window_status in (None, "draft"):
        raise _conflict()
    row.status = decision
    row.decision_keys = [*row.decision_keys, key]
    if decision != "waitlisted":
        row.decided_by_staff_profile_id, row.decided_at = w.staff_id, w.now
    await w.audit("m42.registration.decided", "electiveRegistration", row.id)
    return row


async def review_advice(w: Writer, row_id: str, header: str | None) -> PathAdvice:
    row = await _locked(w.auth, PathAdvice, row_id)
    key = w.replay_key(header, row.id)
    if row.review_key == key:
        return row
    if row.status != "draft":
        raise _conflict()
    row.status, row.review_key = "reviewed", key
    row.reviewed_by_staff_profile_id, row.reviewed_at = w.staff_id, w.now
    await w.audit("m42.advice.reviewed", "pathAdvice", row.id)
    return row
