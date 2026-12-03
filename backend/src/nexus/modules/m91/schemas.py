"""Frozen M91 wire shapes from contracts/src/portfolios.ts (D96, NEX-289). No file URL or storage key in any shape
(D105); `consentState` is worked out on read. Cross-field rules follow the contract's refines; input errors report
paths only."""

from datetime import datetime
from typing import Annotated, Literal, Self

from pydantic import ConfigDict, Field, StringConstraints, model_validator

from nexus.core.schemas import Contract
from nexus.core.validation import check

Id = Annotated[str, StringConstraints(min_length=1, max_length=128)]
Tier = Literal["fast", "balanced", "reasoning", "embedding", "multimodal"]
ConsentState = Literal["cleared", "blocked", "pending"]
Visibility = Literal["staff_only", "tagged_families", "class_families"]
STRICT_IN = ConfigDict(hide_input_in_errors=True, validate_by_alias=True, validate_by_name=False)


def _unique(values: list[str]) -> bool:
    return len(set(values)) == len(values)


class AiCaptionOut(Contract):
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]
    tier: Tier


class MediaItemOut(Contract):
    id: Id
    tenant_id: Id
    institution_id: Id
    kind: Literal["photo", "video", "audio", "document"]
    file_name: Annotated[str, StringConstraints(min_length=1, max_length=200)]
    content_type: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
    size_bytes: Annotated[int, Field(ge=1, le=2_000_000_000)]
    sha256: Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{64}$")]
    captured_at: datetime
    uploaded_by_profile_id: Id
    tagged_learner_ids: Annotated[list[Id], Field(max_length=30)]
    visibility: Visibility
    consent_state: ConsentState
    caption: Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)] | None
    ai_caption: AiCaptionOut | None
    outcome_ids: Annotated[list[Id], Field(max_length=10)]
    ai_suggested_outcome_ids: Annotated[list[Id], Field(max_length=10)]
    status: Literal["active", "archived", "deleted"]
    created_at: datetime

    @model_validator(mode="after")
    def _rules(self) -> Self:
        for ids in (self.tagged_learner_ids, self.outcome_ids, self.ai_suggested_outcome_ids):
            check(_unique(ids), "ids must be unique")
        check(
            self.visibility == "staff_only" or self.consent_state == "cleared",
            "only cleared media is shared beyond staff",
        )
        check(
            self.visibility == "staff_only" or len(self.tagged_learner_ids) > 0,
            "media without tagged learners stays with staff — nobody's consent covers it",
        )
        return self


class LearnerMediaConsentOut(Contract):
    tenant_id: Id
    learner_id: Id
    status: Literal["allowed", "opted_out", "pending"]
    consent_id: Id | None
    updated_at: datetime

    @model_validator(mode="after")
    def _rules(self) -> Self:
        check(
            (self.status != "pending") == (self.consent_id is not None),
            "consentId is set exactly when the guardian has answered",
        )
        return self


class MediaConsentAnswerIn(Contract):
    """`MediaConsentAnswer`: `allowed` or `opted_out` only (`pending` is not an answer)."""

    model_config = STRICT_IN
    status: Literal["allowed", "opted_out"]


class PortfolioOut(Contract):
    id: Id
    tenant_id: Id
    learner_id: Id
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
    visibility: Literal["learner_and_family", "staff_only"]
    status: Literal["open", "archived"]
    created_at: datetime
    updated_at: datetime

    @model_validator(mode="after")
    def _rules(self) -> Self:
        check(self.updated_at >= self.created_at, "updatedAt is before createdAt")
        return self


class PortfolioEntryOut(Contract):
    id: Id
    tenant_id: Id
    portfolio_id: Id
    kind: Literal["media", "observation", "assignment_submission", "credential", "reflection"]
    ref_id: Id | None
    reflection: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=4000)] | None
    outcome_ids: Annotated[list[Id], Field(max_length=10)]
    added_by_profile_id: Id
    added_by_role: Literal["learner", "guardian", "staff"]
    added_at: datetime

    @model_validator(mode="after")
    def _rules(self) -> Self:
        check(_unique(self.outcome_ids), "ids must be unique")
        reflection = self.kind == "reflection"
        check(reflection == (self.ref_id is None), "refId is null exactly for a reflection")
        check(reflection == (self.reflection is not None), "reflection text is set exactly for a reflection")
        return self


class PortfolioExportOut(Contract):
    id: Id
    tenant_id: Id
    portfolio_id: Id
    format: Literal["pdf", "zip"]
    status: Literal["queued", "ready", "failed", "expired"]
    requested_by_profile_id: Id
    requested_at: datetime
    ready_at: datetime | None
    expires_at: datetime | None
    other_learners_excluded: Literal[True]

    @model_validator(mode="after")
    def _rules(self) -> Self:
        produced = self.status in ("ready", "expired")
        check(
            produced == (self.ready_at is not None) and produced == (self.expires_at is not None),
            "readyAt and expiresAt are set exactly when the export was produced",
        )
        check(self.ready_at is None or self.ready_at >= self.requested_at, "readyAt is before requestedAt")
        if self.ready_at is not None and self.expires_at is not None:
            within = self.expires_at > self.ready_at and (self.expires_at - self.ready_at).total_seconds() <= 7 * 86400
            check(within, "an export expires after it is ready and within 7 days")
        return self
