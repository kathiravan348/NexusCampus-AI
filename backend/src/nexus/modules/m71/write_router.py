"""Guard and expose the M71 research writes (NEX-489)."""

import re
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from datetime import date
from hashlib import sha256
from typing import Annotated, Literal, Self
from uuid import UUID

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BeforeValidator, ConfigDict, Field, ValidationError, field_validator, model_validator
from pydantic.alias_generators import to_camel
from sqlalchemy.exc import SQLAlchemyError
from starlette.types import Message

from nexus.core import idempotency
from nexus.core.errors import ApiError
from nexus.core.permissions import guard_of, require
from nexus.core.schemas import Contract
from nexus.core.validation import is_currency
from nexus.modules.m47.service import own_active_staff, require_key
from nexus.modules.m71 import service, writes
from nexus.modules.m71.models import ResearchEthicsApproval, ResearchGrant, ResearchProject
from nexus.modules.m71.schemas import ResearchEthicsApprovalOut, ResearchGrantOut, ResearchProjectOut
from nexus.modules.m87.service import JS_WHITESPACE

router = APIRouter(prefix="/api/v1", tags=["m71"])
_HEADER = idempotency.HEADER.lower().encode()
_MAX_SAFE = 2**53 - 1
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


def _iso_date(value: object) -> date | None:
    if value is None:
        return None
    if not isinstance(value, str) or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
        raise ValueError("Expected a calendar date")
    return date.fromisoformat(value)


def _json_int(value: object) -> object:
    return int(value) if isinstance(value, float) and value.is_integer() else value


def _trimmed(limit: int) -> Callable[[object], object]:
    # The contract's `z.string().trim().min(1).max(limit)`: JS whitespace, UTF-16 length.
    def check(value: object) -> object:
        if value is None:
            return None
        if not isinstance(value, str) or "\x00" in value:
            raise ValueError("Invalid text")
        cleaned = value.strip(JS_WHITESPACE)
        if not cleaned or len(cleaned.encode("utf-16-le")) > limit * 2:
            raise ValueError("Invalid text length")
        return cleaned

    return check


type RecordId = Annotated[str, BeforeValidator(_record_id)]
type ClientId = Annotated[UUID, BeforeValidator(_client_id)]
type Day = Annotated[date, BeforeValidator(_iso_date)]
type OptionalDay = Annotated[date | None, BeforeValidator(_iso_date)]
type Amount = Annotated[int, Field(ge=1, le=_MAX_SAFE), BeforeValidator(_json_int)]


class WriteInput(Contract):
    model_config = ConfigDict(strict=True, populate_by_name=False, hide_input_in_errors=True)


class TeamMemberIn(WriteInput):
    staff_profile_id: RecordId
    role: Literal["principal_investigator", "co_investigator", "researcher", "assistant"]


class ProjectIn(WriteInput):
    client_id: ClientId
    code: Annotated[str, Field(pattern=r"^[A-Z0-9][A-Z0-9/-]{1,31}$")]
    title: Annotated[str, BeforeValidator(_trimmed(300))]
    summary: Annotated[str | None, BeforeValidator(_trimmed(2000))]
    start_on: Day
    end_on: OptionalDay
    team: Annotated[list[TeamMemberIn], Field(min_length=1, max_length=30)]
    learner_ids: Annotated[list[RecordId], Field(max_length=30)]

    @field_validator("team")
    @classmethod
    def valid_team(cls, team: list[TeamMemberIn]) -> list[TeamMemberIn]:
        if len({member.staff_profile_id for member in team}) != len(team):
            raise ValueError("Team staff profile ids must be unique")
        if sum(member.role == "principal_investigator" for member in team) != 1:
            raise ValueError("The team must have exactly one principal investigator")
        return team

    @field_validator("learner_ids")
    @classmethod
    def unique_learners(cls, ids: list[str]) -> list[str]:
        if len(set(ids)) != len(ids):
            raise ValueError("Learner ids must be unique")
        return ids

    @model_validator(mode="after")
    def end_after_start(self) -> Self:
        if self.end_on is not None and self.end_on < self.start_on:
            raise writes.invalid_field("endOn")
        return self


class ProjectStatusIn(WriteInput):
    status: Literal["active", "completed", "withdrawn"]
    end_on: OptionalDay

    @model_validator(mode="after")
    def end_iff_completed(self) -> Self:
        if (self.end_on is not None) != (self.status == "completed"):
            raise writes.invalid_field("endOn")
        return self


class GrantIn(WriteInput):
    client_id: ClientId
    project_id: RecordId
    sponsor_name: Annotated[str, BeforeValidator(_trimmed(200))]
    currency: str
    requested_amount: Amount

    @field_validator("currency")
    @classmethod
    def check_currency(cls, value: str) -> str:
        if not is_currency(value):
            raise ValueError("Invalid currency")
        return value


class GrantSubmitIn(WriteInput):
    sponsor_reference: Annotated[str | None, BeforeValidator(_trimmed(100))]


class GrantOutcomeIn(WriteInput):
    outcome: Literal["awarded", "declined"]
    awarded_amount: Amount | None
    awarded_on: OptionalDay
    starts_on: OptionalDay
    ends_on: OptionalDay

    @model_validator(mode="after")
    def award_iff_awarded(self) -> Self:
        awarded = self.outcome == "awarded"
        fields = {
            "awardedAmount": self.awarded_amount,
            "awardedOn": self.awarded_on,
            "startsOn": self.starts_on,
            "endsOn": self.ends_on,
        }
        wrong = [path for path, value in fields.items() if awarded != (value is not None)]
        if self.starts_on is not None and self.ends_on is not None and self.ends_on <= self.starts_on:
            wrong.append("endsOn")
        if wrong:
            raise writes.invalid_field(*dict.fromkeys(wrong))
        return self


class EthicsDecisionIn(WriteInput):
    decision: Literal["approved", "approved_with_conditions", "rejected"]
    conditions: Annotated[str | None, BeforeValidator(_trimmed(1000))]
    valid_from: OptionalDay
    valid_until: OptionalDay

    @model_validator(mode="after")
    def decision_fields(self) -> Self:
        validity = self.decision != "rejected"
        required = {
            "conditions": (self.conditions, self.decision == "approved_with_conditions"),
            "validFrom": (self.valid_from, validity),
            "validUntil": (self.valid_until, validity),
        }
        wrong = [path for path, (value, needed) in required.items() if needed != (value is not None)]
        if self.valid_from is not None and self.valid_until is not None and self.valid_until <= self.valid_from:
            wrong.append("validUntil")
        if wrong:
            raise writes.invalid_field(*dict.fromkeys(wrong))
        return self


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


def _guard(*, staff: bool, permission: str = service.RESEARCH_MANAGE) -> Callable[..., AsyncIterator[writes.Writer]]:
    guard = require(permission, "M71")
    transaction = asynccontextmanager(guard)

    async def writer(request: Request) -> AsyncIterator[writes.Writer]:
        headers = [(name, value) for name, value in request.scope["headers"] if name != _HEADER]
        try:
            async with transaction(Request({**request.scope, "headers": headers}, request.receive)) as auth:
                staff_id = await own_active_staff(auth) if staff else None
                require_key(request.headers.get(idempotency.HEADER))
                idempotency.check_key(request.headers[idempotency.HEADER].strip())
                yield writes.Writer(auth, staff_id)
        except SQLAlchemyError:
            # Statement parameters can hold titles, summaries and conditions.
            raise ApiError(500, "internal", "Could not save the research record.") from None

    writer.__nexus_guard__ = guard_of(guard)  # type: ignore[attr-defined]
    return writer


Manager = Annotated[writes.Writer, Depends(_guard(staff=False), scope="function")]
Decider = Annotated[writes.Writer, Depends(_guard(staff=True, permission=service.ETHICS_DECIDE), scope="function")]


async def _claim(writer: writes.Writer, request: Request) -> None:
    raw_key = request.headers[idempotency.HEADER].strip()
    ctx = writer.auth.ctx
    # Core replay keys are tenant-wide; the mock replays per tenant, viewer, path and key.
    scope = ("M71", ctx.tenant.tenant_id, ctx.user_id, request.url.path, raw_key)
    key = sha256(repr(scope).encode()).hexdigest()
    headers = [(name, value) for name, value in request.scope["headers"] if name != _HEADER]
    headers.append((_HEADER, key.encode()))
    body = await request.body()

    async def receive() -> Message:
        return {"type": "http.request", "body": body}

    scoped = Request({**request.scope, "headers": headers}, receive)
    await idempotency.claim(ctx.db, scoped, ctx.tenant.tenant_id, ctx.user_id, module="M71")


def _project(row: ResearchProject) -> ResearchProjectOut:
    return ResearchProjectOut.model_validate(row, from_attributes=True)


def _grant(row: ResearchGrant) -> ResearchGrantOut:
    return ResearchGrantOut.model_validate(row, from_attributes=True)


def _ethics(row: ResearchEthicsApproval) -> ResearchEthicsApprovalOut:
    return ResearchEthicsApprovalOut.model_validate(row, from_attributes=True)


@router.post("/research-projects", status_code=201, responses={200: {"model": ResearchProjectOut}})
async def propose_project(writer: Manager, request: Request, response: Response) -> ResearchProjectOut:
    await _claim(writer, request)
    data = _parse(ProjectIn, await request.body())
    row, created = await writes.propose_project(writer, data)
    if not created:
        response.status_code = 200
    return _project(row)


@router.post("/research-projects/{project_id}/status")
async def set_project_status(writer: Manager, request: Request, project_id: str) -> ResearchProjectOut:
    row = await writer.lock(ResearchProject, project_id)
    await _claim(writer, request)
    data = _parse(ProjectStatusIn, await request.body())
    await writes.set_project_status(writer, row, data)
    return _project(row)


@router.post("/research-grants", status_code=201, responses={200: {"model": ResearchGrantOut}})
async def draft_grant(writer: Manager, request: Request, response: Response) -> ResearchGrantOut:
    await _claim(writer, request)
    data = _parse(GrantIn, await request.body())
    row, created = await writes.draft_grant(writer, data)
    if not created:
        response.status_code = 200
    return _grant(row)


@router.post("/research-grants/{grant_id}/submit")
async def submit_grant(writer: Manager, request: Request, grant_id: str) -> ResearchGrantOut:
    row = await writer.lock(ResearchGrant, grant_id)
    await _claim(writer, request)
    data = _parse(GrantSubmitIn, await request.body())
    await writes.submit_grant(writer, row, data)
    return _grant(row)


@router.post("/research-grants/{grant_id}/outcome")
async def record_outcome(writer: Manager, request: Request, grant_id: str) -> ResearchGrantOut:
    row = await writer.lock(ResearchGrant, grant_id)
    await _claim(writer, request)
    data = _parse(GrantOutcomeIn, await request.body())
    await writes.record_outcome(writer, row, data)
    return _grant(row)


@router.post("/research-ethics-approvals/{ethics_id}/submit")
async def submit_ethics(writer: Manager, request: Request, ethics_id: str) -> ResearchEthicsApprovalOut:
    row = await writer.lock(ResearchEthicsApproval, ethics_id)
    await _claim(writer, request)
    await writes.submit_ethics(writer, row)
    return _ethics(row)


@router.post("/research-ethics-approvals/{ethics_id}/decision")
async def decide_ethics(writer: Decider, request: Request, ethics_id: str) -> ResearchEthicsApprovalOut:
    row = await writer.lock(ResearchEthicsApproval, ethics_id)
    await writes.check_not_on_team(writer, row)
    await _claim(writer, request)
    data = _parse(EthicsDecisionIn, await request.body())
    await writes.decide_ethics(writer, row, data)
    return _ethics(row)
