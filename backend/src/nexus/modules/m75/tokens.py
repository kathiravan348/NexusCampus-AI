"""Access of another system with an API client (M75, D291): short-lived tokens, read only, closed by default.

A token is signed, not stored: `nat1.<tenant>.<client>.<secret mark>.<expiry>.<signature>`, valid for 15 minutes. The
client is read again on **every** request, so pausing, revoking and a new secret work at once. What it may read comes
from its row, never from the token.
"""

import hashlib
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass
from datetime import UTC, datetime
from hmac import compare_digest
from typing import Any

from fastapi import Request
from sqlalchemy import text

from nexus.core import db
from nexus.core.entitlements import ensure_module_enabled
from nexus.core.errors import ApiError
from nexus.core.redis import init_redis
from nexus.core.request_context import SAFE_METHODS, RequestContext, app_settings
from nexus.core.tenancy import TenantContext, tenant_transaction
from nexus.modules.m12.ratelimit import Limited, Limiter, ValkeyLimiter, Window
from nexus.modules.m83.grant_auth import GrantSigner, signer_of

PREFIX = "nat1"
TOKEN_SECONDS = 900
#: All clients of one institution together, each minute.
TENANT_PER_MINUTE = 12_000
_CLIENT = text("SELECT status, secret_hash, grants, rate_limit_per_minute FROM api_clients WHERE id = :id")


@dataclass(frozen=True)
class Claims:
    tenant_id: str
    client: str
    mark: str


def secret_mark(secret_hash: str) -> str:
    """Ties a token to the secret it was issued for, without telling anything about it."""
    return hashlib.sha256(f"{PREFIX}|{secret_hash}".encode()).hexdigest()[:24]


def issue(signer: GrantSigner, tenant_id: str, client: str, secret_hash: str, now: datetime) -> str:
    payload = f"{PREFIX}.{tenant_id}.{client}.{secret_mark(secret_hash)}.{int(now.timestamp()) + TOKEN_SECONDS}"
    return f"{payload}.{signer.sign(payload)}"


def verify(signer: GrantSigner, token: str, now: datetime) -> Claims | None:
    parts = token.split(".")
    if len(parts) != 6 or parts[0] != PREFIX or not token.isascii():
        return None
    if not compare_digest(parts[5], signer.sign(".".join(parts[:5]))) or int(parts[4]) <= now.timestamp():
        return None
    return Claims(parts[1], parts[2], parts[3])


def token_of(request: Request) -> str | None:
    """The token in `Authorization: Bearer nat1.…`, if the request carries one."""
    header = request.headers.get("authorization", "")
    token = header[len("Bearer ") :].strip() if header[:7].lower() == "bearer " else ""
    return token if token.startswith(PREFIX + ".") else None


def limiter_of(request: Request) -> Limiter:
    """Tests may install `app.state.client_limiter`; otherwise the process's Valkey client."""
    installed: Limiter | None = getattr(request.app.state, "client_limiter", None)
    return installed if installed is not None else ValkeyLimiter(init_redis(app_settings(request)), "m75:api")


def refused(retry_after: int) -> ApiError:
    return ApiError(429, "rate_limited", "Too many requests.", headers={"Retry-After": str(retry_after)})


async def _count(request: Request, client: str, tenant_id: str, per_minute: int) -> None:
    windows = (Window("client", per_minute, 60), Window("form", TENANT_PER_MINUTE, 60))
    try:
        await limiter_of(request).hit(windows, client, tenant_id)
    except Limited as exc:
        raise refused(min(exc.retry_after, 60)) from None


@asynccontextmanager
async def client_context(request: Request) -> AsyncIterator[tuple[RequestContext, list[dict[str, Any]]]]:
    """The tenant transaction of a request made by an API client, with the rights it was given."""
    unknown = ApiError(401, "unauthorized", "The access token is not valid.", headers={"WWW-Authenticate": "Bearer"})
    claims = verify(signer_of(request), token_of(request) or "", datetime.now(UTC))
    if claims is None:
        raise unknown
    if request.method not in SAFE_METHODS:
        raise ApiError(403, "forbidden", "An API client can only read.")
    ctx = TenantContext(claims.tenant_id, client=claims.client)
    async with tenant_transaction(db.sessionmaker(), ctx, app_settings(request)) as session:
        row = (await session.execute(_CLIENT, {"id": claims.client})).mappings().first()
        if row is None or row["status"] != "active" or claims.mark != secret_mark(row["secret_hash"]):
            raise unknown
        await _count(request, claims.client, claims.tenant_id, row["rate_limit_per_minute"])
        await ensure_module_enabled(session, claims.tenant_id, "M75")
        yield RequestContext(tenant=ctx, db=session, user_id=claims.client, person_id="", session_id=""), row["grants"]
