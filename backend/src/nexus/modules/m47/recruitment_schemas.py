"""M47 recruitment contract models (shapes and names as the frozen `recruitment.ts`, NEX-440)."""

from datetime import date, datetime
from typing import Literal

from nexus.core.schemas import Contract


class JobPostChannelOut(Contract):
    provider_key: str
    external_id: str | None


class JobPostOut(Contract):
    id: str
    tenant_id: str
    position_id: str
    title: str
    description: str
    closes_on: date
    status: Literal["draft", "published", "closed"]
    published_at: datetime | None
    channels: list[JobPostChannelOut]
    ai_drafted: bool
    created_at: datetime
    updated_at: datetime


class ApplicantCvOut(Contract):
    file_name: str
    size_bytes: int
    sha256: str


class ApplicantOut(Contract):
    id: str
    tenant_id: str
    job_post_id: str
    full_name: str
    email: str
    phone: str | None
    source: Literal["direct", "channel", "referral", "import"]
    stage: Literal["applied", "screening", "interview", "offer", "hired", "rejected", "withdrawn"]
    rejection_reason: Literal["not_qualified", "position_filled", "failed_interview", "other"] | None
    cv: ApplicantCvOut | None
    retain_until: date
    created_at: datetime
    updated_at: datetime


class CvScreeningReasonOut(Contract):
    criterion: str
    evidence: str


class CvScreeningSuggestionOut(Contract):
    id: str
    tenant_id: str
    applicant_id: str
    ai_generated: Literal[True]
    match_band: Literal["strong", "partial", "weak"]
    reasons: list[CvScreeningReasonOut]
    bias_check_passed: bool
    created_at: datetime
    decision: Literal["pending", "accepted", "overridden"]
    decided_by_staff_profile_id: str | None
    decided_at: datetime | None


class InterviewScoreOut(Contract):
    criterion: str
    staff_profile_id: str
    score: int


class InterviewOut(Contract):
    id: str
    tenant_id: str
    applicant_id: str
    scheduled_at: datetime
    duration_minutes: int
    mode: Literal["in_person", "video", "phone"]
    panel_staff_profile_ids: list[str]
    status: Literal["scheduled", "done", "cancelled", "no_show"]
    scores: list[InterviewScoreOut]
    recommendation: Literal["hire", "hold", "reject"] | None
    notes: str | None
    created_at: datetime
    updated_at: datetime


class OfferOut(Contract):
    id: str
    tenant_id: str
    applicant_id: str
    position_id: str
    start_date: date
    annual_salary: int
    currency: str
    status: Literal["draft", "sent", "accepted", "declined", "withdrawn"]
    sent_at: datetime | None
    responded_at: datetime | None
    created_at: datetime
    updated_at: datetime
