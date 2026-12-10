"""M47 recruitment read endpoints (shapes, order and errors as `m47.ts`, NEX-440)."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import select

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m47 import recruitment, recruitment_writes
from nexus.modules.m47.recruitment_models import JobPost
from nexus.modules.m47.recruitment_schemas import (
    ApplicantOut,
    CvScreeningSuggestionOut,
    InterviewOut,
    JobPostOut,
    OfferOut,
)
from nexus.modules.m47.recruitment_writes import (
    InterviewOutcomeIn,
    OfferResponseIn,
    ScreeningDecisionIn,
    StageMoveIn,
)
from nexus.modules.m47.router import KEY, _body
from nexus.modules.m47.service import read_page
from nexus.modules.m83.keys import cipher_of

router = APIRouter(prefix="/api/v1", tags=["m47 recruitment"])
Reader = Annotated[Authorized, Depends(require(recruitment.READ, "M47"), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]
Cipher = Annotated[FieldCipher, Depends(cipher_of)]
Manager = Annotated[Authorized, Depends(require(recruitment_writes.MANAGE, "M47"), scope="function")]
Decider = Annotated[Authorized, Depends(require(recruitment_writes.DECIDE, "M47"), scope="function")]
ApplicantFilter = Annotated[str | None, Query(alias="applicantId")]


@router.get("/job-posts")
async def job_posts(auth: Reader, page: Paging) -> Page[JobPostOut]:
    return await read_page(auth, select(JobPost).order_by(JobPost.id), JobPostOut, page)


@router.get("/job-posts/{post_id}")
async def job_post(auth: Reader, post_id: str) -> JobPostOut:
    return await recruitment.job_post(auth, post_id)


@router.get("/applicants")
async def applicants(
    auth: Reader, page: Paging, job_post_id: Annotated[str | None, Query(alias="jobPostId")] = None
) -> Page[ApplicantOut]:
    return await recruitment.applicant_page(auth, page, job_post_id)


@router.get("/applicants/{applicant_id}")
async def applicant(auth: Reader, applicant_id: str) -> ApplicantOut:
    return await recruitment.applicant(auth, applicant_id)


@router.get("/interviews")
async def interviews(
    auth: Reader, page: Paging, cipher: Cipher, applicant_id: ApplicantFilter = None
) -> Page[InterviewOut]:
    return await recruitment.interview_page(auth, page, applicant_id, cipher)


@router.get("/offers")
async def offers(auth: Reader, page: Paging, applicant_id: ApplicantFilter = None) -> Page[OfferOut]:
    return await recruitment.offer_page(auth, page, applicant_id)


@router.get("/cv-screening-suggestions")
async def screening(auth: Reader, page: Paging, applicant_id: ApplicantFilter = None) -> Page[CvScreeningSuggestionOut]:
    return await recruitment.screening_page(auth, page, applicant_id)


@router.post("/job-posts/{post_id}/publish")
async def publish_post(auth: Manager, post_id: str, request: Request) -> JobPostOut:
    return await recruitment_writes.publish_post(auth, post_id, request.headers.get(KEY))


@router.post("/job-posts/{post_id}/close")
async def close_post(auth: Manager, post_id: str, request: Request) -> JobPostOut:
    return await recruitment_writes.close_post(auth, post_id, request.headers.get(KEY))


@router.post("/applicants/{applicant_id}/stage", openapi_extra=_body(StageMoveIn))
async def move_stage(auth: Manager, applicant_id: str, request: Request) -> ApplicantOut:
    return await recruitment_writes.move_stage(auth, applicant_id, request.headers.get(KEY), await request.body())


@router.post("/cv-screening-suggestions/{suggestion_id}/decision", openapi_extra=_body(ScreeningDecisionIn))
async def decide_screening(auth: Decider, suggestion_id: str, request: Request) -> CvScreeningSuggestionOut:
    key = request.headers.get(KEY)
    return await recruitment_writes.decide_screening(auth, suggestion_id, key, await request.body())


@router.post("/offers/{offer_id}/send")
async def send_offer(auth: Manager, offer_id: str, request: Request) -> OfferOut:
    return await recruitment_writes.send_offer(auth, offer_id, request.headers.get(KEY))


@router.post("/offers/{offer_id}/response", openapi_extra=_body(OfferResponseIn))
async def answer_offer(auth: Manager, offer_id: str, request: Request) -> OfferOut:
    return await recruitment_writes.answer_offer(auth, offer_id, request.headers.get(KEY), await request.body())


@router.post("/offers/{offer_id}/withdraw")
async def withdraw_offer(auth: Manager, offer_id: str, request: Request) -> OfferOut:
    return await recruitment_writes.withdraw_offer(auth, offer_id, request.headers.get(KEY))


@router.post("/interviews/{interview_id}/outcome", openapi_extra=_body(InterviewOutcomeIn))
async def record_outcome(auth: Manager, interview_id: str, request: Request, cipher: Cipher) -> InterviewOut:
    key = request.headers.get(KEY)
    return await recruitment_writes.record_outcome(auth, interview_id, key, await request.body(), cipher)
