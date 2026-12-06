"""M91 metadata and signed file wire shapes. Metadata omits storage keys and signed artifacts."""

import re
from datetime import datetime
from typing import Annotated, Literal, Self

from pydantic import (
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    ValidationError,
    field_validator,
    model_validator,
)
from pydantic.alias_generators import to_camel

from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.schemas import Contract
from nexus.core.storage import FetchLink, UploadLink
from nexus.core.validation import check
from nexus.modules.m91.models import MediaItem

Id = Annotated[str, StringConstraints(min_length=1, max_length=128)]
Tier = Literal["fast", "balanced", "reasoning", "embedding", "multimodal"]
ConsentState = Literal["cleared", "blocked", "pending"]
Visibility = Literal["staff_only", "tagged_families", "class_families"]
MediaKind = Literal["photo", "video", "audio", "document"]
FileName = Annotated[str, StringConstraints(min_length=1, max_length=200)]
ContentType = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
Sha256 = Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{64}$")]
Caption = Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)]
STRICT_IN = ConfigDict(hide_input_in_errors=True, validate_by_alias=True, validate_by_name=False)
MEDIA_TYPES: dict[MediaKind, set[str]] = {
    "photo": {"image/jpeg", "image/png", "image/webp"},
    "video": {"video/mp4", "video/webm"},
    "audio": {"audio/mpeg", "audio/mp4", "audio/webm"},
    "document": {"application/pdf"},
}


def _unique(values: list[str]) -> bool:
    return len(set(values)) == len(values)


def parse_body[In: BaseModel](schema: type[In], body: bytes, message: str) -> In:
    """Validate a body without returning submitted values in validation errors."""
    try:
        return schema.model_validate_json(body or b"null")
    except ValidationError as exc:
        paths: list[str] = []
        for issue in exc.errors(include_input=False):
            loc = issue["loc"]
            if issue["type"] in {"extra_forbidden", "json_invalid", "model_type", "model_attributes_type"} or not loc:
                paths.append("body")
            else:
                paths.append(".".join(to_camel(part) if isinstance(part, str) else str(part) for part in loc))
        details = [ApiErrorDetail(path=path, message=message) for path in paths]
        raise ApiError(422, "invalid_request", "The request is not valid.", details) from None


class AiCaptionOut(Contract):
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]
    tier: Tier


class MediaItemOut(Contract):
    id: Id
    tenant_id: Id
    institution_id: Id
    kind: MediaKind
    file_name: FileName
    content_type: ContentType
    size_bytes: Annotated[int, Field(ge=1, le=2_000_000_000)]
    sha256: Sha256
    captured_at: datetime
    uploaded_by_profile_id: Id
    tagged_learner_ids: Annotated[list[Id], Field(max_length=30)]
    visibility: Visibility
    consent_state: ConsentState
    caption: Caption | None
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


def media_out(item: MediaItem, state: str, *, caption: str | None, ai_caption_text: str | None) -> MediaItemOut:
    ai = None if ai_caption_text is None else {"text": ai_caption_text, "tier": item.ai_caption_tier}
    return MediaItemOut.model_validate(
        {
            "id": item.id,
            "tenantId": item.tenant_id,
            "institutionId": item.institution_id,
            "kind": item.kind,
            "fileName": item.file_name,
            "contentType": item.content_type,
            "sizeBytes": item.size_bytes,
            "sha256": item.sha256,
            "capturedAt": item.captured_at,
            "uploadedByProfileId": item.uploaded_by_profile_id,
            "taggedLearnerIds": item.tagged_learner_ids,
            "visibility": item.visibility if state == "cleared" else "staff_only",
            "consentState": state,
            "caption": caption,
            "aiCaption": ai,
            "outcomeIds": item.outcome_ids,
            "aiSuggestedOutcomeIds": item.ai_suggested_outcome_ids,
            "status": item.status,
            "createdAt": item.created_at,
        }
    )


class MediaUploadIn(Contract):
    model_config = STRICT_IN
    kind: MediaKind
    file_name: FileName
    content_type: ContentType
    size_bytes: Annotated[int, Field(strict=True, ge=1, le=200_000_000)]
    sha256: Sha256
    captured_at: Annotated[AwareDatetime, Field(strict=True)]
    tagged_learner_ids: Annotated[list[Id], Field(max_length=30)]
    visibility: Visibility
    caption: Caption | None
    outcome_ids: Annotated[list[Id], Field(max_length=10)]

    @field_validator("file_name")
    @classmethod
    def _plain_filename(cls, value: str) -> str:
        check(
            value.strip() not in {"", ".", ".."} and not re.search(r"[\x00-\x1f\x7f-\x9f/:\\]", value),
            "invalid file name",
        )
        return value

    @field_validator("tagged_learner_ids", "outcome_ids")
    @classmethod
    def _distinct_ids(cls, value: list[str]) -> list[str]:
        check(_unique(value) and all("\x00" not in item for item in value), "ids must be valid and unique")
        return value

    @field_validator("caption")
    @classmethod
    def _caption_text(cls, value: str | None) -> str | None:
        check(value is None or "\x00" not in value, "invalid caption")
        return value

    @model_validator(mode="after")
    def _rules(self) -> Self:
        check(self.content_type in MEDIA_TYPES[self.kind], "content type is not allowed for this kind")
        check(self.visibility == "staff_only" or bool(self.tagged_learner_ids), "shared media needs tagged learners")
        return self


class UploadFormOut(Contract):
    url: str
    fields: dict[str, str]
    expires_at: datetime


class MediaUploadOut(Contract):
    media_item_id: Id
    upload: UploadFormOut

    @classmethod
    def from_link(cls, item_id: str, link: UploadLink) -> Self:
        upload = UploadFormOut.model_validate(link, from_attributes=True)
        return cls.model_validate({"mediaItemId": item_id, "upload": upload})


class MediaFileOut(Contract):
    url: str
    expires_at: datetime

    @classmethod
    def from_link(cls, link: FetchLink) -> Self:
        return cls.model_validate(link, from_attributes=True)


class LearnerMediaConsentOut(Contract):
    tenant_id: Id
    learner_id: Id
    status: Literal["allowed", "opted_out", "pending"]
    consent_id: Id | None
    updated_at: datetime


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

    @field_validator("outcome_ids")
    @classmethod
    def _outcomes(cls, value: list[str]) -> list[str]:
        check(_unique(value), "ids must be unique")
        return value


class PortfolioExportIn(Contract):
    model_config = STRICT_IN
    format: Literal["pdf", "zip"]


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
