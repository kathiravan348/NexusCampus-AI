"""M31 content studio endpoints (shapes, visibility, checks and errors as `m31.ts`, NEX-282)."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from functools import wraps
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Header, Query, Request
from fastapi.responses import JSONResponse

from nexus.core.idempotency import HEADER
from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m31 import files, service
from nexus.modules.m31.files import ContentAssetFileOut, ContentAssetUploadOut
from nexus.modules.m31.schemas import (
    ContentAssetOut,
    ContentAssetUploadIn,
    ContentAttemptOut,
    ContentItemOut,
    ContentLessonInput,
    EmptyActionInput,
)

router = APIRouter(prefix="/api/v1", tags=["m31 content"])
Reader = Annotated[Authorized, Depends(require(service.READ, "M31"), scope="function")]
Manager = Annotated[Authorized, Depends(require(service.MANAGE, "M31"), scope="function")]
Publisher = Annotated[Authorized, Depends(require(service.PUBLISH, "M31"), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]

_asset_guard = require(service.MANAGE, "M31")
_asset_context = asynccontextmanager(_asset_guard)


@wraps(_asset_guard)
async def _authorize_asset_write(request: Request) -> AsyncIterator[Authorized]:
    # Uploads claim a caller-scoped key once authorized. Completion is idempotent by asset state.
    name = HEADER.lower().encode()
    headers = [(header, value) for header, value in request.headers.raw if header.lower() != name]
    request.scope.setdefault("state", {})
    guard_request = Request({**request.scope, "headers": headers}, request.receive)
    async with _asset_context(guard_request) as auth:
        yield auth


FileManager = Annotated[Authorized, Depends(_authorize_asset_write, scope="function")]


def _body(schema: Any) -> dict[str, Any]:
    return {"requestBody": {"required": True, "content": {"application/json": {"schema": schema.model_json_schema()}}}}


@router.get("/content-items")
async def content_items(auth: Reader, page: Paging) -> Page[ContentItemOut]:
    return await service.items(auth, page)


@router.get("/content-items/{item_id}")
async def content_item(auth: Reader, item_id: str) -> ContentItemOut:
    return await service.item(auth, item_id)


@router.get("/content-assets")
async def content_assets(auth: Reader, page: Paging) -> Page[ContentAssetOut]:
    return await service.assets(auth, page)


@router.post("/content-assets/uploads", status_code=201, openapi_extra=_body(ContentAssetUploadIn))
async def upload_asset(
    auth: FileManager, request: Request, key: Annotated[str | None, Header(alias=HEADER)] = None
) -> ContentAssetUploadOut:
    return await files.upload(auth, request, key)


@router.post("/content-assets/{asset_id}/complete")
async def complete_asset(auth: FileManager, asset_id: str, request: Request) -> ContentAssetOut:
    return await files.complete(auth, asset_id, request.app.state.settings)


@router.get("/content-assets/{asset_id}/file")
async def asset_file(auth: Reader, asset_id: str, request: Request) -> ContentAssetFileOut:
    return await files.fetch(auth, asset_id, request.app.state.settings)


@router.get("/content-attempts")
async def content_attempts(
    auth: Reader, page: Paging, content_item_id: Annotated[str | None, Query(alias="contentItemId")] = None
) -> Page[ContentAttemptOut]:
    return await service.attempts(auth, page, content_item_id)


# Bodies are read after the guard so malformed JSON cannot mask a disabled module or missing permission.
@router.post("/content-items", status_code=201, openapi_extra=_body(ContentLessonInput))
async def create_lesson(auth: Manager, request: Request) -> ContentItemOut:
    return await service.create_lesson(auth, await request.body())


@router.put("/content-items/{item_id}", openapi_extra=_body(ContentLessonInput))
async def update_lesson(auth: Manager, item_id: str, request: Request) -> ContentItemOut:
    return await service.update_lesson(auth, item_id, await request.body())


@router.post("/content-items/{item_id}/accessibility-check", openapi_extra=_body(EmptyActionInput))
async def accessibility_check(auth: Manager, item_id: str, request: Request) -> ContentItemOut:
    return await service.check_accessibility(auth, item_id, await request.body())


@router.post("/content-items/{item_id}/publish", response_model=ContentItemOut, openapi_extra=_body(EmptyActionInput))
async def publish_item(auth: Publisher, item_id: str, request: Request) -> ContentItemOut | JSONResponse:
    return await service.publish_item(auth, item_id, await request.body(), request)
