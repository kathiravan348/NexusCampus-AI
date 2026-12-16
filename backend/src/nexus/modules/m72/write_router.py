"""Guard and expose the M72 accreditation writes (NEX-455)."""

import re
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from hashlib import sha256
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BeforeValidator, ConfigDict, Field, ValidationError
from pydantic.alias_generators import to_camel
from sqlalchemy.exc import SQLAlchemyError
from starlette.types import Message

from nexus.core import idempotency
from nexus.core.errors import ApiError
from nexus.core.permissions import guard_of, require
from nexus.core.schemas import Contract
from nexus.modules.m47.service import require_key
from nexus.modules.m72 import service, writes
from nexus.modules.m72.models import AccreditationEvidenceLink, AccreditationSelfStudyReport
from nexus.modules.m72.schemas import AccreditationEvidenceLinkOut, AccreditationSelfStudyReportOut
from nexus.modules.m87.service import JS_WHITESPACE

router = APIRouter(prefix="/api/v1", tags=["m72"])
_HEADER = idempotency.HEADER.lower().encode()
_UUID = re.compile(
    r"(?:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}"
    r"|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)",
    re.IGNORECASE | re.ASCII,
)


def _client_id(value: object) -> UUID:
    if not isinstance(value, str) or not _UUID.fullmatch(value):
        raise ValueError("Expected a UUID")
    return UUID(value)


def _record_id(value: object) -> object:
    if not isinstance(value, str) or not value or len(value.encode("utf-16-le")) > 256 or "\x00" in value:
        raise ValueError("Invalid ID")
    return value


def _trimmed(limit: int) -> Callable[[object], object]:
    # The contract's `z.string().trim().min(1).max(limit)`: JS whitespace, UTF-16 length.
    def check(value: object) -> object:
        if not isinstance(value, str) or "\x00" in value:
            raise ValueError("Invalid text")
        cleaned = value.strip(JS_WHITESPACE)
        if not cleaned or len(cleaned.encode("utf-16-le")) > limit * 2:
            raise ValueError("Invalid text length")
        return cleaned

    return check


type RecordId = Annotated[str, BeforeValidator(_record_id)]


class WriteInput(Contract):
    model_config = ConfigDict(strict=True, populate_by_name=False, hide_input_in_errors=True)


class SourceRefIn(WriteInput):
    entity: Annotated[str, Field(pattern=r"^[a-z][a-z0-9_]{1,40}$")]
    id: RecordId


class EvidenceIn(WriteInput):
    client_id: Annotated[UUID, BeforeValidator(_client_id)]
    institution_id: RecordId
    criterion_id: RecordId
    source_module: Annotated[str, Field(pattern=r"^[MP](0[1-9]|[1-9][0-9])$")]
    source_ref: SourceRefIn
    summary: Annotated[str, BeforeValidator(_trimmed(500))]


class ReviewIn(WriteInput):
    decision: Literal["accepted", "rejected"]


class SectionIn(WriteInput):
    criterion_id: RecordId
    body: Annotated[str, BeforeValidator(_trimmed(20000))]


class SectionReviewIn(WriteInput):
    criterion_id: RecordId


class StatusIn(WriteInput):
    status: Literal["drafting", "in_review", "approved"]


def _parse[Input: WriteInput](schema: type[Input], body: bytes) -> Input:
    try:
        return schema.model_validate_json(body or b"null")
    except ValidationError as exc:
        paths: list[str] = []
        for issue in exc.errors(include_input=False):
            loc = issue["loc"]
            if issue["type"] == "extra_forbidden":
                loc = loc[:-1]
            elif issue["type"] in {"json_invalid", "model_type", "model_attributes_type"}:
                loc = ()
            paths.append(".".join(to_camel(part) if isinstance(part, str) else str(part) for part in loc) or "body")
        raise writes.invalid_field(*dict.fromkeys(paths)) from None


def _guard() -> Callable[..., AsyncIterator[writes.Writer]]:
    guard = require(service.ACCREDITATION_MANAGE, "M72")
    transaction = asynccontextmanager(guard)

    async def writer(request: Request) -> AsyncIterator[writes.Writer]:
        headers = [(name, value) for name, value in request.scope["headers"] if name != _HEADER]
        try:
            async with transaction(Request({**request.scope, "headers": headers}, request.receive)) as auth:
                require_key(request.headers.get(idempotency.HEADER))
                idempotency.check_key(request.headers[idempotency.HEADER].strip())
                yield writes.Writer(auth)
        except SQLAlchemyError:
            # Statement parameters can hold section bodies and summaries.
            raise ApiError(500, "internal", "Could not save the accreditation record.") from None

    writer.__nexus_guard__ = guard_of(guard)  # type: ignore[attr-defined]
    return writer


Manager = Annotated[writes.Writer, Depends(_guard(), scope="function")]


async def _claim(writer: writes.Writer, request: Request) -> None:
    raw_key = request.headers[idempotency.HEADER].strip()
    ctx = writer.auth.ctx
    # Core replay keys are tenant-wide; the mock replays per tenant, viewer, path and key.
    scope = ("M72", ctx.tenant.tenant_id, ctx.user_id, request.url.path, raw_key)
    key = sha256(repr(scope).encode()).hexdigest()
    headers = [(name, value) for name, value in request.scope["headers"] if name != _HEADER]
    headers.append((_HEADER, key.encode()))
    body = await request.body()

    async def receive() -> Message:
        return {"type": "http.request", "body": body}

    scoped = Request({**request.scope, "headers": headers}, receive)
    await idempotency.claim(ctx.db, scoped, ctx.tenant.tenant_id, ctx.user_id, module="M72")


def _link(row: AccreditationEvidenceLink) -> AccreditationEvidenceLinkOut:
    return AccreditationEvidenceLinkOut.model_validate(row, from_attributes=True)


def _report(row: AccreditationSelfStudyReport) -> AccreditationSelfStudyReportOut:
    return AccreditationSelfStudyReportOut.model_validate(row, from_attributes=True)


async def _locked_report(writer: writes.Writer, report_id: str) -> AccreditationSelfStudyReport:
    row = await writer.lock(AccreditationSelfStudyReport, report_id)
    await writes.report_scope(writer, row)
    return row


@router.post("/accreditation-evidence-links", status_code=201, responses={200: {"model": AccreditationEvidenceLinkOut}})
async def link_evidence(writer: Manager, request: Request, response: Response) -> AccreditationEvidenceLinkOut:
    await _claim(writer, request)
    data = _parse(EvidenceIn, await request.body())
    row, created = await writes.link_evidence(writer, data)
    if not created:
        response.status_code = 200
    return _link(row)


@router.post("/accreditation-evidence-links/{link_id}/review")
async def review_evidence(writer: Manager, request: Request, link_id: str) -> AccreditationEvidenceLinkOut:
    row = await writer.lock(AccreditationEvidenceLink, link_id)
    await writes.link_scope(writer, row)
    await _claim(writer, request)
    data = _parse(ReviewIn, await request.body())
    await writes.review_evidence(writer, row, data)
    return _link(row)


@router.post("/accreditation-self-study-reports/{report_id}/sections")
async def save_section(writer: Manager, request: Request, report_id: str) -> AccreditationSelfStudyReportOut:
    row = await _locked_report(writer, report_id)
    await _claim(writer, request)
    data = _parse(SectionIn, await request.body())
    await writes.save_section(writer, row, data)
    return _report(row)


@router.post("/accreditation-self-study-reports/{report_id}/sections/review")
async def review_section(writer: Manager, request: Request, report_id: str) -> AccreditationSelfStudyReportOut:
    row = await _locked_report(writer, report_id)
    await _claim(writer, request)
    data = _parse(SectionReviewIn, await request.body())
    await writes.review_section(writer, row, data)
    return _report(row)


@router.post("/accreditation-self-study-reports/{report_id}/status")
async def set_status(writer: Manager, request: Request, report_id: str) -> AccreditationSelfStudyReportOut:
    row = await _locked_report(writer, report_id)
    await _claim(writer, request)
    data = _parse(StatusIn, await request.body())
    await writes.set_status(writer, row, data)
    return _report(row)
