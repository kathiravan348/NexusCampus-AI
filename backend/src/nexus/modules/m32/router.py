"""M32 assignment endpoints (shapes, visibility, checks, replay and errors as `m32.ts`, NEX-283)."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m32 import lists, service
from nexus.modules.m32.schemas import (
    AiMarkingSuggestionOut,
    AssignmentCourseOut,
    AssignmentOut,
    AssignmentSubmissionOut,
    OriginalitySignalOut,
    PeerReviewOut,
    SubmissionFeedbackOut,
    SubmissionIn,
)
from nexus.modules.m56.service import filter_value
from nexus.modules.m83.keys import cipher_of

STATUSES = ("draft", "published", "closed", "archived")
router = APIRouter(prefix="/api/v1", tags=["m32 assignments"])
Reader = Annotated[Authorized, Depends(require(service.READ, "M32"), scope="function")]
StaffReader = Annotated[Authorized, Depends(require(service.READ, "M32", people_only=True), scope="function")]
Cipher = Annotated[FieldCipher, Depends(cipher_of)]
Paging = Annotated[PageQuery, Depends(page_query)]
SUBMISSION_BODY = {
    "requestBody": {
        "required": True,
        "content": {"application/json": {"schema": SubmissionIn.model_json_schema()}},
    }
}


@router.get("/assignments")
async def assignments(
    auth: Reader,
    page: Paging,
    course_space_id: Annotated[str | None, Query(alias="courseSpaceId")] = None,
    status: str | None = None,
    mine: bool = False,
) -> Page[AssignmentOut]:
    return await lists.assignment_page(auth, page, course_space_id, filter_value(status, "status", STATUSES), mine)


@router.get("/assignment-courses")
async def assignment_courses(auth: StaffReader, page: Paging) -> Page[AssignmentCourseOut]:
    return await lists.course_page(auth, page)


@router.get("/assignments/{assignment_id}")
async def assignment(auth: Reader, assignment_id: str) -> AssignmentOut:
    return await service.assignment(auth, assignment_id)


@router.get("/assignments/{assignment_id}/submissions")
async def submissions(
    auth: Reader,
    assignment_id: str,
    page: Paging,
    cipher: Cipher,
    author: Annotated[str | None, Query()] = None,
) -> Page[AssignmentSubmissionOut]:
    return await service.submissions(auth, assignment_id, page, author, cipher)


# The body is read after the guard so malformed JSON cannot mask a disabled module or missing permission;
# `Idempotency-Key` is checked and replayed inside 24 h by the guard (`core/idempotency.py`).
@router.post("/assignments/{assignment_id}/submissions", openapi_extra=SUBMISSION_BODY)
async def save_submission(
    auth: Reader, assignment_id: str, request: Request, cipher: Cipher
) -> AssignmentSubmissionOut:
    return await service.save_submission(auth, assignment_id, await request.body(), cipher)


@router.get("/submissions/{submission_id}/feedback")
async def feedback(auth: Reader, submission_id: str, page: Paging, cipher: Cipher) -> Page[SubmissionFeedbackOut]:
    return await service.feedback(auth, submission_id, page, cipher)


@router.get("/submissions/{submission_id}/peer-reviews")
async def peer_reviews(auth: Reader, submission_id: str, page: Paging, cipher: Cipher) -> Page[PeerReviewOut]:
    return await service.peer_reviews(auth, submission_id, page, cipher)


@router.get("/submissions/{submission_id}/originality")
async def originality(auth: StaffReader, submission_id: str, page: Paging) -> Page[OriginalitySignalOut]:
    return await service.originality(auth, submission_id, page)


@router.get("/submissions/{submission_id}/ai-suggestions")
async def ai_suggestions(auth: StaffReader, submission_id: str, page: Paging) -> Page[AiMarkingSuggestionOut]:
    return await service.ai_suggestions(auth, submission_id, page)
