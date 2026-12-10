"""M47 recruitment reads (order and errors as `m47.ts`, NEX-440). Interview notes are sealed under the tenant's
`tenant_data` key with the field path as associated data; they are never logged, and an unreadable value (shredded
key) is answered as `null`, never with the stored text."""

from typing import Any

from sqlalchemy import func, select

from nexus.core.fieldcrypto import FieldCipher, FieldUnreadable
from nexus.core.pagination import Page, PageQuery
from nexus.core.permissions import Authorized
from nexus.core.vault import KeyDestroyed, key_name
from nexus.modules.m47.recruitment_models import Applicant, CvScreeningSuggestion, Interview, JobPost, Offer
from nexus.modules.m47.recruitment_schemas import (
    ApplicantOut,
    CvScreeningSuggestionOut,
    InterviewOut,
    JobPostOut,
    OfferOut,
)
from nexus.modules.m47.service import not_found, read_page

READ = "m47.recruitment.read"
NOTES_FIELD = "interviews.notes"


async def seal_notes(cipher: FieldCipher, tenant_id: str, notes: str) -> str:
    return await cipher.encrypt(key_name(tenant_id, "tenant_data"), NOTES_FIELD, notes)


async def _exists(auth: Authorized, model: Any, row_id: str) -> None:
    """`404` unless the row exists for this tenant (RLS limits the lookup)."""
    if await auth.ctx.db.scalar(select(model.id).where(model.id == row_id)) is None:
        raise not_found()


async def job_post(auth: Authorized, post_id: str) -> JobPostOut:
    row = await auth.ctx.db.scalar(select(JobPost).where(JobPost.id == post_id))
    if row is None:
        raise not_found()
    return JobPostOut.model_validate(row, from_attributes=True)


async def applicant(auth: Authorized, applicant_id: str) -> ApplicantOut:
    row = await auth.ctx.db.scalar(select(Applicant).where(Applicant.id == applicant_id))
    if row is None:
        raise not_found()
    return ApplicantOut.model_validate(row, from_attributes=True)


async def applicant_page(auth: Authorized, page: PageQuery, job_post_id: str | None) -> Page[ApplicantOut]:
    statement = select(Applicant).order_by(Applicant.id)
    if job_post_id is not None:
        await _exists(auth, JobPost, job_post_id)
        statement = statement.where(Applicant.job_post_id == job_post_id)
    return await read_page(auth, statement, ApplicantOut, page)


def _for_applicant(model: Any, applicant_id: str | None) -> Any:
    statement = select(model).order_by(model.id)
    return statement if applicant_id is None else statement.where(model.applicant_id == applicant_id)


async def offer_page(auth: Authorized, page: PageQuery, applicant_id: str | None) -> Page[OfferOut]:
    if applicant_id is not None:
        await _exists(auth, Applicant, applicant_id)
    return await read_page(auth, _for_applicant(Offer, applicant_id), OfferOut, page)


async def screening_page(auth: Authorized, page: PageQuery, applicant_id: str | None) -> Page[CvScreeningSuggestionOut]:
    if applicant_id is not None:
        await _exists(auth, Applicant, applicant_id)
    statement = _for_applicant(CvScreeningSuggestion, applicant_id)
    return await read_page(auth, statement, CvScreeningSuggestionOut, page)


async def unseal_interview(row: Interview, cipher: FieldCipher) -> InterviewOut:
    values = {column: getattr(row, column) for column in InterviewOut.model_fields}
    if row.notes is not None:
        try:
            values["notes"] = await cipher.decrypt(key_name(row.tenant_id, "tenant_data"), NOTES_FIELD, row.notes)
        except (FieldUnreadable, KeyDestroyed):
            values["notes"] = None
    return InterviewOut.model_validate(values)


async def interview_page(
    auth: Authorized, page: PageQuery, applicant_id: str | None, cipher: FieldCipher
) -> Page[InterviewOut]:
    if applicant_id is not None:
        await _exists(auth, Applicant, applicant_id)
    statement = _for_applicant(Interview, applicant_id)
    db = auth.ctx.db
    total = (await db.execute(select(func.count()).select_from(statement.order_by(None).subquery()))).scalar_one()
    rows = await db.scalars(statement.limit(page.page_size).offset(page.offset))
    return Page.of([await unseal_interview(row, cipher) for row in rows], total, page)
