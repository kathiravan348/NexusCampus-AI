"""M36 endpoints: live sessions, joins, recording metadata and AI summaries, scheduling and summary publishing
(shapes, access and errors as `m36.ts`, NEX-287). No route calls a provider or a model."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m36 import service
from nexus.modules.m36.schemas import LiveJoinOut, LiveRecordingOut, LiveSessionIn, LiveSessionOut, LiveSummaryOut
from nexus.modules.m83.keys import cipher_of

router = APIRouter(prefix="/api/v1", tags=["m36 live classes"])
Reader = Annotated[Authorized, Depends(require(service.READ, "M36"), scope="function")]
Host = Annotated[Authorized, Depends(require(service.HOST, "M36"), scope="function")]
Cipher = Annotated[FieldCipher, Depends(cipher_of)]
Paging = Annotated[PageQuery, Depends(page_query)]


@router.get("/live-sessions")
async def sessions(
    auth: Reader, page: Paging, space_id: Annotated[str | None, Query(alias="courseSpaceId")] = None
) -> Page[LiveSessionOut]:
    return await service.sessions(auth, page, space_id)


@router.get("/live-sessions/{session_id}")
async def session(auth: Reader, session_id: str) -> LiveSessionOut:
    return await service.session(auth, session_id)


@router.get("/live-sessions/{session_id}/joins")
async def joins(auth: Reader, session_id: str, page: Paging) -> Page[LiveJoinOut]:
    return await service.joins(auth, session_id, page)


@router.get("/live-sessions/{session_id}/recordings")
async def recordings(auth: Reader, session_id: str, page: Paging) -> Page[LiveRecordingOut]:
    return await service.recordings(auth, session_id, page)


@router.get("/live-sessions/{session_id}/summary")
async def summary(auth: Reader, session_id: str, cipher: Cipher) -> LiveSummaryOut:
    return await service.summary(auth, session_id, cipher)


# Bodies are read after the guard so malformed JSON cannot mask a disabled module or missing permission;
# `Idempotency-Key` is required, claimed by the guard and also stored on the written row for later replays.
@router.post(
    "/live-sessions",
    status_code=201,
    openapi_extra={
        "requestBody": {
            "required": True,
            "content": {"application/json": {"schema": LiveSessionIn.model_json_schema(by_alias=True)}},
        }
    },
)
async def schedule(auth: Host, request: Request, response: Response) -> LiveSessionOut:
    out, created = await service.schedule(auth, request.headers.get("Idempotency-Key"), await request.body())
    if not created:
        response.status_code = 200
    return out


@router.post("/live-sessions/{session_id}/summary/publish")
async def publish(auth: Host, session_id: str, request: Request, cipher: Cipher) -> LiveSummaryOut:
    key = request.headers.get("Idempotency-Key")
    return await service.publish(auth, session_id, key, await request.body(), cipher)
