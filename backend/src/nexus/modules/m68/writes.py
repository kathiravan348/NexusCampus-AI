"""M68 internship and employer review writes."""

import json
from datetime import UTC, datetime
from uuid import uuid4

from pydantic.alias_generators import to_camel
from sqlalchemy import select

from nexus.core.fieldcrypto import FieldCipher
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m13.models import Learner
from nexus.modules.m47.service import conflict
from nexus.modules.m56.writes import Writer
from nexus.modules.m60.service import tenant_today
from nexus.modules.m60.write_router import _parse
from nexus.modules.m60.writes import invalid_field
from nexus.modules.m66.writes import own_row
from nexus.modules.m67.models import Recruiter
from nexus.modules.m67.service import row_of, seal_text
from nexus.modules.m68 import service
from nexus.modules.m68.models import EmployerReview, Internship
from nexus.modules.m68.schemas import EmployerReviewOut, InternshipIn, InternshipOut, InternshipPatch, ReviewIn


async def references(writer: Writer, row: Internship) -> None:
    auth = writer.auth
    await own_row(auth, Learner, row.learner_id)
    if row.recruiter_id is not None:
        await row_of(auth, Recruiter, row.recruiter_id)
    mentor = await own_row(auth, RoleProfile, row.mentor_staff_profile_id)
    today = await tenant_today(auth)
    if (
        mentor.kind != "staff"
        or mentor.status != "active"
        or mentor.effective_from > today
        or (mentor.effective_to is not None and mentor.effective_to < today)
    ):
        raise conflict()


async def create(writer: Writer, body: InternshipIn) -> InternshipOut:
    now = datetime.now(UTC)
    row = Internship(
        id=f"internship-{uuid4()}",
        tenant_id=writer.auth.ctx.tenant.tenant_id,
        status="planned",
        terminated_reason=None,
        created_at=now,
        updated_at=now,
        **body.model_dump(),
    )
    await references(writer, row)
    writer.auth.ctx.db.add(row)
    await writer.audit("internship", row.id, *(to_camel(name) for name in InternshipOut.model_fields))
    return InternshipOut.model_validate(row, from_attributes=True)


async def patch(writer: Writer, row: Internship, body: InternshipPatch, cipher: FieldCipher) -> InternshipOut:
    if row.status not in ("planned", "active"):
        raise conflict()
    data = body.model_dump(exclude_unset=True)
    if "status" in data and body.status not in (
        "terminated",
        {"planned": "active", "active": "completed"}[row.status],
    ):
        raise conflict()
    old = await service.internship_out(row, cipher)
    merged = old.model_dump(mode="json", by_alias=True, include=set(InternshipIn.model_fields))
    merged.update(
        body.model_dump(mode="json", by_alias=True, exclude_unset=True, exclude={"status", "terminated_reason"})
    )
    _parse(InternshipIn, json.dumps(merged).encode())
    if (data.get("status", row.status) == "terminated") != (
        data.get("terminated_reason", row.terminated_reason) is not None
    ):
        raise invalid_field("terminatedReason")
    if data.get("terminated_reason") is not None:
        data["terminated_reason"] = await seal_text(
            cipher, row.tenant_id, "internships.terminated_reason", data["terminated_reason"]
        )
    for name, value in data.items():
        setattr(row, name, value)
    row.updated_at = datetime.now(UTC)
    await references(writer, row)
    await writer.audit("internship", row.id, *(to_camel(name) for name in data), "updatedAt")
    return await service.internship_out(row, cipher)


async def review(
    writer: Writer, internship: Internship, body: ReviewIn, cipher: FieldCipher, row_id: str
) -> EmployerReviewOut:
    db = writer.auth.ctx.db
    if internship.status not in ("active", "completed") or await db.scalar(
        select(EmployerReview.id).where(
            EmployerReview.internship_id == internship.id, EmployerReview.stage == body.stage
        )
    ):
        raise conflict()
    row = EmployerReview(
        id=row_id,
        tenant_id=internship.tenant_id,
        internship_id=internship.id,
        submitted_via="mentor_entry",
        submitted_at=datetime.now(UTC),
        comments=await seal_text(cipher, internship.tenant_id, "employer_reviews.comments", body.comments)
        if body.comments is not None
        else None,
        **body.model_dump(exclude={"comments"}),
    )
    db.add(row)
    await writer.audit("employerReview", row.id, *(to_camel(name) for name in EmployerReviewOut.model_fields))
    return await service.review_out(row, cipher)
