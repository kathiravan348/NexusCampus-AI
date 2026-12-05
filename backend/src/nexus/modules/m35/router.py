"""M35 endpoints: mastery, learning paths, tutor settings (read and save) and tutor transcripts (shapes, access and
errors as `m35.ts`, NEX-286). No route here calls a model."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m35 import service
from nexus.modules.m35.schemas import (
    LearningPathOut,
    MasteryRecordOut,
    TutorMessageOut,
    TutorSessionOut,
    TutorSettingsIn,
    TutorSettingsOut,
)
from nexus.modules.m83.keys import cipher_of

router = APIRouter(prefix="/api/v1", tags=["m35 tutor"])
Mastery = Annotated[Authorized, Depends(require(service.MASTERY, "M35"), scope="function")]
Manager = Annotated[Authorized, Depends(require(service.MANAGE, "M35"), scope="function")]
Transcripts = Annotated[Authorized, Depends(require(service.TRANSCRIPT, "M35"), scope="function")]
Cipher = Annotated[FieldCipher, Depends(cipher_of)]
Paging = Annotated[PageQuery, Depends(page_query)]
LearnerId = Annotated[str | None, Query(alias="learnerId")]
SpaceId = Annotated[str | None, Query(alias="courseSpaceId")]


@router.get("/mastery")
async def mastery(
    auth: Mastery, page: Paging, learner_id: LearnerId = None, space_id: SpaceId = None
) -> Page[MasteryRecordOut]:
    return await service.mastery(auth, page, learner_id, space_id)


@router.get("/learning-paths")
async def learning_paths(auth: Mastery, page: Paging, learner_id: LearnerId = None) -> Page[LearningPathOut]:
    return await service.learning_paths(auth, page, learner_id)


@router.get("/course-spaces/{space_id}/tutor")
async def tutor_settings(auth: Manager, space_id: str) -> TutorSettingsOut:
    return await service.settings(auth, space_id)


# The body is read after the guard so malformed JSON cannot mask a disabled module or missing permission;
# `Idempotency-Key` is required, claimed by the guard and also stored on the saved row for later replays.
@router.put(
    "/course-spaces/{space_id}/tutor",
    openapi_extra={
        "requestBody": {
            "required": True,
            "content": {"application/json": {"schema": TutorSettingsIn.model_json_schema(by_alias=True)}},
        }
    },
)
async def save_tutor_settings(auth: Manager, space_id: str, request: Request) -> TutorSettingsOut:
    key = request.headers.get("Idempotency-Key")
    return await service.save_settings(auth, space_id, key, await request.body())


@router.get("/tutor-sessions")
async def tutor_sessions(auth: Transcripts, page: Paging, space_id: SpaceId = None) -> Page[TutorSessionOut]:
    return await service.sessions(auth, page, space_id)


@router.get("/tutor-sessions/{session_id}/messages")
async def tutor_messages(auth: Transcripts, session_id: str, page: Paging, cipher: Cipher) -> Page[TutorMessageOut]:
    return await service.messages(auth, session_id, page, cipher)
