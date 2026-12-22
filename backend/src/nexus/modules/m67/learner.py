"""M67 learner writes."""

import json
from datetime import UTC, datetime
from uuid import uuid4
from zoneinfo import ZoneInfo

from pydantic.alias_generators import to_camel
from sqlalchemy import func, or_, select

from nexus.core.fieldcrypto import FieldCipher
from nexus.modules.m01.models import Institution
from nexus.modules.m13.models import Enrolment
from nexus.modules.m47.service import conflict, not_found
from nexus.modules.m56.writes import Writer
from nexus.modules.m60.writes import invalid_field
from nexus.modules.m61.service import tenant_date
from nexus.modules.m67 import service
from nexus.modules.m67.models import Application, Drive, Offer, PlacementFile, ResumeReview
from nexus.modules.m67.schemas import ApplicationIn, ApplicationOut, OfferOut, ResponseIn, ResumeReviewOut, ReviewIn


async def own_application(writer: Writer, row_id: str) -> Application:
    row = await service.row_of(writer.auth, Application, row_id)
    if row.learner_id != writer.staff_id:
        raise not_found()
    return row


async def in_programmes(writer: Writer, programme_ids: list[str], now: datetime) -> bool:
    """The learner's own active enrolment today decides; an empty list means every programme (D251)."""
    if not programme_ids:
        return True
    today = await tenant_date(writer.auth, now)
    found = await writer.auth.ctx.db.scalar(
        select(Enrolment.id)
        .where(
            Enrolment.tenant_id == writer.auth.ctx.tenant.tenant_id,
            Enrolment.learner_id == writer.staff_id,
            Enrolment.status == "active",
            Enrolment.program_id.in_(programme_ids),
            Enrolment.effective_from <= today,
            or_(Enrolment.effective_to.is_(None), Enrolment.effective_to >= today),
        )
        .limit(1)
    )
    return found is not None


async def apply(writer: Writer, body: ApplicationIn) -> ApplicationOut:
    auth = writer.auth
    db = auth.ctx.db
    file = await db.scalar(select(PlacementFile).where(PlacementFile.id == body.resume_file_id))
    if file is None or file.kind != "resume" or file.completed_at is None or file.learner_id != writer.staff_id:
        raise invalid_field("resumeFileId")
    drive = await service.row_of(auth, Drive, body.drive_id)
    now = datetime.now(UTC)
    if (
        drive.status != "open"
        or not drive.opens_at <= now <= drive.closes_at
        or await db.scalar(
            select(Application.id)
            .where(
                Application.drive_id == drive.id,
                Application.learner_id == writer.staff_id,
                Application.status != "withdrawn",
            )
            .limit(1)
        )
        is not None
    ):
        raise conflict()
    if not await in_programmes(writer, drive.eligible_programme_ids, now):
        raise invalid_field("driveId")
    row = Application(
        id=f"placement-application-{uuid4()}",
        tenant_id=drive.tenant_id,
        learner_id=writer.staff_id,
        status="applied",
        current_round=0,
        decided_by_staff_profile_id=None,
        created_at=now,
        updated_at=now,
        **body.model_dump(),
    )
    db.add(row)
    await writer.audit("placementApplication", row.id, *(to_camel(name) for name in ApplicationOut.model_fields))
    return ApplicationOut.model_validate(row, from_attributes=True)


async def withdraw(writer: Writer, row: Application) -> ApplicationOut:
    if row.status not in ("applied", "shortlisted", "in_rounds"):
        raise conflict()
    row.status = "withdrawn"
    row.updated_at = datetime.now(UTC)
    await writer.audit("placementApplication", row.id, "status", "updatedAt")
    return ApplicationOut.model_validate(row, from_attributes=True)


async def respond(writer: Writer, row: Offer, body: ResponseIn) -> OfferOut:
    row.status = body.response
    row.responded_at = datetime.now(UTC)
    await writer.audit("placementOffer", row.id, "status", "respondedAt")
    return OfferOut.model_validate(row, from_attributes=True)


async def review(writer: Writer, body: ReviewIn, cipher: FieldCipher, row_id: str) -> ResumeReviewOut:
    auth = writer.auth
    db = auth.ctx.db
    if body.application_id is not None:
        await own_application(writer, body.application_id)
    zone = await db.scalar(select(Institution.time_zone).order_by(Institution.id).limit(1))
    if zone is None:
        raise not_found()
    now = datetime.now(UTC)
    today = now.astimezone(ZoneInfo(zone)).date()
    count = await db.scalar(
        select(func.count())
        .select_from(ResumeReview)
        .where(
            ResumeReview.learner_id == writer.staff_id,
            func.date(func.timezone(zone, ResumeReview.created_at)) == today,
        )
    )
    if count is not None and count >= 3:
        raise conflict()
    row = ResumeReview(
        id=row_id,
        tenant_id=auth.ctx.tenant.tenant_id,
        learner_id=writer.staff_id,
        application_id=body.application_id,
        suggestions=[{"section": "Experience", "suggestion": "Describe achievements using specific examples."}],
        reasons=await service.seal_text(
            cipher,
            auth.ctx.tenant.tenant_id,
            "resume_reviews.reasons",
            json.dumps(["Specific examples help readers understand experience."]),
        ),
        created_at=now,
    )
    db.add(row)
    await writer.audit("resumeReview", row.id, *(to_camel(name) for name in ResumeReviewOut.model_fields))
    return await service.resume_out(row, cipher)
