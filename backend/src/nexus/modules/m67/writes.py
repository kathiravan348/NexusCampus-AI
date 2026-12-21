"""M67 staff writes."""

import json
from datetime import UTC, datetime
from uuid import uuid4

from pydantic.alias_generators import to_camel
from sqlalchemy import select

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.vault import KeyDestroyed, key_name
from nexus.modules.m13.models import Learner
from nexus.modules.m47.service import conflict, not_found
from nexus.modules.m56.writes import Writer
from nexus.modules.m60.write_router import _parse
from nexus.modules.m60.writes import invalid_field
from nexus.modules.m67 import service
from nexus.modules.m67.models import Application, Drive, Guidance, JobMatch, Offer, PlacementFile, Recruiter
from nexus.modules.m67.schemas import (
    ApplicationOut,
    DecideIn,
    DriveIn,
    DriveOut,
    DrivePatch,
    GuidanceIn,
    GuidanceOut,
    GuidancePatch,
    JobMatchOut,
    OfferIn,
    OfferOut,
    RecruiterIn,
    RecruiterOut,
    RecruiterPatch,
    ResultIn,
)


def fields(data: RecruiterIn | RecruiterPatch | DriveIn | DrivePatch | GuidanceIn | GuidancePatch) -> list[str]:
    return [to_camel(name) for name in type(data).model_fields if name in data.model_fields_set]


async def recruiter(writer: Writer, body: RecruiterIn | RecruiterPatch, row: Recruiter | None = None) -> RecruiterOut:
    ctx = writer.auth.ctx
    data = body.model_dump(exclude_unset=True)
    if row is None:
        row = Recruiter(
            id=f"recruiter-{uuid4()}",
            tenant_id=ctx.tenant.tenant_id,
            status="active",
            created_at=datetime.now(UTC),
            **data,
        )
        ctx.db.add(row)
    else:
        for name, value in data.items():
            setattr(row, name, value)
    await writer.audit("recruiter", row.id, *fields(body))
    return RecruiterOut.model_validate(row, from_attributes=True)


async def drive(writer: Writer, body: DriveIn | DrivePatch, row: Drive | None = None) -> DriveOut:
    auth = writer.auth
    data = body.model_dump(exclude_unset=True)
    now = datetime.now(UTC)
    if row is None:
        assert isinstance(body, DriveIn)
        if (await service.row_of(auth, Recruiter, body.recruiter_id)).status != "active":
            raise conflict()
        row = Drive(
            id=f"placement-drive-{uuid4()}",
            tenant_id=auth.ctx.tenant.tenant_id,
            recruiter_id=body.recruiter_id,
            status="draft",
            created_at=now,
            updated_at=now,
        )
        auth.ctx.db.add(row)
    else:
        old = await service.drive_out(auth, row)
        merged = old.model_dump(
            mode="json", by_alias=True, exclude={"id", "tenant_id", "status", "created_at", "updated_at"}
        )
        merged.update(body.model_dump(mode="json", by_alias=True, exclude_unset=True, exclude={"status"}))
        _parse(DriveIn, json.dumps(merged).encode())
        new_status = data.get("status", row.status)
        transitions = {"draft": "open", "open": "closed", "closed": "completed"}
        if new_status != row.status and new_status != transitions.get(row.status):
            raise conflict()
        if row.status in ("closed", "completed") and set(data) - {"status"}:
            raise conflict()
        if "rounds" in data and await auth.ctx.db.scalar(
            select(Application.id)
            .where(Application.drive_id == row.id, Application.current_round > len(data["rounds"]))
            .limit(1)
        ):
            raise conflict()
    if "eligibility" in data:
        eligibility = data.pop("eligibility")
        data.update(eligibility)
        data["eligible_programme_ids"] = data.pop("programme_ids")
    for name, value in data.items():
        setattr(row, name, value)
    row.updated_at = now
    await writer.audit("placementDrive", row.id, *fields(body), "updatedAt")
    return await service.drive_out(auth, row)


async def result(writer: Writer, row: Application, body: ResultIn) -> ApplicationOut:
    drive = await service.row_of(writer.auth, Drive, row.drive_id)
    outcome = body.outcome
    if outcome == "shortlist":
        if row.status != "applied":
            raise conflict()
    elif row.status not in ("shortlisted", "in_rounds"):
        raise conflict()
    if outcome == "advance":
        if row.current_round >= len(drive.rounds):
            raise conflict()
        row.current_round += 1
    row.status = {"shortlist": "shortlisted", "advance": "in_rounds"}.get(outcome, outcome)
    row.decided_by_staff_profile_id = writer.staff_id if outcome in ("selected", "not_selected") else None
    row.updated_at = datetime.now(UTC)
    await writer.audit("placementApplication", row.id, "status", "currentRound", "decidedByStaffProfileId", "updatedAt")
    return ApplicationOut.model_validate(row, from_attributes=True)


async def offer(writer: Writer, body: OfferIn) -> OfferOut:
    auth = writer.auth
    db = auth.ctx.db
    application = await service.row_of(auth, Application, body.application_id)
    if body.offer_letter_file_id is not None:
        file = await db.scalar(select(PlacementFile).where(PlacementFile.id == body.offer_letter_file_id))
        if (
            file is None
            or file.completed_at is None
            or file.kind != "offer_letter"
            or file.application_id != application.id
            or await db.scalar(select(Offer.id).where(Offer.offer_letter_file_id == file.id)) is not None
        ):
            raise invalid_field("offerLetterFileId")
    if (
        application.status != "selected"
        or await db.scalar(
            select(Offer.id)
            .where(Offer.application_id == application.id, Offer.status.in_(("offered", "accepted")))
            .limit(1)
        )
        is not None
    ):
        raise conflict()
    row = Offer(
        id=f"placement-offer-{uuid4()}",
        tenant_id=application.tenant_id,
        status="offered",
        responded_at=None,
        created_at=datetime.now(UTC),
        **body.model_dump(),
    )
    db.add(row)
    await writer.audit("placementOffer", row.id, *(to_camel(name) for name in OfferOut.model_fields))
    return OfferOut.model_validate(row, from_attributes=True)


async def revoke(writer: Writer, row: Offer) -> OfferOut:
    if row.status != "offered":
        raise conflict()
    row.status = "revoked"
    await writer.audit("placementOffer", row.id, "status")
    return OfferOut.model_validate(row, from_attributes=True)


async def guidance(
    writer: Writer,
    body: GuidanceIn | GuidancePatch,
    cipher: FieldCipher,
    row: Guidance | None = None,
    *,
    row_id: str | None = None,
) -> GuidanceOut:
    auth = writer.auth
    data = body.model_dump(exclude_unset=True)
    tenant = auth.ctx.tenant.tenant_id
    if row is None:
        assert isinstance(body, GuidanceIn)
        await service.row_of(auth, Learner, body.learner_id)
        row = Guidance(
            id=row_id or f"guidance-session-{uuid4()}", tenant_id=tenant, counsellor_staff_profile_id=writer.staff_id
        )
        auth.ctx.db.add(row)
    elif row.counsellor_staff_profile_id != writer.staff_id:
        raise not_found()
    try:
        for name in ("topic", "notes", "next_step"):
            if name in data and data[name] is not None:
                data[name] = await cipher.encrypt(
                    key_name(tenant, "field_health"), f"guidance_sessions.{name}", data[name]
                )
    except KeyDestroyed:
        raise conflict() from None
    for name, value in data.items():
        setattr(row, name, value)
    await writer.audit("guidanceSession", row.id, *fields(body))
    return await service.guidance_out(auth, row, cipher)


async def decide(writer: Writer, row: JobMatch, body: DecideIn, cipher: FieldCipher) -> JobMatchOut:
    if row.decision != "pending":
        raise conflict()
    row.decision = body.decision
    row.decided_by_staff_profile_id = writer.staff_id
    row.decided_at = datetime.now(UTC)
    await writer.audit("jobMatch", row.id, "decision", "decidedByStaffProfileId", "decidedAt")
    return await service.match_out(row, cipher)
