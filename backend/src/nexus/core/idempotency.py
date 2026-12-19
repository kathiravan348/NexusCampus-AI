"""Idempotency keys for writes the app may replay from its offline outbox (NEX-056 / NEX-057, ARCHITECTURE §5, O-2).

Any guarded unsafe request (`core/permissions.require`) may carry `Idempotency-Key`:

1. In the request's own tenant transaction the guard purges the tenant's expired keys (> 24 h) and claims the key
   (row with `status_code = 0`). The claim commits with the write, or rolls back with it — a failed write can be
   retried with the same key.
2. `IdempotencyRecorder` (middleware) seals the 2xx response body under the tenant's Transit key (`field_health` for
   M13 / M38 routes, `tenant_data` otherwise; D133) and stores the ciphertext string on the claimed row after commit.
   Handlers with their own durable replay record can opt out of storing the response body (`null`).
3. A replay with the same key and request (method, path, query, body bytes) decrypts and returns the original result
   (legacy unsealed JSON object / array rows written before `0065` still replay; an unreadable value answers `409`).
   With handler replay the endpoint rechecks access and reads the durable record. Same key, other request or first
   request still running → `409 conflict`. Keys expire after 24 h.
"""

import hashlib
import json
import logging
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

from fastapi import FastAPI, Request, Response
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.middleware.base import BaseHTTPMiddleware, RequestResponseEndpoint

from nexus.core import db
from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.fieldcrypto import FieldCipher, FieldUnreadable
from nexus.core.tenancy import TenantContext, tenant_transaction
from nexus.core.vault import KeyDestroyed, key_name

HEADER = "Idempotency-Key"
MAX_KEY = 128
TTL = timedelta(hours=24)
UNSAFE = frozenset({"POST", "PUT", "PATCH", "DELETE"})
RESPONSE_FIELD = "idempotency_keys.response"
# M62: wellbeing, behaviour and safeguarding records (D192 rule 2, D208 rule 3)
HEALTH_MODULES = frozenset({"M13", "M38", "M49", "M61", "M62", "M65", "M67", "M69"})
log = logging.getLogger("nexus.idempotency")


@dataclass(frozen=True)
class Claim:
    tenant_id: str
    key: str
    module: str = ""
    replay_from_handler: bool = False


class Replay(Exception):
    """Raised by the guard to answer with the stored response."""

    def __init__(self, status_code: int, body: Any) -> None:
        super().__init__("idempotent replay")
        self.status_code, self.body = status_code, body


def _conflict(message: str) -> ApiError:
    return ApiError(409, "conflict", message, [ApiErrorDetail(path=HEADER, message=message)])


def _purpose(module: str) -> str:
    return "field_health" if module.upper() in HEALTH_MODULES else "tenant_data"


def _response_key(tenant_id: str, module: str) -> str:
    return key_name(tenant_id, _purpose(module))


def check_key(key: str) -> str:
    if not 1 <= len(key) <= MAX_KEY or not key.isprintable():
        raise ApiError(
            400,
            "invalid_request",
            "The request is not valid.",
            [ApiErrorDetail(path=HEADER, message=f"Must be 1 to {MAX_KEY} printable characters")],
        )
    return key


async def request_hash(request: Request) -> str:
    target = request.url.path + ("?" + request.url.query if request.url.query else "")
    digest = hashlib.sha256(f"{request.method}\n{target}\n".encode())
    digest.update(await request.body())
    return digest.hexdigest()


async def _unseal_response(request: Request, tenant_id: str, module: str, stored: Any) -> Any:
    if stored is None or isinstance(stored, (dict, list)):
        return stored
    if isinstance(stored, str):
        cipher: FieldCipher = request.app.state.field_cipher
        try:
            plain = await cipher.decrypt(_response_key(tenant_id, module), RESPONSE_FIELD, stored)
            return json.loads(plain)
        except (FieldUnreadable, KeyDestroyed, ValueError) as exc:
            raise _conflict("Stored replay response cannot be read; retry with a new key") from exc
    raise _conflict("Stored replay response cannot be read; retry with a new key")


async def claim(
    session: AsyncSession,
    request: Request,
    tenant_id: str,
    user_id: str,
    *,
    module: str = "",
    replay_from_handler: bool = False,
) -> None:
    """Called by the guard inside the request transaction; raises `Replay` or `409` for a used key."""
    key = request.headers.get(HEADER)
    if key is None or request.method not in UNSAFE:
        return
    check_key(key)
    digest = await request_hash(request)
    cutoff = datetime.now(UTC) - TTL
    await session.execute(
        text("DELETE FROM idempotency_keys WHERE tenant_id = :t AND created_at < :old"),
        {"t": tenant_id, "old": cutoff},
    )
    await session.execute(
        text("DELETE FROM idempotency_keys WHERE key = :k AND created_at < :old"),
        {"k": key, "old": cutoff},
    )
    claimed = await session.execute(
        text(
            "INSERT INTO idempotency_keys (tenant_id, key, user_id, request_hash, status_code, response) "
            "VALUES (:t, :k, :u, :h, 0, NULL) ON CONFLICT (tenant_id, key) DO NOTHING"
        ),
        {"t": tenant_id, "k": key, "u": user_id, "h": digest},
    )
    if getattr(claimed, "rowcount", 0) == 1:
        request.state.idempotency = Claim(tenant_id, key, module, replay_from_handler)
        return
    row = (
        await session.execute(
            text("SELECT user_id, request_hash, status_code, response FROM idempotency_keys WHERE key = :k"),
            {"k": key},
        )
    ).one()
    if row.request_hash != digest or (replay_from_handler and row.user_id != user_id):
        raise _conflict("This Idempotency-Key was used for a different request")
    if row.status_code == 0:
        raise _conflict("The first request with this Idempotency-Key is still running; retry shortly")
    if replay_from_handler:
        # The endpoint rechecks access and reconstructs the response from its own replay record.
        request.state.idempotent_status = int(row.status_code)
        return
    body = await _unseal_response(request, tenant_id, module, row.response)
    raise Replay(int(row.status_code), body)


def replay_status(request: Request) -> int | None:
    status: int | None = getattr(request.state, "idempotent_status", None)
    return status


def answer_replay(response: Response, status: int | None) -> None:
    response.status_code = status if status is not None else 200
    if status is not None:
        response.headers["Idempotent-Replay"] = "true"


async def _seal_response(request: Request, claim: Claim, body: bytes) -> str | None:
    """Ciphertext of a 2xx body, or `None` (store no body) when the tenant key cannot seal it.

    The write has already committed: a key-service outage or a missing key must not turn it into a `500` or leave the
    key stuck at "still running". A later replay then answers the stored status without a body.
    """
    raw = body.decode("utf-8")
    json.loads(raw)
    cipher: FieldCipher = request.app.state.field_cipher
    try:
        return await cipher.encrypt(_response_key(claim.tenant_id, claim.module), RESPONSE_FIELD, raw)
    except (KeyDestroyed, ApiError):
        log.warning("idempotency.response_not_sealed purpose=%s", _purpose(claim.module))
        return None


async def _finish(request: Request, claim: Claim, status_code: int, body: bytes) -> None:
    settings = request.app.state.settings
    stored: str | None = None
    if 200 <= status_code < 300 and body and not claim.replay_from_handler:
        stored = await _seal_response(request, claim, body)
    async with tenant_transaction(db.sessionmaker(), TenantContext(claim.tenant_id), settings) as session:
        if 200 <= status_code < 300:
            payload = json.dumps(stored) if stored is not None else None
            await session.execute(
                text("UPDATE idempotency_keys SET status_code = :s, response = CAST(:r AS jsonb) WHERE key = :k"),
                {"s": status_code, "r": payload, "k": claim.key},
            )
        else:  # not applied (or not cleanly): free the key for a retry
            await session.execute(text("DELETE FROM idempotency_keys WHERE key = :k"), {"k": claim.key})


class IdempotencyRecorder(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next: RequestResponseEndpoint) -> Response:
        response = await call_next(request)
        claimed: Claim | None = getattr(request.state, "idempotency", None)
        if claimed is None:
            return response
        body = b"".join([chunk async for chunk in response.body_iterator])  # type: ignore[attr-defined]
        await _finish(request, claimed, response.status_code, body)
        headers = {k: v for k, v in response.headers.items() if k.lower() != "content-length"}
        return Response(content=body, status_code=response.status_code, headers=headers)


def install_idempotency(app: FastAPI) -> None:
    async def replay(_: Request, exc: Exception) -> Response:
        assert isinstance(exc, Replay)
        if exc.body is None:
            return Response(status_code=exc.status_code, headers={"Idempotent-Replay": "true"})
        return JSONResponse(exc.body, status_code=exc.status_code, headers={"Idempotent-Replay": "true"})

    app.add_exception_handler(Replay, replay)
    app.add_middleware(IdempotencyRecorder)
