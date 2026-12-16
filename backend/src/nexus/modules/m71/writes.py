"""M71 research writes (NEX-489) with metadata-only audit events; rules as `m71-writes.ts`."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime
from typing import TYPE_CHECKING
from uuid import uuid4

from sqlalchemy import select, text

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.permissions import Authorized
from nexus.modules.m01.models import Institution
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m13.models import Learner
from nexus.modules.m47.service import _today, conflict, forbidden, not_found
from nexus.modules.m71.models import ResearchEthicsApproval, ResearchGrant, ResearchProject

if TYPE_CHECKING:
    from nexus.modules.m71.write_router import (
        EthicsDecisionIn,
        GrantIn,
        GrantOutcomeIn,
        GrantSubmitIn,
        ProjectIn,
        ProjectStatusIn,
    )

INVALID_FIELD = "Invalid research field"
_PROPOSED = "m71.researchProject.proposed"
_DRAFTED = "m71.researchGrant.drafted"
_PROJECT_NEXT: dict[str, tuple[str, ...]] = {"proposed": ("active", "withdrawn"), "active": ("completed", "withdrawn")}


def invalid_field(*paths: str) -> ApiError:
    details = [ApiErrorDetail(path=path, message=INVALID_FIELD) for path in paths]
    return ApiError(422, "invalid_request", "The request is not valid.", details)


def _timestamp(*previous: datetime | None) -> datetime:
    return max(datetime.now(UTC), *(value for value in previous if value is not None))


@dataclass(frozen=True)
class Writer:
    auth: Authorized
    staff_id: str | None

    async def lock[Row: (ResearchProject, ResearchGrant, ResearchEthicsApproval)](
        self, model: type[Row], row_id: str
    ) -> Row:
        if "\x00" in row_id:
            raise not_found()
        statement = select(model).where(model.id == row_id).with_for_update()
        row = await self.auth.ctx.db.scalar(statement.execution_options(populate_existing=True))
        if row is None:
            raise not_found()
        return row

    async def audit(self, target: str, action: str, row_id: str, *fields: str) -> None:
        ctx = self.auth.ctx
        await ctx.db.flush()
        await record_audit(
            ctx.db,
            ctx.tenant,
            AuditInput(
                action=f"m71.{target}.{action}",
                actor_kind="user",
                actor_id=ctx.user_id,
                target_type=target,
                target_id=row_id,
                changes=changes(*fields),
            ),
        )

    async def serialize(self, key: str) -> None:
        tenant_id = self.auth.ctx.tenant.tenant_id
        await self.auth.ctx.db.execute(
            text("SELECT pg_advisory_xact_lock(hashtext(:key))"), {"key": f"m71.{key}:{tenant_id}"}
        )

    async def created_by_caller(self, action: str, row_id: str) -> bool:
        # Projects and grants keep no creator column: the create audit event names the user (metadata only).
        found = await self.auth.ctx.db.scalar(
            text("SELECT 1 FROM audit_events WHERE action = :action AND target_id = :id AND actor_id = :user LIMIT 1"),
            {"action": action, "id": row_id, "user": self.auth.ctx.user_id},
        )
        return found is not None


async def propose_project(writer: Writer, data: ProjectIn) -> tuple[ResearchProject, bool]:
    ctx = writer.auth.ctx
    team = [member.staff_profile_id for member in data.team]
    known = set(
        await ctx.db.scalars(select(RoleProfile.id).where(RoleProfile.id.in_(team), RoleProfile.kind == "staff"))
    )
    if set(team) - known:
        raise invalid_field("team")
    if data.learner_ids:
        learners = set(await ctx.db.scalars(select(Learner.id).where(Learner.id.in_(data.learner_ids))))
        if set(data.learner_ids) - learners:
            raise invalid_field("learnerIds")
    await writer.serialize("project")
    existing = await ctx.db.scalar(select(ResearchProject).where(ResearchProject.client_id == data.client_id))
    if existing is not None:
        if not await writer.created_by_caller(_PROPOSED, existing.id):
            raise conflict()
        return existing, False
    today = await _today(writer.auth)
    active = set(
        await ctx.db.scalars(
            select(RoleProfile.id).where(
                RoleProfile.id.in_(team),
                RoleProfile.status == "active",
                RoleProfile.effective_from <= today,
                (RoleProfile.effective_to.is_(None)) | (RoleProfile.effective_to >= today),
            )
        )
    )
    if set(team) - active:
        raise invalid_field("team")
    if await ctx.db.scalar(select(ResearchProject.id).where(ResearchProject.code == data.code)) is not None:
        raise conflict()
    institution = await ctx.db.scalar(select(Institution.id).order_by(Institution.created_at, Institution.id).limit(1))
    if institution is None:  # pragma: no cover - every tenant has an institution
        raise not_found()
    at = datetime.now(UTC)
    row = ResearchProject(
        id=f"rpr-{uuid4()}",
        tenant_id=ctx.tenant.tenant_id,
        institution_id=institution,
        client_id=data.client_id,
        code=data.code,
        title=data.title,
        summary=data.summary,
        status="proposed",
        start_on=data.start_on,
        end_on=data.end_on,
        team=[member.model_dump(by_alias=True) for member in data.team],
        learner_ids=list(data.learner_ids),
        created_at=at,
        updated_at=at,
    )
    ctx.db.add(row)
    fields = ("code", "title", "summary", "status", "startOn", "endOn", "team", "learnerIds")
    await writer.audit("researchProject", "proposed", row.id, *fields)
    return row, True


async def set_project_status(writer: Writer, row: ResearchProject, data: ProjectStatusIn) -> None:
    if data.status not in _PROJECT_NEXT.get(row.status, ()):
        raise conflict()
    if data.end_on is not None and data.end_on < row.start_on:
        raise invalid_field("endOn")
    row.status = data.status
    if data.status == "completed":
        row.end_on = data.end_on
    row.updated_at = _timestamp(row.updated_at)
    await writer.audit("researchProject", "status", row.id, "status", "endOn", "updatedAt")


async def draft_grant(writer: Writer, data: GrantIn) -> tuple[ResearchGrant, bool]:
    ctx = writer.auth.ctx
    project = await ctx.db.scalar(select(ResearchProject).where(ResearchProject.id == data.project_id))
    if project is None:
        raise not_found()
    await writer.serialize("grant")
    existing = await ctx.db.scalar(select(ResearchGrant).where(ResearchGrant.client_id == data.client_id))
    if existing is not None:
        if not await writer.created_by_caller(_DRAFTED, existing.id):
            raise conflict()
        return existing, False
    if project.status not in ("proposed", "active"):
        raise conflict()
    at = datetime.now(UTC)
    row = ResearchGrant(
        id=f"rgr-{uuid4()}",
        tenant_id=ctx.tenant.tenant_id,
        project_id=project.id,
        client_id=data.client_id,
        sponsor_name=data.sponsor_name,
        sponsor_reference=None,
        provider_key=None,
        status="drafting",
        currency=data.currency,
        requested_amount=data.requested_amount,
        awarded_amount=None,
        submitted_at=None,
        awarded_on=None,
        starts_on=None,
        ends_on=None,
        agreement_file_id=None,
        created_at=at,
        updated_at=at,
    )
    ctx.db.add(row)
    fields = ("projectId", "sponsorName", "status", "currency", "requestedAmount")
    await writer.audit("researchGrant", "drafted", row.id, *fields)
    return row, True


async def submit_grant(writer: Writer, row: ResearchGrant, data: GrantSubmitIn) -> None:
    if row.status != "drafting":
        raise conflict()
    at = _timestamp(row.updated_at, row.created_at)
    row.status, row.submitted_at, row.sponsor_reference, row.updated_at = "submitted", at, data.sponsor_reference, at
    await writer.audit("researchGrant", "submitted", row.id, "status", "submittedAt", "sponsorReference", "updatedAt")


async def record_outcome(writer: Writer, row: ResearchGrant, data: GrantOutcomeIn) -> None:
    if row.status != "submitted":
        raise conflict()
    if data.awarded_amount is not None and data.awarded_amount > row.requested_amount:
        raise invalid_field("awardedAmount")
    row.status = data.outcome
    row.awarded_amount, row.awarded_on = data.awarded_amount, data.awarded_on
    row.starts_on, row.ends_on = data.starts_on, data.ends_on
    row.updated_at = _timestamp(row.updated_at)
    fields = ("status", "awardedAmount", "awardedOn", "startsOn", "endsOn", "updatedAt")
    await writer.audit("researchGrant", "outcome", row.id, *fields)


async def submit_ethics(writer: Writer, row: ResearchEthicsApproval) -> None:
    if row.status != "draft":
        raise conflict()
    at = _timestamp(row.updated_at, row.created_at)
    row.status, row.submitted_at, row.updated_at = "submitted", at, at
    await writer.audit("researchEthicsApproval", "submitted", row.id, "status", "submittedAt", "updatedAt")


async def check_not_on_team(writer: Writer, row: ResearchEthicsApproval) -> None:
    """A decider on the project's team (any of their own profiles) is refused, as the mock (403)."""
    ctx = writer.auth.ctx
    team = await ctx.db.scalar(select(ResearchProject.team).where(ResearchProject.id == row.project_id))
    own = set(await ctx.db.scalars(select(RoleProfile.id).where(RoleProfile.person_id == ctx.person_id)))
    if any(member.get("staffProfileId") in own for member in team or ()):
        raise forbidden()


async def decide_ethics(writer: Writer, row: ResearchEthicsApproval, data: EthicsDecisionIn) -> None:
    if row.status != "submitted":
        raise conflict()
    if writer.staff_id is None:  # pragma: no cover - the route guard resolves it
        raise forbidden()
    at = _timestamp(row.updated_at, row.submitted_at)
    row.status, row.decided_by_staff_profile_id, row.decided_at = data.decision, writer.staff_id, at
    row.conditions, row.valid_from, row.valid_until = data.conditions, data.valid_from, data.valid_until
    row.updated_at = at
    fields = ("status", "decidedByStaffProfileId", "decidedAt", "conditions", "validFrom", "validUntil", "updatedAt")
    await writer.audit("researchEthicsApproval", "decided", row.id, *fields)
