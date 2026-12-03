"""M91 endpoints: media items, learner media-consent answers, portfolios, entries and exports, and the guardian's
media-consent answer (shapes, access and errors as `m91.ts`, NEX-289). Metadata only (D105); no route calls a model."""

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query, Request

from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m91 import service
from nexus.modules.m91.schemas import (
    LearnerMediaConsentOut,
    MediaConsentAnswerIn,
    MediaItemOut,
    PortfolioEntryOut,
    PortfolioExportOut,
    PortfolioOut,
)

router = APIRouter(prefix="/api/v1", tags=["m91 media and portfolios"])
Media = Annotated[Authorized, Depends(require(service.MEDIA, "M91"), scope="function")]
# Staff with `m91.media.read` or a guardian with `m91.portfolio.read`: the service decides (`403` otherwise).
Member = Annotated[Authorized, Depends(require(None, "M91"), scope="function")]
Reader = Annotated[Authorized, Depends(require(service.PORTFOLIO, "M91"), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]
LearnerId = Annotated[str | None, Query(alias="learnerId")]
ANSWER_BODY: dict[str, Any] = {
    "requestBody": {
        "required": True,
        "content": {"application/json": {"schema": MediaConsentAnswerIn.model_json_schema(by_alias=True)}},
    }
}


@router.get("/media-items")
async def media_items(auth: Media, page: Paging) -> Page[MediaItemOut]:
    return await service.media_items(auth, page)


@router.get("/learner-media-consents")
async def learner_media_consents(
    auth: Member, page: Paging, learner_id: LearnerId = None
) -> Page[LearnerMediaConsentOut]:
    return await service.learner_media_consents(auth, page, learner_id)


@router.get("/portfolios")
async def portfolios(auth: Reader, page: Paging, learner_id: LearnerId = None) -> Page[PortfolioOut]:
    return await service.portfolios(auth, page, learner_id)


@router.get("/portfolios/{portfolio_id}")
async def portfolio(auth: Reader, portfolio_id: str) -> PortfolioOut:
    return await service.portfolio(auth, portfolio_id)


@router.get("/portfolios/{portfolio_id}/entries")
async def entries(auth: Reader, portfolio_id: str, page: Paging) -> Page[PortfolioEntryOut]:
    return await service.entries(auth, portfolio_id, page)


@router.get("/portfolios/{portfolio_id}/exports")
async def exports(auth: Reader, portfolio_id: str, page: Paging) -> Page[PortfolioExportOut]:
    return await service.exports(auth, portfolio_id, page)


# The body is read after the guard and the learner check, so malformed JSON cannot mask a disabled module, a missing
# permission or a hidden learner; `Idempotency-Key` is required (the guard replays it within 24 h, the row after that).
@router.put("/learners/{learner_id}/media-consent", openapi_extra=ANSWER_BODY)
async def answer_media_consent(auth: Reader, learner_id: str, request: Request) -> LearnerMediaConsentOut:
    key = request.headers.get("Idempotency-Key")
    return await service.answer_media_consent(auth, learner_id, key, await request.body())
