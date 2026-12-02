"""M33 question bank and online test endpoints (shapes, visibility and masking as `m33.ts`, NEX-284)."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query

from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m33 import service
from nexus.modules.m33.schemas import (
    ItemStatisticOut,
    OnlineTestOut,
    QuestionBankOut,
    QuestionItemOut,
    TestAttemptOut,
    TestResponseOut,
)

router = APIRouter(prefix="/api/v1", tags=["m33 online tests"])
Reader = Annotated[Authorized, Depends(require(service.READ, "M33"), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]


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
