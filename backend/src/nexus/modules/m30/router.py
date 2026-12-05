"""M30 course and discussion endpoints (shapes, visibility and errors as `m30.ts`, NEX-281)."""

from typing import Annotated

from fastapi import APIRouter, Depends, Request

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.idempotency import HEADER
from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m30 import service
from nexus.modules.m30.schemas import (
    CourseItemOut,
    CourseModuleOut,
    CourseProgressOut,
    CourseSpaceOut,
    DiscussionPostIn,
    DiscussionPostOut,
    DiscussionThreadOut,
)
from nexus.modules.m83.keys import cipher_of

router = APIRouter(prefix="/api/v1", tags=["m30 courses"])
Reader = Annotated[Authorized, Depends(require(service.READ, "M30"), scope="function")]
Cipher = Annotated[FieldCipher, Depends(cipher_of)]
Paging = Annotated[PageQuery, Depends(page_query)]
POST_BODY = {
    "requestBody": {
        "required": True,
        "content": {"application/json": {"schema": DiscussionPostIn.model_json_schema()}},
    }
}


@router.get("/course-spaces")
async def spaces(auth: Reader, page: Paging) -> Page[CourseSpaceOut]:
    return await service.spaces(auth, page)


@router.get("/course-spaces/{space_id}")
async def space(auth: Reader, space_id: str) -> CourseSpaceOut:
    return await service.space(auth, space_id)


@router.get("/course-spaces/{space_id}/modules")
async def modules(auth: Reader, space_id: str, page: Paging) -> Page[CourseModuleOut]:
    return await service.modules(auth, space_id, page)


@router.get("/course-spaces/{space_id}/items")
async def items(auth: Reader, space_id: str, page: Paging) -> Page[CourseItemOut]:
    return await service.items(auth, space_id, page)


@router.get("/course-spaces/{space_id}/progress")
async def progress(auth: Reader, space_id: str, page: Paging) -> Page[CourseProgressOut]:
    return await service.progress(auth, space_id, page)


@router.get("/course-spaces/{space_id}/threads")
async def threads(auth: Reader, space_id: str, page: Paging) -> Page[DiscussionThreadOut]:
    return await service.threads(auth, space_id, page)


@router.get("/threads/{thread_id}/posts")
async def posts(auth: Reader, thread_id: str, page: Paging, cipher: Cipher) -> Page[DiscussionPostOut]:
    return await service.posts(auth, thread_id, page, cipher)


# The body is read after the guard so malformed JSON cannot mask a disabled module or missing permission; the guard
# has already checked the `Idempotency-Key` header's length and characters.
@router.post("/threads/{thread_id}/posts", status_code=201, openapi_extra=POST_BODY)
async def create_post(auth: Reader, thread_id: str, request: Request, cipher: Cipher) -> DiscussionPostOut:
    return await service.create_post(auth, thread_id, request.headers.get(HEADER), await request.body(), cipher)
