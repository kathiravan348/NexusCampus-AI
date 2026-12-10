"""M47 recruitment writes (rules and order as `m47-writes.ts` and `m47-staff-writes.ts`, NEX-464).

Order per route: guard (module, permission, replay) → own active staff profile (screening decision) → `404` →
`Idempotency-Key` (`400`) → body (`422`, field paths only) → state (`409`). One audit row per write with field names
only; interview notes are never read into audit, logs or errors (V-7). A screening decision never moves a stage (A-4).
"""

from typing import Annotated, Literal

from pydantic import Field, StringConstraints
from sqlalchemy import select

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.permissions import Authorized
from nexus.core.schemas import Contract
from nexus.modules.m47 import recruitment
from nexus.modules.m47.recruitment_models import Applicant, CvScreeningSuggestion, Interview, JobPost, Offer
from nexus.modules.m47.recruitment_schemas import (
    ApplicantOut,
    CvScreeningSuggestionOut,
    InterviewOut,
    JobPostOut,
    OfferOut,
)
from nexus.modules.m47.service import _audit, _locked, _now, conflict, invalid, own_active_staff, parse, require_key

MANAGE = "m47.recruitment.manage"
DECIDE = "m47.screening.decide"
NEXT_STAGE = {"applied": "screening", "screening": "interview", "interview": "offer", "offer": "hired"}


class StageMoveIn(Contract):
    stage: Literal["applied", "screening", "interview", "offer", "hired", "rejected", "withdrawn"]
    rejection_reason: Literal["not_qualified", "position_filled", "failed_interview", "other"] | None


class ScreeningDecisionIn(Contract):
    decision: Literal["accepted", "overridden"]


class OfferResponseIn(Contract):
    status: Literal["draft", "sent", "accepted", "declined", "withdrawn"]


class InterviewScoreIn(Contract):
    criterion: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
    staff_profile_id: str = Field(min_length=1, max_length=128)
    score: int = Field(ge=1, le=5, strict=True)


class InterviewOutcomeIn(Contract):
    status: Literal["scheduled", "done", "cancelled", "no_show"]
    scores: list[InterviewScoreIn] = Field(max_length=20)
    recommendation: Literal["hire", "hold", "reject"] | None


async def _post(auth: Authorized, post_id: str, key: str | None, want: str, to: str) -> JobPostOut:
    post: JobPost = await _locked(auth, JobPost, post_id)
    require_key(key)
    if post.status != want:
        raise conflict()
    now = _now()
    post.status = to
    if to == "published":
        post.published_at = now
    post.updated_at = now
    await auth.ctx.db.flush()
    await _audit(auth, "published" if to == "published" else "closed", "jobPost", post.id, ["status"])
    return JobPostOut.model_validate(post, from_attributes=True)


async def publish_post(auth: Authorized, post_id: str, key: str | None) -> JobPostOut:
    return await _post(auth, post_id, key, "draft", "published")


async def close_post(auth: Authorized, post_id: str, key: str | None) -> JobPostOut:
    return await _post(auth, post_id, key, "published", "closed")


async def move_stage(auth: Authorized, applicant_id: str, key: str | None, body: bytes) -> ApplicantOut:
    row: Applicant = await _locked(auth, Applicant, applicant_id)
    require_key(key)
    data = parse(StageMoveIn, body)
    paths = [] if data.stage != "applied" else ["stage"]
    if (data.stage == "rejected") != (data.rejection_reason is not None):
        paths.append("rejectionReason")
    if paths:
        raise invalid(*paths)
    expected = NEXT_STAGE.get(row.stage)
    if expected is None or data.stage not in (expected, "rejected", "withdrawn"):
        raise conflict()
    if data.stage == "hired":
        accepted = await auth.ctx.db.scalar(
            select(Offer.id).where(Offer.applicant_id == row.id, Offer.status == "accepted").limit(1)
        )
        if accepted is None:
            raise conflict()
    row.stage = data.stage
    row.rejection_reason = data.rejection_reason
    row.updated_at = _now()
    await auth.ctx.db.flush()
    await _audit(auth, "stageMoved", "applicant", row.id, ["stage", "rejectionReason"])
    return ApplicantOut.model_validate(row, from_attributes=True)


async def decide_screening(
    auth: Authorized, suggestion_id: str, key: str | None, body: bytes
) -> CvScreeningSuggestionOut:
    staff_id = await own_active_staff(auth)
    row: CvScreeningSuggestion = await _locked(auth, CvScreeningSuggestion, suggestion_id)
    require_key(key)
    data = parse(ScreeningDecisionIn, body)
    if row.decision != "pending":
        raise conflict()
    row.decision = data.decision
    row.decided_by_staff_profile_id = staff_id
    row.decided_at = _now()
    await auth.ctx.db.flush()
    await _audit(auth, "decided", "cvScreeningSuggestion", row.id, ["decision"])
    return CvScreeningSuggestionOut.model_validate(row, from_attributes=True)


async def _save_offer(auth: Authorized, offer: Offer, status: str, action: str) -> OfferOut:
    now = _now()
    offer.status = status
    if status == "sent":
        offer.sent_at = now
    if status in ("accepted", "declined"):
        offer.responded_at = now
    offer.updated_at = now
    await auth.ctx.db.flush()
    await _audit(auth, action, "offer", offer.id, ["status"])
    return OfferOut.model_validate(offer, from_attributes=True)


async def send_offer(auth: Authorized, offer_id: str, key: str | None) -> OfferOut:
    offer: Offer = await _locked(auth, Offer, offer_id)
    require_key(key)
    if offer.status != "draft":
        raise conflict()
    return await _save_offer(auth, offer, "sent", "sent")


async def answer_offer(auth: Authorized, offer_id: str, key: str | None, body: bytes) -> OfferOut:
    offer: Offer = await _locked(auth, Offer, offer_id)
    require_key(key)
    data = parse(OfferResponseIn, body)
    if data.status not in ("accepted", "declined"):
        raise invalid("status")
    if offer.status != "sent":
        raise conflict()
    return await _save_offer(auth, offer, data.status, "answered")


async def withdraw_offer(auth: Authorized, offer_id: str, key: str | None) -> OfferOut:
    offer: Offer = await _locked(auth, Offer, offer_id)
    require_key(key)
    if offer.status != "sent":
        raise conflict()
    return await _save_offer(auth, offer, "withdrawn", "withdrawn")


async def record_outcome(
    auth: Authorized, interview_id: str, key: str | None, body: bytes, cipher: FieldCipher
) -> InterviewOut:
    row: Interview = await _locked(auth, Interview, interview_id)
    require_key(key)
    data = parse(InterviewOutcomeIn, body)
    done = data.status == "done"
    pairs = [(s.criterion, s.staff_profile_id) for s in data.scores]
    paths: list[str] = []
    if data.status == "scheduled":
        paths.append("status")
    if (not done and data.scores) or len(set(pairs)) != len(pairs):
        paths.append("scores")
    if done != (data.recommendation is not None):
        paths.append("recommendation")
    if paths:
        raise invalid(*paths)
    if row.status != "scheduled":
        raise conflict()
    if any(s.staff_profile_id not in row.panel_staff_profile_ids for s in data.scores):
        raise invalid("scores")
    row.status = data.status
    row.scores = [score.model_dump(by_alias=True) for score in data.scores]
    row.recommendation = data.recommendation
    row.updated_at = _now()
    await auth.ctx.db.flush()
    await _audit(auth, "outcomeRecorded", "interview", row.id, ["status", "scores", "recommendation"])
    return await recruitment.unseal_interview(row, cipher)
