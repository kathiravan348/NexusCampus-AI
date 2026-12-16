"""M90 governance (NEX-486) and policy (NEX-485) writes with metadata-only audit events."""

from __future__ import annotations

import calendar
from dataclasses import dataclass
from datetime import UTC, date, datetime
from typing import TYPE_CHECKING
from uuid import uuid4

from sqlalchemy import or_, select, text

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.permissions import Authorized
from nexus.modules.m01.models import Institution
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m13.models import Learner
from nexus.modules.m47.service import _today, conflict, forbidden, not_found
from nexus.modules.m90.models import (
    GovernanceBody,
    GovernanceMeeting,
    GovernanceMinutes,
    GovernanceMinutesAiSummary,
    GovernanceResolution,
    Policy,
    PolicyAcknowledgement,
    PolicyVersion,
)

if TYPE_CHECKING:
    from nexus.modules.m90.write_router import (
        AcknowledgeIn,
        ApproveVersionIn,
        CancelIn,
        MeetingIn,
        ResolutionIn,
        SummaryDecisionIn,
    )

INVALID_FIELD = "Invalid governance field"
_MEETING_SCHEDULED = "m90.governanceMeeting.scheduled"
_STAFF_AUDIENCES = frozenset({"all_staff", "teaching_staff", "governors"})


def invalid_field(*paths: str) -> ApiError:
    details = [ApiErrorDetail(path=path, message=INVALID_FIELD) for path in paths]
    return ApiError(422, "invalid_request", "The request is not valid.", details)


def _timestamp(*previous: datetime | None) -> datetime:
    return max(datetime.now(UTC), *(value for value in previous if value is not None))


@dataclass(frozen=True)
class Writer:
    auth: Authorized
    staff_id: str | None

    async def lock[Row: (GovernanceMeeting, GovernanceMinutes, GovernanceMinutesAiSummary, PolicyVersion)](
        self, model: type[Row], row_id: str
    ) -> Row:
        if "\x00" in row_id:
            raise not_found()
        statement = select(model).where(model.id == row_id).with_for_update()
        row = await self.auth.ctx.db.scalar(statement.execution_options(populate_existing=True))
        if row is None:
            raise not_found()
        return row

    def staff(self) -> str:
        if self.staff_id is None:  # pragma: no cover - the route guard resolves it for these writes
            raise not_found()
        return self.staff_id

    async def audit(self, target: str, action: str, row_id: str, *fields: str) -> None:
        ctx = self.auth.ctx
        await ctx.db.flush()
        await record_audit(
            ctx.db,
            ctx.tenant,
            AuditInput(
                action=f"m90.{target}.{action}",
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
            text("SELECT pg_advisory_xact_lock(hashtext(:key))"), {"key": f"m90.{key}:{tenant_id}"}
        )


async def _scheduled_by_caller(writer: Writer, meeting_id: str) -> bool:
    # Meetings keep no creator column: the scheduling audit event names the user (metadata only).
    found = await writer.auth.ctx.db.scalar(
        text("SELECT 1 FROM audit_events WHERE action = :action AND target_id = :id AND actor_id = :user LIMIT 1"),
        {"action": _MEETING_SCHEDULED, "id": meeting_id, "user": writer.auth.ctx.user_id},
    )
    return found is not None


async def schedule_meeting(writer: Writer, data: MeetingIn) -> tuple[GovernanceMeeting, bool]:
    ctx = writer.auth.ctx
    await writer.serialize("meeting")
    existing = await ctx.db.scalar(select(GovernanceMeeting).where(GovernanceMeeting.client_id == data.client_id))
    if existing is not None:
        if not await _scheduled_by_caller(writer, existing.id):
            raise conflict()
        return existing, False
    body = await ctx.db.scalar(select(GovernanceBody).where(GovernanceBody.id == data.body_id))
    if body is None:
        raise not_found()
    if body.institution_id is not None:
        status = await ctx.db.scalar(select(Institution.status).where(Institution.id == body.institution_id))
        if status != "active":
            raise conflict()
    presenters = {item.presenter_staff_profile_id for item in data.agenda} - {None}
    if presenters:
        known = set(
            await ctx.db.scalars(
                select(RoleProfile.id).where(RoleProfile.id.in_(presenters), RoleProfile.kind == "staff")
            )
        )
        if presenters - known:
            raise not_found()
    at = datetime.now(UTC)
    row = GovernanceMeeting(
        id=f"gvm-{uuid4()}",
        tenant_id=ctx.tenant.tenant_id,
        body_id=body.id,
        client_id=data.client_id,
        title=data.title,
        starts_at=data.starts_at,
        ends_at=data.ends_at,
        location=data.location,
        agenda=[item.model_dump(by_alias=True) for item in data.agenda],
        status="scheduled",
        pack_file_id=None,
        cancel_reason=None,
        created_at=at,
        updated_at=at,
    )
    ctx.db.add(row)
    fields = ("bodyId", "title", "startsAt", "endsAt", "location", "agenda", "status")
    await writer.audit("governanceMeeting", "scheduled", row.id, *fields)
    return row, True


async def hold_meeting(writer: Writer, row: GovernanceMeeting) -> None:
    now = datetime.now(UTC)
    if row.status != "scheduled" or row.starts_at > now:
        raise conflict()
    row.status, row.updated_at = "held", _timestamp(row.updated_at)
    await writer.audit("governanceMeeting", "held", row.id, "status", "updatedAt")


async def cancel_meeting(writer: Writer, row: GovernanceMeeting, data: CancelIn) -> None:
    if row.status != "scheduled":
        raise conflict()
    row.status, row.cancel_reason, row.updated_at = "cancelled", data.cancel_reason, _timestamp(row.updated_at)
    await writer.audit("governanceMeeting", "cancelled", row.id, "status", "cancelReason", "updatedAt")


async def record_resolution(writer: Writer, data: ResolutionIn) -> tuple[GovernanceResolution, bool]:
    ctx = writer.auth.ctx
    await writer.serialize("resolution")
    existing = await ctx.db.scalar(select(GovernanceResolution).where(GovernanceResolution.client_id == data.client_id))
    if existing is not None:
        if existing.recorded_by_staff_profile_id != writer.staff():
            raise conflict()
        return existing, False
    meeting = await ctx.db.scalar(select(GovernanceMeeting).where(GovernanceMeeting.id == data.meeting_id))
    if meeting is None:
        raise not_found()
    if meeting.status != "held":
        raise conflict()
    if not any(item.get("order") == data.agenda_order for item in meeting.agenda):
        raise invalid_field("agendaOrder")
    taken = await ctx.db.scalar(select(GovernanceResolution.id).where(GovernanceResolution.number == data.number))
    if taken is not None:
        raise conflict()
    at = datetime.now(UTC)
    row = GovernanceResolution(
        id=f"gvr-{uuid4()}",
        tenant_id=ctx.tenant.tenant_id,
        meeting_id=meeting.id,
        client_id=data.client_id,
        agenda_order=data.agenda_order,
        number=data.number,
        text=data.text,
        votes_for=data.votes_for,
        votes_against=data.votes_against,
        abstentions=data.abstentions,
        outcome=data.outcome,
        recorded_by_staff_profile_id=writer.staff(),
        created_at=at,
        updated_at=at,
    )
    ctx.db.add(row)
    fields = ("meetingId", "agendaOrder", "number", "text", "votesFor", "votesAgainst", "abstentions", "outcome")
    await writer.audit("governanceResolution", "recorded", row.id, *fields)
    return row, True


async def approve_minutes(writer: Writer, row: GovernanceMinutes) -> None:
    if row.status != "draft":
        raise conflict()
    at = _timestamp(row.updated_at, row.created_at)
    row.status, row.approved_by_staff_profile_id, row.approved_at, row.updated_at = "approved", writer.staff(), at, at
    fields = ("status", "approvedByStaffProfileId", "approvedAt", "updatedAt")
    await writer.audit("governanceMinutes", "approved", row.id, *fields)


async def decide_summary(writer: Writer, row: GovernanceMinutesAiSummary, data: SummaryDecisionIn) -> None:
    # A person decides; accepting a summary never approves the minutes (A-4).
    if row.decision != "pending":
        raise conflict()
    row.decision = data.decision
    if data.edited_summary is not None:
        row.summary = data.edited_summary
    row.decided_by_staff_profile_id, row.decided_at = writer.staff(), _timestamp(row.created_at)
    fields = ["decision", "decidedByStaffProfileId", "decidedAt"]
    if data.edited_summary is not None:
        fields.insert(1, "summary")
    await writer.audit("governanceMinutesAiSummary", data.decision, row.id, *fields)


def add_months(start: date, months: int) -> date:
    """The mock's `addMonthsIso`: same day of month, clamped to the month's last day."""
    total = start.year * 12 + start.month - 1 + months
    year, month = divmod(total, 12)
    day = min(start.day, calendar.monthrange(year, month + 1)[1])
    return date(year, month + 1, day)


async def approve_version(writer: Writer, row: PolicyVersion, data: ApproveVersionIn) -> None:
    ctx = writer.auth.ctx
    if row.status != "draft":
        raise conflict()
    if data.approving_body_id is not None:
        body = await ctx.db.scalar(select(GovernanceBody.id).where(GovernanceBody.id == data.approving_body_id))
        if body is None:
            raise not_found()
    policy = await ctx.db.scalar(select(Policy).where(Policy.id == row.policy_id))
    if policy is None:  # pragma: no cover - composite FK
        raise not_found()
    at = _timestamp(row.updated_at, row.created_at)
    previous = await ctx.db.scalars(
        select(PolicyVersion)
        .where(PolicyVersion.policy_id == row.policy_id, PolicyVersion.status == "approved", PolicyVersion.id != row.id)
        .with_for_update()
    )
    for old in previous:
        old.status, old.updated_at = "superseded", _timestamp(old.updated_at, at)
        await writer.audit("policyVersion", "superseded", old.id, "status", "updatedAt")
    row.status, row.approved_by_staff_profile_id, row.approved_at = "approved", writer.staff(), at
    row.approving_body_id, row.effective_from = data.approving_body_id, data.effective_from
    row.next_review_on = data.next_review_on or add_months(data.effective_from, policy.review_every_months)
    row.updated_at = at
    fields = ("status", "approvedByStaffProfileId", "approvedAt", "approvingBodyId", "effectiveFrom", "nextReviewOn")
    await writer.audit("policyVersion", "approved", row.id, *fields, "updatedAt")


async def _own_profile(auth: Authorized, kind: str, today: date) -> str | None:
    profile: str | None = await auth.ctx.db.scalar(
        select(RoleProfile.id)
        .where(
            RoleProfile.person_id == auth.ctx.person_id,
            RoleProfile.kind == kind,
            RoleProfile.status == "active",
            RoleProfile.effective_from <= today,
            or_(RoleProfile.effective_to.is_(None), RoleProfile.effective_to >= today),
        )
        .order_by(RoleProfile.id)
        .limit(1)
    )
    return profile


async def _own_learner(auth: Authorized, today: date) -> str | None:
    profiles = select(RoleProfile.id).where(
        RoleProfile.person_id == auth.ctx.person_id,
        RoleProfile.kind == "learner",
        RoleProfile.status == "active",
        RoleProfile.effective_from <= today,
        or_(RoleProfile.effective_to.is_(None), RoleProfile.effective_to >= today),
    )
    learner: str | None = await auth.ctx.db.scalar(
        select(Learner.id)
        .where(
            Learner.person_id == auth.ctx.person_id,
            Learner.status.in_(("enrolled", "on_leave")),
            Learner.role_profile_id.in_(profiles.scalar_subquery()),
        )
        .order_by(Learner.id)
        .limit(1)
    )
    return learner


async def resolve_subject(auth: Authorized, audiences: list[str]) -> tuple[str, str]:
    """The caller's own subject for the audiences (the mock's `resolveSubject`); never taken from the body."""
    today = await _today(auth)
    if _STAFF_AUDIENCES.intersection(audiences) and (staff := await _own_profile(auth, "staff", today)):
        return "staff", staff
    if "learners" in audiences and (learner := await _own_learner(auth, today)):
        return "learner", learner
    if "guardians" in audiences and (guardian := await _own_profile(auth, "guardian", today)):
        return "guardian", guardian
    raise forbidden()


async def acknowledge(writer: Writer, data: AcknowledgeIn, *, replay: bool) -> tuple[PolicyAcknowledgement, bool]:
    ctx = writer.auth.ctx
    await writer.serialize("acknowledgement")
    version = await ctx.db.scalar(select(PolicyVersion).where(PolicyVersion.id == data.policy_version_id))
    if version is None:
        raise not_found()
    policy = await ctx.db.scalar(select(Policy).where(Policy.id == version.policy_id))
    if policy is None:  # pragma: no cover - composite FK
        raise not_found()
    if not policy.active or version.status != "approved" or not version.acknowledgement_required:
        raise conflict()
    kind, subject_id = await resolve_subject(writer.auth, list(version.audiences))
    column = PolicyAcknowledgement.learner_id if kind == "learner" else PolicyAcknowledgement.role_profile_id
    existing = await ctx.db.scalar(
        select(PolicyAcknowledgement).where(
            PolicyAcknowledgement.policy_version_id == version.id,
            PolicyAcknowledgement.subject_kind == kind,
            column == subject_id,
        )
    )
    if existing is not None:
        if existing.client_id != data.client_id:
            raise conflict()
        return existing, False
    if replay:
        raise conflict()
    at = datetime.now(UTC)
    row = PolicyAcknowledgement(
        id=f"pa-{uuid4()}",
        tenant_id=ctx.tenant.tenant_id,
        policy_version_id=version.id,
        subject_kind=kind,
        role_profile_id=None if kind == "learner" else subject_id,
        learner_id=subject_id if kind == "learner" else None,
        client_id=data.client_id,
        acknowledged_at=at,
        created_at=at,
    )
    ctx.db.add(row)
    await writer.audit("policyAcknowledgement", "recorded", row.id, "policyVersionId", "subject", "acknowledgedAt")
    return row, True
