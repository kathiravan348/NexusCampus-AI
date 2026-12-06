"""M91 endpoints for media files, consent answers, portfolios, entries and exports."""

from collections.abc import Callable, Coroutine
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query, Request, Response
from fastapi.routing import APIRoute

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.idempotency import HEADER
from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m83.keys import cipher_of
from nexus.modules.m91 import exports as export_files
from nexus.modules.m91 import files, service
from nexus.modules.m91.schemas import (
    LearnerMediaConsentOut,
    MediaConsentAnswerIn,
    MediaFileOut,
    MediaItemOut,
    MediaUploadIn,
    MediaUploadOut,
    PortfolioEntryOut,
    PortfolioExportIn,
    PortfolioExportOut,
    PortfolioOut,
)

router = APIRouter(prefix="/api/v1", tags=["m91 media and portfolios"])
Media = Annotated[Authorized, Depends(require(service.MEDIA, "M91"), scope="function")]
Manager = Annotated[Authorized, Depends(require(service.MANAGE, "M91"), scope="function")]
# Staff with `m91.media.read` or a guardian with `m91.portfolio.read`: the service decides (`403` otherwise).
Member = Annotated[Authorized, Depends(require(None, "M91"), scope="function")]
Reader = Annotated[Authorized, Depends(require(service.PORTFOLIO, "M91"), scope="function")]
Cipher = Annotated[FieldCipher, Depends(cipher_of)]
Paging = Annotated[PageQuery, Depends(page_query)]
LearnerId = Annotated[str | None, Query(alias="learnerId")]
ANSWER_BODY: dict[str, Any] = {
    "requestBody": {
        "required": True,
        "content": {"application/json": {"schema": MediaConsentAnswerIn.model_json_schema(by_alias=True)}},
    }
}
UPLOAD_BODY: dict[str, Any] = {
    "requestBody": {
        "required": True,
        "content": {"application/json": {"schema": MediaUploadIn.model_json_schema(by_alias=True)}},
    }
}
EXPORT_BODY: dict[str, Any] = {
    "requestBody": {
        "required": True,
        "content": {"application/json": {"schema": PortfolioExportIn.model_json_schema(by_alias=True)}},
    }
}


class _ScopedWrite(APIRoute):
    def get_route_handler(self) -> Callable[[Request], Coroutine[Any, Any, Response]]:
        handler = super().get_route_handler()

        async def scoped(request: Request) -> Response:
            # The shared guard claims a supplied header immediately. File writes first check resource scope,
            # then the handler claims a caller-scoped key where required.
            key = request.headers.get(HEADER)
            headers = [(name, value) for name, value in request.headers.raw if name != HEADER.lower().encode()]
            scope = {**request.scope, "headers": headers, "m91_write_key": key}
            scope["state"] = request.scope.setdefault("state", {})
            return await handler(Request(scope, request.receive))

        return scoped


async def upload_media(auth: Manager, request: Request, cipher: Cipher) -> MediaUploadOut:
    return await files.upload(auth, request, request.scope.get("m91_write_key"), cipher)


async def complete_media(auth: Manager, item_id: str, request: Request, cipher: Cipher) -> MediaItemOut:
    return await files.complete(auth, item_id, request.app.state.settings, cipher)


router.add_api_route(
    "/media-items/uploads",
    upload_media,
    methods=["POST"],
    status_code=201,
    openapi_extra=UPLOAD_BODY,
    route_class_override=_ScopedWrite,
)
router.add_api_route(
    "/media-items/{item_id}/complete", complete_media, methods=["POST"], route_class_override=_ScopedWrite
)


@router.get("/media-items/{item_id}/file")
async def media_file(auth: Member, item_id: str, request: Request) -> MediaFileOut:
    return await files.fetch(auth, item_id, request.app.state.settings)


@router.get("/media-items")
async def media_items(auth: Media, page: Paging, cipher: Cipher) -> Page[MediaItemOut]:
    return await service.media_items(auth, page, cipher)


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
async def entries(auth: Reader, portfolio_id: str, page: Paging, cipher: Cipher) -> Page[PortfolioEntryOut]:
    return await service.entries(auth, portfolio_id, page, cipher)


@router.get("/portfolios/{portfolio_id}/exports")
async def exports(auth: Reader, portfolio_id: str, page: Paging) -> Page[PortfolioExportOut]:
    return await service.exports(auth, portfolio_id, page)


async def create_export(auth: Reader, portfolio_id: str, request: Request, cipher: Cipher) -> PortfolioExportOut:
    return await export_files.create(auth, portfolio_id, request, request.scope.get("m91_write_key"), cipher)


router.add_api_route(
    "/portfolios/{portfolio_id}/exports",
    create_export,
    methods=["POST"],
    status_code=201,
    openapi_extra=EXPORT_BODY,
    route_class_override=_ScopedWrite,
)


@router.get("/portfolio-exports/{export_id}/file")
async def portfolio_export_file(auth: Reader, export_id: str, request: Request) -> MediaFileOut:
    return await export_files.fetch(auth, export_id, request.app.state.settings)


# The body is read after the guard and the learner check, so malformed JSON cannot mask a disabled module, a missing
# permission or a hidden learner; `Idempotency-Key` is required (the guard replays it within 24 h, the row after that).
@router.put("/learners/{learner_id}/media-consent", openapi_extra=ANSWER_BODY)
async def answer_media_consent(auth: Reader, learner_id: str, request: Request) -> LearnerMediaConsentOut:
    key = request.headers.get("Idempotency-Key")
    return await service.answer_media_consent(auth, learner_id, key, await request.body())
