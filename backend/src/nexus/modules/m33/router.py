"""M33 question bank and online test endpoints (shapes, visibility and masking as `m33.ts`, NEX-284) and learner
attempt writes (`m33-attempts.ts`, NEX-303)."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response

from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m33 import attempts as learner
from nexus.modules.m33 import service
from nexus.modules.m33.schemas import (
    AttemptDeliveryOut,
    ItemStatisticOut,
    OnlineTestOut,
    QuestionBankOut,
    QuestionItemOut,
    StartAttemptIn,
    TestAnswerIn,
    TestAttemptOut,
    TestResponseOut,
)

router = APIRouter(prefix="/api/v1", tags=["m33 online tests"])
Reader = Annotated[Authorized, Depends(require(service.READ, "M33"), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]


def _body(schema: dict[str, object], required: bool = True) -> dict[str, object]:
    return {"requestBody": {"required": required, "content": {"application/json": {"schema": schema}}}}


EMPTY = {"type": "object", "additionalProperties": False}


@router.get("/question-banks")
async def question_banks(auth: Reader, page: Paging) -> Page[QuestionBankOut]:
    return await service.question_banks(auth, page)


@router.get("/question-items")
async def question_items(
    auth: Reader, page: Paging, bank_id: Annotated[str | None, Query(alias="bankId")] = None
) -> Page[QuestionItemOut]:
    return await service.question_items(auth, page, bank_id)


@router.get("/online-tests")
async def online_tests(
    auth: Reader, page: Paging, course_space_id: Annotated[str | None, Query(alias="courseSpaceId")] = None
) -> Page[OnlineTestOut]:
    return await service.online_tests(auth, page, course_space_id)


@router.get("/online-tests/{test_id}")
async def online_test(auth: Reader, test_id: str) -> OnlineTestOut:
    return await service.online_test(auth, test_id)


@router.get("/online-tests/{test_id}/attempts")
async def attempts(auth: Reader, test_id: str, page: Paging) -> Page[TestAttemptOut]:
    return await service.attempts(auth, test_id, page)


@router.get("/attempts/{attempt_id}/responses")
async def responses(auth: Reader, attempt_id: str, page: Paging) -> Page[TestResponseOut]:
    return await service.responses(auth, attempt_id, page)


@router.get("/online-tests/{test_id}/item-statistics")
async def item_statistics(auth: Reader, test_id: str, page: Paging) -> Page[ItemStatisticOut]:
    return await service.item_statistics(auth, test_id, page)


# Bodies are read after the guard so malformed JSON cannot mask a disabled module or missing permission;
# `Idempotency-Key` is checked and replayed inside 24 h by the guard (`core/idempotency.py`).
@router.post(
    "/online-tests/{test_id}/attempts",
    status_code=201,
    openapi_extra=_body(StartAttemptIn.model_json_schema(by_alias=True)),
)
async def start_attempt(auth: Reader, test_id: str, request: Request, response: Response) -> AttemptDeliveryOut:
    status, out = await learner.start_attempt(auth, test_id, await request.body())
    response.status_code = status
    return out


@router.get("/attempts/{attempt_id}/delivery")
async def attempt_delivery(auth: Reader, attempt_id: str) -> AttemptDeliveryOut:
    return await learner.delivery(auth, attempt_id)


@router.put(
    "/attempts/{attempt_id}/responses/{item_id}", openapi_extra=_body(TestAnswerIn.model_json_schema(by_alias=True))
)
async def save_answer(auth: Reader, attempt_id: str, item_id: str, request: Request) -> TestResponseOut:
    key = request.headers.get("Idempotency-Key")
    return await learner.save_answer(auth, attempt_id, item_id, await request.body(), key)


@router.post("/attempts/{attempt_id}/submit", openapi_extra=_body(EMPTY, required=False))
async def submit_attempt(auth: Reader, attempt_id: str, request: Request) -> TestAttemptOut:
    return await learner.submit_attempt(auth, attempt_id, await request.body())
