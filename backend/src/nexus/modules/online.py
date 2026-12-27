"""One pattern for Stage 7 reads and online writes (D259, NEX-686): the same rules as the mock's `online-write.ts`.

A write runs right → own active staff profile → `Idempotency-Key` → action → audit entry with field names only. The
same key from the same person on the same path returns the first answer again, sealed at rest (`core/idempotency`).
Writes of one module and tenant run one after another, so a state that was checked is still true when it is changed.
"""

from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from hashlib import sha256
from typing import Any

from fastapi import Request
from pydantic.alias_generators import to_camel
from sqlalchemy import func, select
from sqlalchemy.exc import SQLAlchemyError
from starlette.types import Message

from nexus.core import idempotency
from nexus.core.errors import ApiError
from nexus.core.models import Base
from nexus.core.permissions import Authorized, client_rights_of, guard_of, require
from nexus.core.schemas import Contract
from nexus.modules.m47.service import conflict, forbidden, not_found
from nexus.modules.m56.writes import Writer
from nexus.modules.m60.write_router import WriteInput, _parse
from nexus.modules.m60.writes import invalid_field
from nexus.modules.m67.service import staff_actor
from nexus.modules.m69.router import filter_value

__all__ = [
    "WriteInput",
    "Writer",
    "all_fields",
    "conflict",
    "filter_value",
    "forbidden",
    "invalid_field",
    "not_found",
    "online_writer",
    "out",
    "own_filter",
    "own_row",
    "parse",
    "read_any",
]
parse = _parse
_HEADER = idempotency.HEADER.lower().encode()


def _headers(request: Request) -> list[tuple[bytes, bytes]]:
    return [(name, value) for name, value in request.scope["headers"] if name != _HEADER]


async def _claim(auth: Authorized, request: Request, module: str, *, once: bool) -> None:
    key = request.headers.get(idempotency.HEADER, "").strip()
    if not key:
        raise invalid_field(idempotency.HEADER)
    ctx = auth.ctx
    scope = (module, ctx.tenant.tenant_id, ctx.user_id, request.method, request.url.path, key)
    scoped_key = sha256(repr(scope).encode()).hexdigest().encode()

    async def receive() -> Message:
        return {"type": "http.request", "body": b""}

    scoped = Request({**request.scope, "headers": [*_headers(request), (_HEADER, scoped_key)]}, receive)
    await idempotency.claim(ctx.db, scoped, ctx.tenant.tenant_id, ctx.user_id, module=module, replay_from_handler=once)
    if once and idempotency.replay_status(scoped) is not None:
        raise conflict()  # the answer held a secret and was never kept


def online_writer(
    module: str,
    permission: str | None,
    *,
    action: str = "",
    once: bool = False,
    staff: bool = True,
    in_turn: bool = True,
) -> Callable[..., AsyncIterator[Writer]]:
    """Guard of one online write. `once`: the answer holds a secret, so the same key again is refused with 409.
    `in_turn=False`: it changes nothing that another write checks, so it does not wait for them.
    Without a `permission` any signed-in person comes in, never an API client: the endpoint itself decides who may, and
    `action` stands in the audit."""
    if permission is None and not action:
        raise ValueError("a write without a permission names its audit action")
    guard = require(permission, module, people_only=permission is None)
    transaction = asynccontextmanager(guard)

    async def writer(request: Request) -> AsyncIterator[Writer]:
        try:
            # The claim follows below, in the scope of this person and path.
            plain = Request({**request.scope, "headers": _headers(request)}, request.receive)
            async with transaction(plain) as auth:
                actor = await staff_actor(auth)
                if staff and actor is None:
                    raise forbidden()
                scope = f"{module}:{auth.ctx.tenant.tenant_id}"
                if in_turn:
                    await auth.ctx.db.execute(select(func.pg_advisory_xact_lock(func.hashtextextended(scope, 0))))
                await _claim(auth, request, module, once=once)
                yield Writer(auth, permission or action, actor)
        except SQLAlchemyError:
            # The driver's message can hold row values.
            raise ApiError(500, "internal", "Could not save the change.") from None

    writer.__nexus_guard__ = guard_of(guard)  # type: ignore[attr-defined]
    return writer


def read_any(module: str, *permissions: str) -> Callable[..., AsyncIterator[Authorized]]:
    """Guard of a read that any one of `permissions` opens."""
    guard = require(None, module, any_of=permissions)
    transaction = asynccontextmanager(guard)

    async def reader(request: Request) -> AsyncIterator[Authorized]:
        async with transaction(request) as auth:
            if not any(auth.grants.has(code) for code in permissions):
                raise forbidden()
            yield auth

    reader.__nexus_guard__ = guard_of(guard)  # type: ignore[attr-defined]
    reader.__nexus_clients__ = client_rights_of(guard)  # type: ignore[attr-defined]
    return reader


async def own_row[Row: Base](auth: Authorized, model: type[Row], row_id: str) -> Row:
    """The tenant's row (RLS), or 404: another tenant's row looks the same as no row."""
    table: Any = model
    row = None if "\x00" in row_id else await auth.ctx.db.scalar(select(model).where(table.id == row_id))
    if row is None:
        raise not_found()
    return row


async def own_filter(auth: Authorized, model: type[Base], value: str | None, key: str) -> str | None:
    """An id filter that must name a row of the tenant; blank means no filter."""
    row_id = filter_value(value, key)
    if row_id is not None:
        await own_row(auth, model, row_id)
    return row_id


def out[Out: Contract](schema: type[Out], row: Base) -> Out:
    return schema.model_validate(row, from_attributes=True)


def all_fields(schema: type[Contract]) -> tuple[str, ...]:
    """Field names of a new row for its audit entry."""
    return tuple(to_camel(name) for name in schema.model_fields)
