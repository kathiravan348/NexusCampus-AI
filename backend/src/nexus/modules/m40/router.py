"""M40 test prep endpoints."""

from functools import partial
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m40 import service
from nexus.modules.m40.models import Doubt, DoubtAnswer, ParentReport, TestRank, TestSeries, WeakTopicPlan
from nexus.modules.m40.schemas import (
    DoubtAnswerIn,
    DoubtAnswerOut,
    DoubtOut,
    ParentReportOut,
    TestRankOut,
    TestSeriesOut,
    WeakTopicPlanOut,
)
from nexus.modules.m83.keys import cipher_of

router = APIRouter(prefix="/api/v1", tags=["m40 test prep"])
Reader = Annotated[Authorized, Depends(require(service.READ, "M40"), scope="function")]
Cipher = Annotated[FieldCipher, Depends(cipher_of)]
Paging = Annotated[PageQuery, Depends(page_query)]
LearnerId = Annotated[str | None, Query(alias="learnerId")]


@router.get("/test-series")
async def series(auth: Reader, page: Paging) -> Page[TestSeriesOut]:
    return await service.page(auth, page, TestSeries, TestSeriesOut)


@router.get("/test-series/{series_id}/ranks")
async def ranks(auth: Reader, page: Paging, series_id: str) -> Page[TestRankOut]:
    await service.check_parent(auth, TestSeries, series_id)
    return await service.page(auth, page, TestRank, TestRankOut, TestRank.series_id == series_id)


@router.get("/doubts")
async def doubts(auth: Reader, page: Paging, cipher: Cipher, learner_id: LearnerId = None) -> Page[DoubtOut]:
    return await service.learner_page(
        auth, page, Doubt, DoubtOut, Doubt.learner_id, learner_id, view=partial(service.unseal_record, DoubtOut, cipher)
    )


@router.get("/doubts/{doubt_id}/answers")
async def answers(auth: Reader, page: Paging, doubt_id: str, cipher: Cipher) -> Page[DoubtAnswerOut]:
    await service.check_parent(auth, Doubt, doubt_id)
    return await service.page(
        auth,
        page,
        DoubtAnswer,
        DoubtAnswerOut,
        DoubtAnswer.doubt_id == doubt_id,
        view=partial(service.unseal_record, DoubtAnswerOut, cipher),
    )


@router.get("/weak-topic-plans")
async def plans(auth: Reader, page: Paging, learner_id: LearnerId = None) -> Page[WeakTopicPlanOut]:
    return await service.learner_page(auth, page, WeakTopicPlan, WeakTopicPlanOut, WeakTopicPlan.learner_id, learner_id)


@router.get("/parent-reports")
async def reports(auth: Reader, page: Paging, cipher: Cipher, learner_id: LearnerId = None) -> Page[ParentReportOut]:
    return await service.learner_page(
        auth,
        page,
        ParentReport,
        ParentReportOut,
        ParentReport.learner_id,
        learner_id,
        view=partial(service.unseal_record, ParentReportOut, cipher),
    )


@router.post(
    "/doubts/{doubt_id}/answers",
    status_code=201,
    responses={200: {"model": DoubtAnswerOut}},
    openapi_extra={
        "requestBody": {
            "required": True,
            "content": {"application/json": {"schema": DoubtAnswerIn.model_json_schema(by_alias=True)}},
        }
    },
)
async def answer(auth: Reader, doubt_id: str, request: Request, response: Response, cipher: Cipher) -> DoubtAnswerOut:
    w = await service.writer(auth)
    row, created = await service.answer_doubt(
        w, doubt_id, request.headers.get("Idempotency-Key"), await request.body(), cipher
    )
    if not created:
        response.status_code = 200
    return await service.unseal_record(DoubtAnswerOut, cipher, row)


@router.post("/doubts/{doubt_id}/answers/{answer_id}/verify")
async def verify(auth: Reader, doubt_id: str, answer_id: str, request: Request, cipher: Cipher) -> DoubtAnswerOut:
    row = await service.verify_answer(
        await service.writer(auth), doubt_id, answer_id, request.headers.get("Idempotency-Key")
    )
    return await service.unseal_record(DoubtAnswerOut, cipher, row)


@router.post("/doubts/{doubt_id}/close")
async def close(auth: Reader, doubt_id: str, request: Request, cipher: Cipher) -> DoubtOut:
    row = await service.close_doubt(await service.writer(auth), doubt_id, request.headers.get("Idempotency-Key"))
    return await service.unseal_record(DoubtOut, cipher, row)


@router.post("/weak-topic-plans/{plan_id}/share")
async def share(auth: Reader, plan_id: str, request: Request) -> WeakTopicPlanOut:
    row = await service.share_plan(await service.writer(auth), plan_id, request.headers.get("Idempotency-Key"))
    return WeakTopicPlanOut.model_validate(row, from_attributes=True)
