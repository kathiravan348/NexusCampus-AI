"""Staff-owned appraisal review transitions and human decisions on AI suggestions."""

from typing import Annotated, Literal

from pydantic import BeforeValidator, Field, StringConstraints

from nexus.core.fieldcrypto import FieldCipher
from nexus.modules.m47.service import conflict, forbidden, not_found
from nexus.modules.m50 import service
from nexus.modules.m50.models import AppraisalAiSuggestion, AppraisalCycle, AppraisalReview
from nexus.modules.m50.schemas import AppraisalAiSuggestionOut, AppraisalReviewOut
from nexus.modules.m50.writes import WriteInput, Writer, audit, numeric_integer, owns_employment, parse, seal, timestamp


class SelfReviewIn(WriteInput):
    comments: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=4000)]


class ManagerReviewIn(SelfReviewIn):
    overall_rating: Annotated[int, Field(ge=1, le=5, strict=False), BeforeValidator(numeric_integer)]


class DecisionIn(WriteInput):
    decision: Literal["accepted", "rejected"]


async def _review(writer: Writer, review_id: str) -> AppraisalReview:
    row = await writer.auth.ctx.db.get(AppraisalReview, review_id, with_for_update=not writer.replay)
    if row is None:
        raise not_found()
    return row


async def _own_review(writer: Writer, review_id: str) -> AppraisalReview:
    row = await _review(writer, review_id)
    if not await owns_employment(writer, row.staff_employment_id):
        raise forbidden() if writer.manager else not_found()
    return row


async def self_review(writer: Writer, review_id: str, body: bytes, cipher: FieldCipher) -> AppraisalReviewOut:
    row = await _own_review(writer, review_id)
    if not writer.replay:
        cycle = await writer.auth.ctx.db.get(AppraisalCycle, row.appraisal_cycle_id)
        if cycle is None:
            raise not_found()
        if cycle.status != "open" or row.status not in ("not_started", "self_review"):
            raise conflict()
        data = parse(SelfReviewIn, body)
        row.self_comments = await seal(writer, cipher, "appraisal_reviews.self_comments", data.comments)
        row.status = "manager_review"
        row.updated_at = timestamp(row.updated_at)
        await audit(writer, "appraisalReview", "selfReviewed", row.id, "selfComments", "status", "updatedAt")
    return await service.review_out(row, cipher)


async def manager_review(writer: Writer, review_id: str, body: bytes, cipher: FieldCipher) -> AppraisalReviewOut:
    row = await _review(writer, review_id)
    if not writer.manager and not await owns_employment(writer, row.staff_employment_id):
        raise not_found()
    if not writer.manager or row.reviewer_staff_profile_id != writer.staff_id:
        raise forbidden()
    if not writer.replay:
        if row.status != "manager_review":
            raise conflict()
        data = parse(ManagerReviewIn, body)
        row.manager_comments = await seal(writer, cipher, "appraisal_reviews.manager_comments", data.comments)
        row.overall_rating = data.overall_rating
        row.status = "completed"
        row.updated_at = row.completed_at = timestamp(row.updated_at)
        await audit(
            writer,
            "appraisalReview",
            "managerReviewed",
            row.id,
            "managerComments",
            "overallRating",
            "status",
            "completedAt",
            "updatedAt",
        )
    return await service.review_out(row, cipher)


async def sign_off(writer: Writer, review_id: str, cipher: FieldCipher) -> AppraisalReviewOut:
    row = await _own_review(writer, review_id)
    if not writer.replay:
        if row.status != "completed":
            raise conflict()
        row.status = "signed_off"
        row.updated_at = row.signed_off_at = timestamp(row.updated_at, row.completed_at)
        await audit(writer, "appraisalReview", "signedOff", row.id, "status", "signedOffAt", "updatedAt")
    return await service.review_out(row, cipher)


async def decide_suggestion(
    writer: Writer, suggestion_id: str, body: bytes, cipher: FieldCipher
) -> AppraisalAiSuggestionOut:
    if not writer.manager:
        raise not_found()
    row = await writer.auth.ctx.db.get(AppraisalAiSuggestion, suggestion_id, with_for_update=not writer.replay)
    if row is None:
        raise not_found()
    if not writer.replay:
        if row.decision != "pending":
            raise conflict()
        row.decision = parse(DecisionIn, body).decision
        row.decided_by_staff_profile_id = writer.staff_id
        row.updated_at = row.decided_at = timestamp(row.updated_at, row.created_at)
        await audit(
            writer,
            "appraisalAiSuggestion",
            "decided",
            row.id,
            "decision",
            "decidedByStaffProfileId",
            "decidedAt",
        )
    return await service.suggestion_out(row, cipher)
