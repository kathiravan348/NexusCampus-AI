"""Guard M63 request and comment writes before inspecting their bodies."""

import re
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from hashlib import sha256
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BeforeValidator, ConfigDict, Field, field_validator
from sqlalchemy.exc import SQLAlchemyError
from starlette.types import Message

from nexus.core import idempotency
from nexus.core.errors import ApiError
from nexus.core.fieldcrypto import FieldCipher
from nexus.core.permissions import Authorized, guard_of, require
from nexus.core.schemas import Contract
from nexus.modules.m47.service import forbidden, invalid, parse, require_key
from nexus.modules.m63 import service, writes
from nexus.modules.m63.schemas import Body, DraftText, ServiceRequestEventOut, ServiceRequestOut, Subject
from nexus.modules.m83.keys import cipher_of

router = APIRouter(prefix="/api/v1", tags=["m63"])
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


def _id(value: object) -> object:
    if isinstance(value, str) and (len(value.encode("utf-16-le")) > 256 or "\x00" in value):
        raise ValueError("Invalid ID")
    return value


type RecordId = Annotated[str, BeforeValidator(_id), Field(min_length=1)]


class WriteInput(Contract):
    model_config = ConfigDict(strict=True, populate_by_name=False, hide_input_in_errors=True)


class RequestIn(WriteInput):
    client_id: Annotated[UUID, BeforeValidator(_client_id)]
    kind: Literal["request", "complaint", "grievance"]
    catalogue_item_id: RecordId | None
    anonymous: bool
    subject: Subject
    body: Body
    named_person_ids: Annotated[list[RecordId], Field(max_length=10)]
    attachment_file_ids: Annotated[list[RecordId], Field(max_length=5)]

    @field_validator("named_person_ids", "attachment_file_ids")
    @classmethod
    def unique_ids(cls, values: list[str]) -> list[str]:
        if len(values) != len(set(values)):
            raise ValueError("IDs must be unique")
        return values


class CommentIn(WriteInput):
    text: DraftText
    visibility: Literal["requester", "internal"]


_guard = require(None, "M63")
_transaction = asynccontextmanager(_guard)


async def _writer(request: Request) -> AsyncIterator[Authorized]:
    headers = [(name, value) for name, value in request.scope["headers"] if name != _HEADER]
    try:
        async with _transaction(Request({**request.scope, "headers": headers}, request.receive)) as auth:
            if not (auth.grants.has(writes.CREATE) or auth.grants.has(service.MANAGE)):
                raise forbidden()
            require_key(request.headers.get(idempotency.HEADER))
            idempotency.check_key(request.headers[idempotency.HEADER].strip())
            yield auth
    except SQLAlchemyError:
        # Query parameters can contain grievance metadata.
        raise ApiError(500, "internal", "Could not save the service desk record.") from None


_writer.__nexus_guard__ = guard_of(_guard)  # type: ignore[attr-defined]
Writer = Annotated[Authorized, Depends(_writer, scope="function")]
Cipher = Annotated[FieldCipher, Depends(cipher_of)]


async def _claim(auth: Authorized, request: Request, *, handler_replay: bool = False) -> bytes:
    raw_key = request.headers[idempotency.HEADER].strip()
    ctx = auth.ctx
    scope = ("M63", ctx.tenant.tenant_id, ctx.user_id, request.url.path, raw_key)
    key = sha256(repr(scope).encode()).hexdigest()
    headers = [(name, value) for name, value in request.scope["headers"] if name != _HEADER]
    headers.append((_HEADER, key.encode()))
    body = await request.body()

    async def receive() -> Message:
        return {"type": "http.request", "body": body}

    await idempotency.claim(
        ctx.db,
        Request({**request.scope, "headers": headers}, receive),
        ctx.tenant.tenant_id,
        ctx.user_id,
        module="M63",
        replay_from_handler=handler_replay,
    )
    return body


@router.post("/service-requests", status_code=201, responses={200: {"model": ServiceRequestOut}})
async def raise_request(writer: Writer, request: Request, response: Response, cipher: Cipher) -> ServiceRequestOut:
    body = await _claim(writer, request, handler_replay=True)
    data = parse(RequestIn, body)
    replay = idempotency.replay_status(request) is not None
    row, created = await writes.raise_request(writer, data, cipher, replay=replay)
    if not created:
        idempotency.answer_replay(response, 200 if replay else None)
    return await service.request_out(row, cipher)


@router.post("/service-requests/{request_id}/comments", status_code=201)
async def add_comment(writer: Writer, request: Request, request_id: str, cipher: Cipher) -> ServiceRequestEventOut:
    row = await writes.lock_request(writer, request_id)
    try:
        body = await _claim(writer, request)
    except idempotency.Replay as replay:
        if (
            not writer.grants.has(service.MANAGE)
            and isinstance(replay.body, dict)
            and replay.body.get("visibility") == "internal"
        ):
            raise invalid("visibility") from None
        raise
    data = parse(CommentIn, body)
    return await service.event_out(await writes.add_comment(writer, row, data, cipher), cipher)
