"""Frozen M31 wire shapes from contracts/src/content.ts (D96) and input parsing."""

import json
import re
import unicodedata
from collections.abc import Mapping
from datetime import datetime
from typing import Annotated, Any, Literal

from pydantic import AnyUrl, Field, StringConstraints, TypeAdapter, ValidationError, ValidationInfo, field_validator
from pydantic.alias_generators import to_camel

from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.hashchain import format_instant
from nexus.core.schemas import Contract
from nexus.core.validation import check, is_locale

Id = Annotated[str, StringConstraints(min_length=1, max_length=128)]
Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
AssetKind = Literal["image", "video", "audio", "document", "package", "captions"]
FileName = Annotated[str, StringConstraints(min_length=1, max_length=200)]
Sha256 = Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{64}$")]
ContentKind = Literal["lesson", "video", "audio", "document", "scorm12", "scorm2004", "xapi", "cmi5"]
ContentStatus = Literal["draft", "in_review", "published", "archived"]
AttemptStatus = Literal["incomplete", "completed", "passed", "failed"]
IssueCode = Literal["missing_alt_text", "missing_captions", "low_contrast", "heading_order", "missing_transcript"]
IssueSeverity = Literal["error", "warning"]
UuidText = Annotated[
    str,
    StringConstraints(pattern=r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"),
]

_URL = TypeAdapter(AnyUrl)
_BLOCK_TAGS = frozenset({"text", "image", "video", "question", "embed"})
_FENCE = re.compile(r"^\s*(?:```|~~~)")
_HEADING = re.compile(r"^\s*(#{1,6})(?:\s|$)")
_ASSET_CONTENT_TYPES = {
    "image": {"image/jpeg", "image/png", "image/webp", "image/svg+xml"},
    "video": {"video/mp4", "video/webm"},
    "audio": {"audio/mpeg", "audio/mp4", "audio/webm"},
    "document": {"application/pdf"},
    "package": {"application/zip"},
    "captions": {"text/vtt"},
}


def _unique_ids(values: list[str], limit: int) -> list[str]:
    if len(values) > limit or len(set(values)) != len(values):
        raise ValueError("ids must be unique")
    return values


def _https_url(value: str) -> str:
    if not value or any(ch.isspace() or ord(ch) < 32 for ch in value):
        raise ValueError("must be an https URL")
    parsed = _URL.validate_python(value)
    if parsed.scheme != "https" or not parsed.host:
        raise ValueError("must be an https URL")
    return value


class Record(Contract):
    id: Id
    tenant_id: Id


class ContentAssetOut(Record):
    kind: AssetKind
    file_name: FileName
    content_type: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
    size_bytes: Annotated[int, Field(ge=1, le=2_000_000_000)]
    sha256: Sha256
    created_at: datetime


class ContentAssetUploadIn(Contract):
    kind: AssetKind
    file_name: FileName
    content_type: Annotated[str, StringConstraints(min_length=1, max_length=100)]
    size_bytes: Annotated[int, Field(strict=True, ge=1, le=2_000_000_000)]
    sha256: Sha256

    @field_validator("file_name")
    @classmethod
    def _file_name(cls, value: str) -> str:
        plain = value.strip(" ")
        if plain in ("", ".", "..") or any(ch in "/:\\" or unicodedata.category(ch) in ("Cc", "Cs") for ch in value):
            raise ValueError("Must be a plain file name")
        return value

    @field_validator("content_type")
    @classmethod
    def _content_type(cls, value: str, info: ValidationInfo) -> str:
        if (kind := info.data.get("kind")) is not None and value not in _ASSET_CONTENT_TYPES[kind]:
            raise ValueError("Content type does not match asset kind")
        return value


class TextBlock(Contract):
    type: Literal["text"]
    markdown: Annotated[str, StringConstraints(min_length=1, max_length=20000)]


class ImageBlockIn(Contract):
    type: Literal["image"]
    asset_id: Id
    alt_text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]


class ImageBlockOut(Contract):
    type: Literal["image"]
    asset_id: Id
    alt_text: Annotated[str, StringConstraints(max_length=500)]


class VideoBlock(Contract):
    type: Literal["video"]
    asset_id: Id
    caption_asset_ids: list[Id]

    @field_validator("caption_asset_ids")
    @classmethod
    def _captions(cls, value: list[str]) -> list[str]:
        return _unique_ids(value, 10)


class QuestionBlock(Contract):
    type: Literal["question"]
    question_id: Id


class EmbedBlock(Contract):
    type: Literal["embed"]
    url: str

    @field_validator("url")
    @classmethod
    def _url(cls, value: str) -> str:
        return _https_url(value)


ContentBlockIn = Annotated[
    TextBlock | ImageBlockIn | VideoBlock | QuestionBlock | EmbedBlock, Field(discriminator="type")
]
ContentBlockOut = Annotated[
    TextBlock | ImageBlockOut | VideoBlock | QuestionBlock | EmbedBlock, Field(discriminator="type")
]


class AccessibilityIssueOut(Contract):
    code: IssueCode
    block_index: Annotated[int, Field(ge=0)] | None
    severity: IssueSeverity


class AccessibilityCheckOut(Contract):
    checked_at: datetime
    issues: Annotated[list[AccessibilityIssueOut], Field(max_length=200)]


class ContentPackageOut(Contract):
    asset_id: Id
    launch_path: Annotated[str, StringConstraints(min_length=1, max_length=500)]
    manifest_identifier: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]


class ContentLessonInput(Contract):
    title: Title
    language: str
    outcome_ids: list[Id]
    blocks: Annotated[list[ContentBlockIn], Field(min_length=1, max_length=200)]

    @field_validator("language")
    @classmethod
    def _locale(cls, value: str) -> str:
        check(is_locale(value), "Must be a canonical BCP 47 locale, e.g. en-IN")
        return value

    @field_validator("outcome_ids")
    @classmethod
    def _outcomes(cls, value: list[str]) -> list[str]:
        return _unique_ids(value, 20)


class EmptyActionInput(Contract):
    pass


class ContentItemOut(Record):
    institution_id: Id
    kind: ContentKind
    title: Title
    language: str
    outcome_ids: list[Id]
    status: ContentStatus
    version: Annotated[int, Field(ge=1)]
    blocks: list[ContentBlockOut] | None
    asset_id: Id | None
    text_track_asset_ids: list[Id]
    package: ContentPackageOut | None
    duration_seconds: Annotated[int, Field(ge=0)] | None
    ai_assisted: bool
    accessibility: AccessibilityCheckOut | None
    created_by_profile_id: Id
    created_at: datetime
    updated_at: datetime


class ContentAttemptOut(Record):
    content_item_id: Id
    learner_id: Id
    registration: UuidText
    status: AttemptStatus
    score_bps: Annotated[int, Field(ge=0, le=10000)] | None
    time_spent_seconds: Annotated[int, Field(ge=0)]
    started_at: datetime
    finished_at: datetime | None


def parse_json(body: bytes) -> Any:
    try:
        return json.loads(body.decode("utf-8").strip() or "{}")
    except (UnicodeDecodeError, json.JSONDecodeError):
        raise ApiError(400, "invalid_request", "The request is not valid.") from None


def invalid_fields(paths: list[str]) -> ApiError:
    details = [ApiErrorDetail(path=path, message="Invalid field") for path in paths]
    return ApiError(422, "invalid_request", "The request is not valid.", details)


def _issue_path(issue: Mapping[str, Any]) -> str:
    raw = list(issue["loc"])
    if issue["type"] == "extra_forbidden" and raw:
        raw = raw[:-1]
    parts: list[str] = []
    for idx, seg in enumerate(raw):
        if idx >= 2 and raw[idx - 2] == "blocks" and isinstance(raw[idx - 1], int) and seg in _BLOCK_TAGS:
            continue
        parts.append(str(seg) if isinstance(seg, int) else to_camel(str(seg)))
    return ".".join(parts) or "body"


def parse_lesson(raw: Any) -> ContentLessonInput:
    try:
        return ContentLessonInput.model_validate(raw)
    except ValidationError as exc:
        raise invalid_fields([_issue_path(issue) for issue in exc.errors(include_input=False)]) from None


def parse_asset_upload(body: bytes) -> ContentAssetUploadIn:
    try:
        return ContentAssetUploadIn.model_validate_json(body)
    except ValidationError as exc:
        raise invalid_fields([_issue_path(issue) for issue in exc.errors(include_input=False)]) from None


def require_empty_body(body: bytes) -> None:
    try:
        EmptyActionInput.model_validate(parse_json(body))
    except ValidationError:
        raise ApiError(400, "invalid_request", "The request is not valid.") from None


def _check_markdown_headings(markdown: str, previous_level: int | None) -> tuple[bool, int | None]:
    last_level, skipped, in_fence = previous_level, False, False
    for line in re.split(r"\r?\n", markdown):
        if _FENCE.match(line):
            in_fence = not in_fence
            continue
        if in_fence or not (match := _HEADING.match(line)):
            continue
        level = len(match.group(1))
        if level > (1 if last_level is None else last_level) + 1:
            skipped = True
        last_level = level
    return skipped, last_level


def compute_accessibility(
    kind: str, text_track_asset_ids: list[str], blocks: list[dict[str, Any]] | None, checked_at: datetime
) -> dict[str, Any]:
    issues: list[dict[str, Any]] = []
    if kind == "video" and not text_track_asset_ids:
        issues.append({"code": "missing_captions", "blockIndex": None, "severity": "error"})
    if kind == "audio" and not text_track_asset_ids:
        issues.append({"code": "missing_transcript", "blockIndex": None, "severity": "error"})
    if blocks is not None:
        last_heading: int | None = None
        for index, block in enumerate(blocks):
            btype = block.get("type")
            if btype == "video" and not (block.get("captionAssetIds") or ()):
                issues.append({"code": "missing_captions", "blockIndex": index, "severity": "error"})
            elif btype == "image" and not str(block.get("altText") or "").strip():
                issues.append({"code": "missing_alt_text", "blockIndex": index, "severity": "error"})
            elif btype == "text":
                skipped, last_heading = _check_markdown_headings(str(block.get("markdown") or ""), last_heading)
                if skipped:
                    issues.append({"code": "heading_order", "blockIndex": index, "severity": "warning"})
    return {"checkedAt": format_instant(checked_at), "issues": issues}
