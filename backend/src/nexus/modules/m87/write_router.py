"""Guard and expose the six online M87 aid write routes."""

import re
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from typing import Annotated, Literal, Self
from uuid import UUID

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BeforeValidator, ConfigDict, Field, ValidationError, field_validator, model_validator
from pydantic.alias_generators import to_camel
from sqlalchemy.exc import SQLAlchemyError

from nexus.core import idempotency
from nexus.core.errors import ApiError
from nexus.core.fieldcrypto import FieldCipher
from nexus.core.permissions import Authorized, guard_of, require
from nexus.core.schemas import Contract
from nexus.modules.m47.service import own_active_staff, require_key
from nexus.modules.m83.keys import cipher_of
from nexus.modules.m87 import service, writes
from nexus.modules.m87.schemas import AidApplicationOut, AidEligibilityMatchOut

router = APIRouter(prefix="/api/v1", tags=["m87"])
_HEADER = idempotency.HEADER.lower().encode()
_FILE_ID = re.compile(r"^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,127}$")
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
    if isinstance(value, str) and (len(value.encode("utf-16-le")) > 256 or "\x00" in value):
        raise ValueError("Invalid ID")
    return value


def _file_id(value: object) -> object:
    if not isinstance(value, str) or not _FILE_ID.fullmatch(value):
        raise ValueError("Invalid file ID")
    return value


def _trimmed(limit: int) -> Callable[[object], object]:
    def check(value: object) -> object:
        if value is None:
            return None
        if not isinstance(value, str) or "\x00" in value:
            raise ValueError("Invalid text")
        cleaned = value.strip(service.JS_WHITESPACE)
        if not cleaned or len(cleaned.encode("utf-16-le")) > limit * 2:
            raise ValueError("Invalid text length")
        return cleaned

    return check


type RecordId = Annotated[str, BeforeValidator(_record_id), Field(min_length=1)]
type FileId = Annotated[str, BeforeValidator(_file_id)]


class WriteInput(Contract):
    model_config = ConfigDict(strict=True, populate_by_name=False, hide_input_in_errors=True)


class AidApplicationIn(WriteInput):
    client_id: Annotated[UUID, BeforeValidator(_client_id)]
    programme_id: RecordId
    learner_id: RecordId
    academic_year_id: RecordId
    statement: Annotated[str | None, BeforeValidator(_trimmed(4000))]
    document_file_ids: Annotated[list[FileId], Field(max_length=10)]

    @field_validator("document_file_ids")
    @classmethod
    def unique_files(cls, values: list[str]) -> list[str]:
        if len(values) != len(set(values)):
            raise ValueError("File IDs must be unique")
        return values


class AidApplicationDecisionIn(WriteInput):
    decision: Literal["approved", "rejected"]
    note: Annotated[str | None, BeforeValidator(_trimmed(500))]

    @model_validator(mode="after")
    def require_rejection_note(self) -> Self:
        if self.decision == "rejected" and self.note is None:
            raise writes.invalid_field("note")
        return self


class AidMatchDecisionIn(WriteInput):
    decision: Literal["accepted", "rejected"]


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


_apply_guard = require(service.APPLY, "M87")
_manage_guard = require(service.MANAGE, "M87")
_apply_tx = asynccontextmanager(_apply_guard)
_manage_tx = asynccontextmanager(_manage_guard)


def _strip_key(request: Request) -> Request:
    headers = [(name, value) for name, value in request.scope["headers"] if name != _HEADER]
    return Request({**request.scope, "headers": headers}, request.receive)


async def _applicant(request: Request) -> AsyncIterator[Authorized]:
    try:
        async with _apply_tx(_strip_key(request)) as auth:
            require_key(request.headers.get(idempotency.HEADER))
            idempotency.check_key(request.headers[idempotency.HEADER])
            yield auth
    except SQLAlchemyError:
        raise ApiError(500, "internal", "Could not save the aid record.") from None


async def _manager(request: Request) -> AsyncIterator[tuple[Authorized, str]]:
    try:
        async with _manage_tx(_strip_key(request)) as auth:
            staff_id = await own_active_staff(auth)
            require_key(request.headers.get(idempotency.HEADER))
            idempotency.check_key(request.headers[idempotency.HEADER])
            yield auth, staff_id
    except SQLAlchemyError:
        raise ApiError(500, "internal", "Could not save the aid record.") from None


_applicant.__nexus_guard__ = guard_of(_apply_guard)  # type: ignore[attr-defined]
_manager.__nexus_guard__ = guard_of(_manage_guard)  # type: ignore[attr-defined]
Applicant = Annotated[Authorized, Depends(_applicant, scope="function")]
Manager = Annotated[tuple[Authorized, str], Depends(_manager, scope="function")]
Cipher = Annotated[FieldCipher, Depends(cipher_of)]


async def _claim(auth: Authorized, request: Request) -> int | None:
    await idempotency.claim(
        auth.ctx.db,
        request,
        auth.ctx.tenant.tenant_id,
        auth.ctx.user_id,
        module="M87",
        replay_from_handler=True,
    )
    return idempotency.replay_status(request)


@router.post("/aid-applications", status_code=201, responses={200: {"model": AidApplicationOut}})
async def apply_for_aid(auth: Applicant, request: Request, response: Response, cipher: Cipher) -> AidApplicationOut:
    replay = await _claim(auth, request)
    data = _parse(AidApplicationIn, await request.body())
    row, created = await writes.apply_for_aid(auth, data, cipher, replay=replay is not None)
    if replay is not None:
        idempotency.answer_replay(response, replay)
    elif not created:
        response.status_code = 200
    return await service.application_out(row, cipher)


@router.post("/aid-applications/{application_id}/submit")
async def submit_application(
    auth: Applicant, application_id: str, request: Request, response: Response, cipher: Cipher
) -> AidApplicationOut:
    row = await writes.lock_own_application(auth, application_id)
    replay = await _claim(auth, request)
    if replay is not None:
        idempotency.answer_replay(response, replay)
    else:
        await writes.submit_application(auth, row)
    return await service.application_out(row, cipher)


@router.post("/aid-applications/{application_id}/withdraw")
async def withdraw_application(
    auth: Applicant, application_id: str, request: Request, response: Response, cipher: Cipher
) -> AidApplicationOut:
    row = await writes.lock_own_application(auth, application_id)
    replay = await _claim(auth, request)
    if replay is not None:
        idempotency.answer_replay(response, replay)
    else:
        await writes.withdraw_application(auth, row)
    return await service.application_out(row, cipher)


@router.post("/aid-applications/{application_id}/review")
async def review_application(
    manager: Manager, application_id: str, request: Request, response: Response, cipher: Cipher
) -> AidApplicationOut:
    auth, _ = manager
    row = await writes.lock_tenant_application(auth, application_id)
    replay = await _claim(auth, request)
    if replay is not None:
        idempotency.answer_replay(response, replay)
    else:
        await writes.review_application(auth, row)
    return await service.application_out(row, cipher)


@router.post("/aid-applications/{application_id}/decision")
async def decide_application(
    manager: Manager, application_id: str, request: Request, response: Response, cipher: Cipher
) -> AidApplicationOut:
    auth, staff_id = manager
    row = await writes.lock_tenant_application(auth, application_id)
    replay = await _claim(auth, request)
    if replay is not None:
        idempotency.answer_replay(response, replay)
    else:
        data = _parse(AidApplicationDecisionIn, await request.body())
        await writes.decide_application(auth, row, staff_id, data, cipher)
    return await service.application_out(row, cipher)


@router.post("/aid-eligibility-matches/{match_id}/decision")
async def decide_match(
    manager: Manager, match_id: str, request: Request, response: Response, cipher: Cipher
) -> AidEligibilityMatchOut:
    auth, staff_id = manager
    row = await writes.lock_match(auth, match_id)
    replay = await _claim(auth, request)
    if replay is not None:
        idempotency.answer_replay(response, replay)
    else:
        data = _parse(AidMatchDecisionIn, await request.body())
        await writes.decide_match(auth, row, staff_id, data)
    return await service.eligibility_match_out(row, cipher)
