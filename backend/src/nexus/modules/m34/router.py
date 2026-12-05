"""M34 proctoring endpoints: settings, sessions, flags and recording metadata reads, and the two staff decisions
(shapes, access and errors as `m34.ts`, NEX-285)."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m34 import service
from nexus.modules.m34.schemas import (
    FlagReviewIn,
    IdentityDecisionIn,
    ProctoringFlagOut,
    ProctoringSessionOut,
    ProctoringSettingsOut,
    RecordingSegmentOut,
)
from nexus.modules.m83.keys import cipher_of

router = APIRouter(prefix="/api/v1", tags=["m34 proctoring"])
Manager = Annotated[Authorized, Depends(require(service.MANAGE, "M34"), scope="function")]
# Review routes accept `m34.flag.review` or `m34.proctoring.manage`; the service checks either (`require_review`).
Reviewer = Annotated[Authorized, Depends(require(None, "M34"), scope="function")]
Cipher = Annotated[FieldCipher, Depends(cipher_of)]
Paging = Annotated[PageQuery, Depends(page_query)]


def _body(schema: dict[str, object]) -> dict[str, object]:
    return {"requestBody": {"required": True, "content": {"application/json": {"schema": schema}}}}


@router.get("/online-tests/{test_id}/proctoring")
async def settings(auth: Manager, test_id: str) -> ProctoringSettingsOut:
    return await service.settings(auth, test_id)


@router.get("/proctoring-sessions")
async def sessions(
    auth: Reviewer, page: Paging, test_id: Annotated[str | None, Query(alias="testId")] = None
) -> Page[ProctoringSessionOut]:
    return await service.sessions(auth, page, test_id)


@router.get("/proctoring-sessions/{session_id}/flags")
async def flags(auth: Reviewer, session_id: str, page: Paging, cipher: Cipher) -> Page[ProctoringFlagOut]:
    return await service.flags(auth, session_id, page, cipher)


@router.get("/proctoring-sessions/{session_id}/recordings")
async def recordings(auth: Reviewer, session_id: str, page: Paging) -> Page[RecordingSegmentOut]:
    return await service.recordings(auth, session_id, page)


# Bodies are read after the guard so malformed JSON cannot mask a disabled module or missing permission;
# `Idempotency-Key` is required, claimed by the guard and also stored on the decided row for later replays.
@router.patch("/proctoring-flags/{flag_id}/review", openapi_extra=_body(FlagReviewIn.model_json_schema(by_alias=True)))
async def review_flag(auth: Reviewer, flag_id: str, request: Request, cipher: Cipher) -> ProctoringFlagOut:
    key = request.headers.get("Idempotency-Key")
    return await service.review_flag(auth, flag_id, key, await request.body(), cipher)


@router.patch(
    "/proctoring-sessions/{session_id}/identity",
    openapi_extra=_body(IdentityDecisionIn.model_json_schema(by_alias=True)),
)
async def decide_identity(auth: Manager, session_id: str, request: Request) -> ProctoringSessionOut:
    key = request.headers.get("Idempotency-Key")
    return await service.decide_identity(auth, session_id, key, await request.body())
