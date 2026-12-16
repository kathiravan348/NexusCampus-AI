"""M72 accreditation writes (NEX-455) with metadata-only audit events; rules as `m72-writes.ts`."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime
from typing import TYPE_CHECKING, Any
from uuid import uuid4

from sqlalchemy import select, text

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.permissions import Authorized
from nexus.modules.m01.models import Institution
from nexus.modules.m15.models import Program
from nexus.modules.m29.models import LessonPlan, OutcomeFramework
from nexus.modules.m47.models import Position
from nexus.modules.m47.service import conflict, not_found, own_active_staff
from nexus.modules.m57.models import Asset
from nexus.modules.m71.models import ResearchProject, ResearchPublication
from nexus.modules.m72 import service
from nexus.modules.m72.models import (
    AccreditationCriterion,
    AccreditationEvidenceLink,
    AccreditationFramework,
    AccreditationSelfStudyReport,
)

if TYPE_CHECKING:
    from nexus.modules.m72.write_router import EvidenceIn, ReviewIn, SectionIn, SectionReviewIn, StatusIn

INVALID_FIELD = "Invalid accreditation field"
_LINKED = "m72.accreditationEvidenceLink.linked"
_MAX_SECTIONS = 100
# Record-backed evidence kinds (the mock's `evidenceSources`); RLS keeps each lookup inside the tenant.
_SOURCES: dict[tuple[str, str], Any] = {
    ("M15", "program"): Program,
    ("M29", "lesson_plan"): LessonPlan,
    ("M29", "outcome_framework"): OutcomeFramework,
    ("M47", "position"): Position,
    ("M57", "asset"): Asset,
    ("M71", "research_project"): ResearchProject,
    ("M71", "research_publication"): ResearchPublication,
}


def invalid_field(*paths: str) -> ApiError:
    details = [ApiErrorDetail(path=path, message=INVALID_FIELD) for path in paths]
    return ApiError(422, "invalid_request", "The request is not valid.", details)


def _timestamp(*previous: datetime | None) -> datetime:
    return max(datetime.now(UTC), *(value for value in previous if value is not None))


def _instant(at: datetime) -> str:
    return at.astimezone(UTC).isoformat(timespec="microseconds").replace("+00:00", "Z")


@dataclass(frozen=True)
class Writer:
    auth: Authorized

    async def lock[Row: (AccreditationEvidenceLink, AccreditationSelfStudyReport)](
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
                action=f"m72.{target}.{action}",
                actor_kind="user",
                actor_id=ctx.user_id,
                target_type=target,
                target_id=row_id,
                changes=changes(*fields),
            ),
        )


async def _visible_framework(writer: Writer, framework_id: str) -> AccreditationFramework:
    return await service.framework(writer.auth, framework_id)


async def link_scope(writer: Writer, row: AccreditationEvidenceLink) -> None:
    """The link's criterion must sit in a framework the caller can see (the mock's `criterionFramework`)."""
    criterion = await service.criterion(writer.auth, row.criterion_id)
    await _visible_framework(writer, criterion.framework_id)


async def report_scope(writer: Writer, row: AccreditationSelfStudyReport) -> None:
    await _visible_framework(writer, row.framework_id)


async def link_evidence(writer: Writer, data: EvidenceIn) -> tuple[AccreditationEvidenceLink, bool]:
    ctx = writer.auth.ctx
    institution = await ctx.db.scalar(select(Institution).where(Institution.id == data.institution_id))
    if institution is None:
        raise not_found()
    criterion = await service.criterion(writer.auth, data.criterion_id)
    framework = await _visible_framework(writer, criterion.framework_id)
    model = _SOURCES.get((data.source_module, data.source_ref.entity))
    if model is None or await ctx.db.scalar(select(model.id).where(model.id == data.source_ref.id)) is None:
        raise not_found()
    tenant_id = ctx.tenant.tenant_id
    await ctx.db.execute(text("SELECT pg_advisory_xact_lock(hashtext(:key))"), {"key": f"m72.link:{tenant_id}"})
    existing = await ctx.db.scalar(
        select(AccreditationEvidenceLink).where(AccreditationEvidenceLink.client_id == data.client_id)
    )
    if existing is not None:
        # Links keep no creator column: the link audit event names the user (metadata only).
        mine = await ctx.db.scalar(
            text("SELECT 1 FROM audit_events WHERE action = :a AND target_id = :id AND actor_id = :u LIMIT 1"),
            {"a": _LINKED, "id": existing.id, "u": ctx.user_id},
        )
        if mine is None:
            raise conflict()
        return existing, False
    if framework.status != "active" or institution.type not in framework.institution_types:
        raise conflict()
    at = datetime.now(UTC)
    row = AccreditationEvidenceLink(
        id=f"ael-{uuid4()}",
        tenant_id=tenant_id,
        institution_id=institution.id,
        criterion_id=criterion.id,
        client_id=data.client_id,
        source_module=data.source_module,
        source_entity=data.source_ref.entity,
        source_id=data.source_ref.id,
        file_id=None,
        summary=data.summary,
        ai_suggested=False,
        status="proposed",
        reviewed_by_staff_profile_id=None,
        reviewed_at=None,
        created_at=at,
        updated_at=at,
    )
    ctx.db.add(row)
    fields = ("institutionId", "criterionId", "sourceModule", "sourceRef", "summary", "status")
    await writer.audit("accreditationEvidenceLink", "linked", row.id, *fields)
    return row, True


async def review_evidence(writer: Writer, row: AccreditationEvidenceLink, data: ReviewIn) -> None:
    if row.status != "proposed":
        raise conflict()
    staff = await own_active_staff(writer.auth)
    at = _timestamp(row.updated_at, row.created_at)
    row.status, row.reviewed_by_staff_profile_id, row.reviewed_at, row.updated_at = data.decision, staff, at, at
    fields = ("status", "reviewedByStaffProfileId", "reviewedAt", "updatedAt")
    await writer.audit("accreditationEvidenceLink", "reviewed", row.id, *fields)


async def save_section(writer: Writer, row: AccreditationSelfStudyReport, data: SectionIn) -> None:
    if row.status != "drafting":
        raise conflict()
    known = await writer.auth.ctx.db.scalar(
        select(AccreditationCriterion.id).where(
            AccreditationCriterion.id == data.criterion_id, AccreditationCriterion.framework_id == row.framework_id
        )
    )
    if known is None:
        raise invalid_field("criterionId")
    sections = [dict(section) for section in row.sections]
    index = next((i for i, s in enumerate(sections) if s.get("criterionId") == data.criterion_id), None)
    if index is None and len(sections) >= _MAX_SECTIONS:
        raise invalid_field("sections")
    # A person's save replaces the body and clears the AI label and the review (A-5).
    section = {
        "criterionId": data.criterion_id,
        "body": data.body,
        "aiDrafted": False,
        "reviewedByStaffProfileId": None,
        "reviewedAt": None,
    }
    if index is None:
        sections.append(section)
    else:
        sections[index] = section
    row.sections, row.updated_at = sections, _timestamp(row.updated_at)
    await writer.audit("accreditationSelfStudyReport", "sectionSaved", row.id, "sections", "updatedAt")


async def review_section(writer: Writer, row: AccreditationSelfStudyReport, data: SectionReviewIn) -> None:
    if row.status not in ("drafting", "in_review"):
        raise conflict()
    sections = [dict(section) for section in row.sections]
    index = next((i for i, s in enumerate(sections) if s.get("criterionId") == data.criterion_id), None)
    if index is None:
        raise invalid_field("criterionId")
    staff = await own_active_staff(writer.auth)
    at = _timestamp(row.updated_at)
    sections[index] = {**sections[index], "reviewedByStaffProfileId": staff, "reviewedAt": _instant(at)}
    row.sections, row.updated_at = sections, at
    await writer.audit("accreditationSelfStudyReport", "sectionReviewed", row.id, "sections", "updatedAt")


async def set_status(writer: Writer, row: AccreditationSelfStudyReport, data: StatusIn) -> None:
    moves = {("drafting", "in_review"), ("in_review", "drafting")}
    if (row.status, data.status) in moves:
        row.status, row.updated_at = data.status, _timestamp(row.updated_at)
        await writer.audit("accreditationSelfStudyReport", "status", row.id, "status", "updatedAt")
        return
    unreviewed = any(s.get("aiDrafted") and s.get("reviewedByStaffProfileId") is None for s in row.sections)
    if row.status != "in_review" or data.status != "approved" or unreviewed:
        raise conflict()
    staff = await own_active_staff(writer.auth)
    at = _timestamp(row.updated_at, row.created_at)
    row.status, row.approved_by_staff_profile_id, row.approved_at, row.updated_at = "approved", staff, at, at
    fields = ("status", "approvedByStaffProfileId", "approvedAt", "updatedAt")
    await writer.audit("accreditationSelfStudyReport", "approved", row.id, *fields)
