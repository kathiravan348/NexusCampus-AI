"""M87 aid application and eligibility match writes with metadata-only audit events."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import TYPE_CHECKING
from uuid import uuid4

from sqlalchemy import select, text

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.fieldcrypto import FieldCipher
from nexus.core.permissions import Authorized
from nexus.core.vault import KeyDestroyed, key_name
from nexus.modules.m01.models import AcademicCalendar
from nexus.modules.m47.service import _today, conflict, not_found
from nexus.modules.m87 import service
from nexus.modules.m87.models import AidApplication, AidEligibilityMatch, AidProgramme

if TYPE_CHECKING:
    from nexus.modules.m87.write_router import AidApplicationDecisionIn, AidApplicationIn, AidMatchDecisionIn

INVALID_FIELD = "Invalid aid field"
WITHDRAWABLE = frozenset({"draft", "submitted", "under_review"})


def invalid_field(*paths: str) -> ApiError:
    details = [ApiErrorDetail(path=path, message=INVALID_FIELD) for path in paths]
    return ApiError(422, "invalid_request", "The request is not valid.", details)


def _timestamp(*previous: datetime | None) -> datetime:
    floor = [value for value in previous if value is not None]
    return max(datetime.now(UTC), *floor)


async def _seal(cipher: FieldCipher, tenant_id: str, field: str, value: str) -> str:
    try:
        return await cipher.encrypt(key_name(tenant_id, "tenant_data"), field, value)
    except KeyDestroyed:
        raise conflict() from None


async def _audit(
    auth: Authorized,
    target_type: str,
    action: str,
    target_id: str,
    *fields: str,
    sensitive: tuple[str, ...] = (),
) -> None:
    ctx = auth.ctx
    await ctx.db.flush()
    await record_audit(
        ctx.db,
        ctx.tenant,
        AuditInput(
            action=f"m87.{target_type}.{action}",
            actor_kind="user",
            actor_id=ctx.user_id,
            target_type=target_type,
            target_id=target_id,
            changes=changes(*fields, sensitive=sensitive),
        ),
    )


async def lock_own_application(auth: Authorized, application_id: str) -> AidApplication:
    statement = (
        select(AidApplication)
        .where(
            AidApplication.tenant_id == auth.ctx.tenant.tenant_id,
            AidApplication.id == application_id,
            AidApplication.learner_id.in_(service.own_learners(auth)),
        )
        .with_for_update()
    )
    row = await auth.ctx.db.scalar(statement)
    if row is None:
        raise not_found()
    return row


async def lock_tenant_application(auth: Authorized, application_id: str) -> AidApplication:
    statement = (
        select(AidApplication)
        .where(AidApplication.tenant_id == auth.ctx.tenant.tenant_id, AidApplication.id == application_id)
        .with_for_update()
    )
    row = await auth.ctx.db.scalar(statement)
    if row is None:
        raise not_found()
    return row


async def lock_match(auth: Authorized, match_id: str) -> AidEligibilityMatch:
    statement = (
        select(AidEligibilityMatch)
        .where(AidEligibilityMatch.tenant_id == auth.ctx.tenant.tenant_id, AidEligibilityMatch.id == match_id)
        .with_for_update()
    )
    row = await auth.ctx.db.scalar(statement)
    if row is None:
        raise not_found()
    return row


async def apply_for_aid(
    auth: Authorized, data: AidApplicationIn, cipher: FieldCipher, *, replay: bool
) -> tuple[AidApplication, bool]:
    ctx = auth.ctx
    tenant_id = ctx.tenant.tenant_id
    await ctx.db.execute(
        text("SELECT pg_advisory_xact_lock(hashtext(:key))"),
        {"key": f"m87.apply:{tenant_id}"},
    )
    own = set(await ctx.db.scalars(service.own_learners(auth)))
    existing = await ctx.db.scalar(
        select(AidApplication).where(
            AidApplication.tenant_id == tenant_id,
            AidApplication.client_id == data.client_id,
        )
    )
    if existing is not None:
        if existing.learner_id not in own:
            raise conflict()
        return existing, False
    if replay:
        raise conflict()

    if data.learner_id not in own:
        raise invalid_field("learnerId")
    today = await _today(auth)
    programme_id = await ctx.db.scalar(
        select(AidProgramme.id).where(
            AidProgramme.tenant_id == tenant_id,
            AidProgramme.id == data.programme_id,
            AidProgramme.active.is_(True),
            AidProgramme.opens_on <= today,
            AidProgramme.closes_on >= today,
        )
    )
    if programme_id is None:
        raise invalid_field("programmeId")
    year_id = await ctx.db.scalar(
        select(AcademicCalendar.id).where(
            AcademicCalendar.tenant_id == tenant_id,
            AcademicCalendar.id == data.academic_year_id,
        )
    )
    if year_id is None:
        raise invalid_field("academicYearId")
    open_existing = await ctx.db.scalar(
        select(AidApplication.id).where(
            AidApplication.tenant_id == tenant_id,
            AidApplication.learner_id == data.learner_id,
            AidApplication.programme_id == data.programme_id,
            AidApplication.academic_year_id == data.academic_year_id,
            AidApplication.status.notin_(("rejected", "withdrawn")),
        )
    )
    if open_existing is not None:
        raise conflict()

    sealed = (
        await _seal(cipher, tenant_id, "aid_applications.statement", data.statement)
        if data.statement is not None
        else None
    )
    now = datetime.now(UTC)
    row = AidApplication(
        id=f"aid-app-{uuid4()}",
        tenant_id=tenant_id,
        programme_id=data.programme_id,
        learner_id=data.learner_id,
        academic_year_id=data.academic_year_id,
        client_id=data.client_id,
        status="draft",
        statement=sealed,
        document_file_ids=list(data.document_file_ids),
        submitted_at=None,
        decided_by_staff_profile_id=None,
        decided_at=None,
        decision_note=None,
        created_at=now,
        updated_at=now,
    )
    ctx.db.add(row)
    fields = ["programmeId", "learnerId", "academicYearId", "status", "documentFileIds"]
    if sealed is not None:
        fields.append("statement")
    await _audit(auth, "aidApplication", "created", row.id, *fields, sensitive=("statement",))
    return row, True


async def submit_application(auth: Authorized, row: AidApplication) -> None:
    if row.status != "draft":
        raise conflict()
    now = _timestamp(row.created_at, row.updated_at)
    row.status = "submitted"
    row.submitted_at = now
    row.updated_at = now
    await _audit(auth, "aidApplication", "submitted", row.id, "status", "submittedAt", "updatedAt")


async def withdraw_application(auth: Authorized, row: AidApplication) -> None:
    if row.status not in WITHDRAWABLE:
        raise conflict()
    now = _timestamp(row.created_at, row.updated_at)
    row.status = "withdrawn"
    fields = ["status", "updatedAt"]
    if row.submitted_at is None:
        row.submitted_at = now
        fields.append("submittedAt")
    row.updated_at = now
    await _audit(auth, "aidApplication", "withdrawn", row.id, *fields)


async def review_application(auth: Authorized, row: AidApplication) -> None:
    if row.status != "submitted":
        raise conflict()
    now = _timestamp(row.created_at, row.updated_at)
    row.status = "under_review"
    row.updated_at = now
    await _audit(auth, "aidApplication", "reviewed", row.id, "status", "updatedAt")


async def decide_application(
    auth: Authorized, row: AidApplication, staff_id: str, data: AidApplicationDecisionIn, cipher: FieldCipher
) -> None:
    if row.status != "under_review":
        raise conflict()
    now = _timestamp(row.created_at, row.updated_at, row.submitted_at)
    row.status = data.decision
    row.decided_by_staff_profile_id = staff_id
    row.decided_at = now
    row.decision_note = (
        None if data.note is None else await _seal(cipher, row.tenant_id, "aid_applications.decision_note", data.note)
    )
    row.updated_at = now
    fields = ["status", "decidedByStaffProfileId", "decidedAt", "updatedAt"]
    if data.note is not None:
        fields.append("decisionNote")
    await _audit(auth, "aidApplication", "decided", row.id, *fields, sensitive=("decisionNote",))


async def decide_match(auth: Authorized, row: AidEligibilityMatch, staff_id: str, data: AidMatchDecisionIn) -> None:
    if row.decision != "pending":
        raise conflict()
    now = _timestamp(row.created_at)
    row.decision = data.decision
    row.decided_by_staff_profile_id = staff_id
    row.decided_at = now
    await _audit(auth, "aidEligibilityMatch", "decided", row.id, "decision", "decidedByStaffProfileId", "decidedAt")
