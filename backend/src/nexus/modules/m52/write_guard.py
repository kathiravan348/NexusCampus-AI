"""Staff guard and idempotent request claims for transport writes."""

from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from hashlib import sha256
from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy.exc import SQLAlchemyError
from starlette.types import Message

from nexus.core import idempotency
from nexus.core.errors import ApiError
from nexus.core.permissions import guard_of, require
from nexus.modules.m47.service import own_active_staff
from nexus.modules.m52 import (
    service,
    writes,
)
from nexus.modules.m60.writes import invalid_field

_HEADER = idempotency.HEADER.lower().encode()


def _guard(permission: str) -> Callable[..., AsyncIterator[writes.Writer]]:
    guard = require(permission, "M52")
    transaction = asynccontextmanager(guard)

    async def writer(request: Request) -> AsyncIterator[writes.Writer]:
        headers = [(name, value) for name, value in request.scope["headers"] if name != _HEADER]
        try:
            async with transaction(Request({**request.scope, "headers": headers}, request.receive)) as auth:
                staff_id = await own_active_staff(auth)
                yield writes.Writer(auth, permission, staff_id)
        except SQLAlchemyError:
            raise ApiError(500, "internal", "Could not save the transport record.") from None

    writer.__nexus_guard__ = guard_of(guard)  # type: ignore[attr-defined]
    return writer


Manager = Annotated[writes.Writer, Depends(_guard(service.MANAGE), scope="function")]
Recorder = Annotated[writes.Writer, Depends(_guard(service.RECORD), scope="function")]


async def _claim(writer: writes.Writer, request: Request) -> None:
    raw_key = request.headers.get(idempotency.HEADER, "").strip()
    if not raw_key:
        raise invalid_field("Idempotency-Key")
    idempotency.check_key(raw_key)
    ctx = writer.auth.ctx
    scope = ("M52", ctx.tenant.tenant_id, ctx.user_id, request.method, request.url.path, raw_key)
    key = sha256(repr(scope).encode()).hexdigest()
    headers = [(name, value) for name, value in request.scope["headers"] if name != _HEADER]
    headers.append((_HEADER, key.encode()))
    body = await request.body()

    async def receive() -> Message:
        return {"type": "http.request", "body": body}

    scoped = Request({**request.scope, "headers": headers}, receive)
    await idempotency.claim(ctx.db, scoped, ctx.tenant.tenant_id, ctx.user_id, module="M52")
