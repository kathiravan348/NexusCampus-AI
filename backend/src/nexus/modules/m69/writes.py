"""M69 guarded record changes."""

import json
from datetime import UTC, datetime
from decimal import Decimal
from uuid import uuid4

from pydantic.alias_generators import to_camel
from sqlalchemy import select

from nexus.core.fieldcrypto import FieldCipher
from nexus.modules.m13.models import Learner
from nexus.modules.m15.models import Subject
from nexus.modules.m47.service import conflict, not_found
from nexus.modules.m54.service import values
from nexus.modules.m56.writes import Writer
from nexus.modules.m60.write_router import WriteInput, _parse
from nexus.modules.m69 import files, service
from nexus.modules.m69.models import Agreement, Checklist, Enrolment, Profile, Transfer, Visa
from nexus.modules.m69.schemas import (
    AgreementIn,
    AgreementOut,
    AgreementPatch,
    ChecklistOut,
    DecideChecklist,
    DecideTransfer,
    EnrolmentIn,
    EnrolmentOut,
    ProfileIn,
    ProfileOut,
    ProfilePatch,
    StatusIn,
    TransferOut,
    VisaIn,
    VisaOut,
    VisaPatch,
)


def fields(body: WriteInput) -> list[str]:
    return [to_camel(name) for name in type(body).model_fields if name in body.model_fields_set]


def transition(old: str, new: str, transitions: dict[str, tuple[str, ...]], *, unchanged: bool = True) -> None:
    if (not unchanged or old != new) and new not in transitions.get(old, ()):
        raise conflict()


async def profile(writer: Writer, body: ProfileIn | ProfilePatch, row: Profile | None = None) -> ProfileOut:
    auth = writer.auth
    now = datetime.now(UTC)
    if row is None:
        assert isinstance(body, ProfileIn)
        await service.row_of(auth, Learner, body.learner_id)
        if await auth.ctx.db.scalar(select(Profile.id).where(Profile.learner_id == body.learner_id)):
            raise conflict()
        row = Profile(
            id=f"international-profile-{uuid4()}",
            tenant_id=auth.ctx.tenant.tenant_id,
            passport_file_ids=[],
            created_at=now,
            updated_at=now,
            **body.model_dump(),
        )
        auth.ctx.db.add(row)
        changed = [to_camel(name) for name in ProfileOut.model_fields]
    else:
        assert isinstance(body, ProfilePatch)
        await files.check_ids(
            writer, row.learner_id, row.passport_file_ids, body.passport_file_ids, "passport", "passportFileIds"
        )
        changed = fields(body)
        merged = ProfileOut.model_validate(row, from_attributes=True).model_dump(
            mode="json",
            by_alias=True,
            exclude={"id", "tenant_id", "created_at", "updated_at", "passport_file_ids"},
        )
        merged.update(body.model_dump(mode="json", by_alias=True, exclude_unset=True, exclude={"passport_file_ids"}))
        _parse(ProfileIn, json.dumps(merged).encode())
        for name, value in body.model_dump(exclude_unset=True).items():
            setattr(row, name, value)
        row.updated_at = now
    await writer.audit("internationalProfile", row.id, *changed)
    return ProfileOut.model_validate(row, from_attributes=True)


async def visa(writer: Writer, body: VisaIn | VisaPatch, cipher: FieldCipher, row: Visa | None = None) -> VisaOut:
    auth = writer.auth
    now = datetime.now(UTC)
    data = body.model_dump(exclude_unset=True)
    tenant = auth.ctx.tenant.tenant_id
    if row is None:
        assert isinstance(body, VisaIn)
        await service.row_of(auth, Learner, body.learner_id)
        if not await auth.ctx.db.scalar(select(Profile.id).where(Profile.learner_id == body.learner_id)):
            raise not_found()
        row = Visa(id=f"visa-record-{uuid4()}", tenant_id=tenant, file_ids=[], created_at=now, updated_at=now)
        auth.ctx.db.add(row)
        changed = [to_camel(name) for name in VisaOut.model_fields]
    else:
        assert isinstance(body, VisaPatch)
        transition(
            row.status,
            data.get("status", row.status),
            {"planned": ("applied",), "applied": ("granted", "refused"), "granted": ("expired",)},
        )
        await files.check_ids(writer, row.learner_id, row.file_ids, body.file_ids, "visa", "fileIds")
        # A replacement can be validated without opening the previous sealed note.
        old = (
            VisaOut.model_validate({**values(row, VisaOut, "conditions"), "conditions": data["conditions"]})
            if "conditions" in data
            else await service.visa_out(row, cipher)
        )
        merged = old.model_dump(
            mode="json", by_alias=True, exclude={"id", "tenant_id", "created_at", "updated_at", "file_ids"}
        )
        merged.update(body.model_dump(mode="json", by_alias=True, exclude_unset=True, exclude={"file_ids"}))
        _parse(VisaIn, json.dumps(merged).encode())
        changed = fields(body)
    if "conditions" in data:
        data["conditions"] = await service.seal(cipher, tenant, "visa_records.conditions", data["conditions"])
    for name, value in data.items():
        setattr(row, name, value)
    row.updated_at = now
    await writer.audit("visaRecord", row.id, *changed)
    return await service.visa_out(row, cipher)


async def agreement(writer: Writer, body: AgreementIn | AgreementPatch, row: Agreement | None = None) -> AgreementOut:
    auth = writer.auth
    if row is None:
        assert isinstance(body, AgreementIn)
        row = Agreement(
            id=f"exchange-agreement-{uuid4()}",
            tenant_id=auth.ctx.tenant.tenant_id,
            status="draft",
            created_at=datetime.now(UTC),
            **body.model_dump(),
        )
        auth.ctx.db.add(row)
        changed = [to_camel(name) for name in AgreementOut.model_fields]
    else:
        data = body.model_dump(exclude_unset=True)
        transition(row.status, data.get("status", row.status), {"draft": ("active",), "active": ("expired",)})
        merged = AgreementOut.model_validate(row, from_attributes=True).model_dump(
            mode="json", by_alias=True, exclude={"id", "tenant_id", "created_at", "status"}
        )
        merged.update(body.model_dump(mode="json", by_alias=True, exclude_unset=True, exclude={"status"}))
        _parse(AgreementIn, json.dumps(merged).encode())
        for name, value in data.items():
            setattr(row, name, value)
        changed = fields(body)
    await writer.audit("exchangeAgreement", row.id, *changed)
    return AgreementOut.model_validate(row, from_attributes=True)


async def nominate(writer: Writer, body: EnrolmentIn) -> EnrolmentOut:
    auth = writer.auth
    agreement = await service.row_of(auth, Agreement, body.agreement_id)
    await service.row_of(auth, Learner, body.learner_id)
    if agreement.status != "active" or agreement.direction not in ("both", body.direction):
        raise conflict()
    if await auth.ctx.db.scalar(
        select(Enrolment.id)
        .where(
            Enrolment.agreement_id == body.agreement_id,
            Enrolment.learner_id == body.learner_id,
            Enrolment.status.not_in(("completed", "withdrawn")),
        )
        .limit(1)
    ):
        raise conflict()
    now = datetime.now(UTC)
    row = Enrolment(
        id=f"exchange-enrolment-{uuid4()}",
        tenant_id=auth.ctx.tenant.tenant_id,
        status="nominated",
        created_at=now,
        updated_at=now,
        **body.model_dump(),
    )
    auth.ctx.db.add(row)
    await writer.audit("exchangeEnrolment", row.id, *(to_camel(name) for name in EnrolmentOut.model_fields))
    return EnrolmentOut.model_validate(row, from_attributes=True)


async def status(writer: Writer, row: Enrolment, body: StatusIn) -> EnrolmentOut:
    transition(
        row.status,
        body.status,
        {
            "nominated": ("accepted", "withdrawn"),
            "accepted": ("in_progress", "withdrawn"),
            "in_progress": ("completed", "withdrawn"),
        },
        unchanged=False,
    )
    row.status = body.status
    row.updated_at = datetime.now(UTC)
    await writer.audit("exchangeEnrolment", row.id, "status", "updatedAt")
    return EnrolmentOut.model_validate(row, from_attributes=True)


async def decide_transfer(writer: Writer, row: Transfer, body: DecideTransfer, cipher: FieldCipher) -> TransferOut:
    if body.mapped_course_id is not None:
        await service.row_of(writer.auth, Subject, body.mapped_course_id)
    row.status = body.decision
    row.granted_credits = None if body.granted_credits is None else Decimal(str(body.granted_credits))
    row.mapped_course_id = body.mapped_course_id
    row.reason = await service.seal(cipher, row.tenant_id, "credit_transfers.reason", body.reason)
    row.decided_by_staff_profile_id = writer.staff_id
    row.decided_at = datetime.now(UTC)
    await writer.audit(
        "creditTransfer",
        row.id,
        "status",
        "grantedCredits",
        "mappedCourseId",
        "reason",
        "decidedByStaffProfileId",
        "decidedAt",
    )
    return await service.transfer_out(row, cipher)


async def decide_checklist(writer: Writer, row: Checklist, body: DecideChecklist, cipher: FieldCipher) -> ChecklistOut:
    row.decision = body.decision
    row.decided_by_staff_profile_id = writer.staff_id
    row.decided_at = datetime.now(UTC)
    await writer.audit("mobilityChecklist", row.id, "decision", "decidedByStaffProfileId", "decidedAt")
    return await service.checklist_out(row, cipher)
