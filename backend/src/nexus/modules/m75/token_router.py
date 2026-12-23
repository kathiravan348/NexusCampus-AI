"""Sign-in of another system (M75, D291): OAuth 2.0 client credentials (RFC 6749 §4.4) and the API description.

Both answer without a session. A wrong secret and an unknown client give the same answer, and nothing is logged.
"""

import base64
import binascii
from datetime import UTC, datetime
from hashlib import sha256
from hmac import compare_digest
from typing import Any
from urllib.parse import parse_qsl, unquote_plus

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from sqlalchemy import text

from nexus.core import db
from nexus.core.audit import AuditInput, record_audit
from nexus.core.entitlements import module_enabled
from nexus.core.request_context import app_settings
from nexus.core.tenancy import TenantContext, tenant_transaction
from nexus.modules.m12.ratelimit import Limited, Window, client_ip
from nexus.modules.m75 import tokens
from nexus.modules.m75.oneroster import ONEROSTER_RIGHTS, ONEROSTER_SCOPES
from nexus.modules.m75.openapi import public_document
from nexus.modules.m83.grant_auth import signer_of

router = APIRouter(prefix="/api/v1", tags=["m75 public api"])
MAX_BODY = 4096
#: Sign-ins of one client from one address. A token lasts 15 minutes, so a working client needs a few.
SIGN_INS = (Window("signin", 30, 600),)
_FIND = text("SELECT id, tenant_id FROM nexus_api_client_tenant(:client)")
_CLIENT = text("SELECT status, secret_hash, scopes FROM api_clients WHERE id = :id")


def _failed(status: int, code: str, headers: dict[str, str] | None = None) -> JSONResponse:
    """The error shape of the OAuth standard, which client libraries expect here."""
    return JSONResponse({"error": code}, status_code=status, headers={"Cache-Control": "no-store", **(headers or {})})


def _basic(request: Request) -> tuple[str, str] | None:
    kind, _, value = request.headers.get("authorization", "").partition(" ")
    if kind.lower() != "basic":
        return None
    try:
        name, _, secret = base64.b64decode(value.strip(), validate=True).decode("utf-8").partition(":")
    except (binascii.Error, UnicodeDecodeError):
        return ("", "")
    return unquote_plus(name), unquote_plus(secret)


async def _form(request: Request) -> dict[str, str] | None:
    if request.headers.get("content-type", "").partition(";")[0].strip().lower() != "application/x-www-form-urlencoded":
        return None
    body = b""
    async for part in request.stream():
        body += part
        if len(body) > MAX_BODY:
            return None
    try:
        pairs = parse_qsl(body.decode("utf-8"), keep_blank_values=True, max_num_fields=10, errors="strict")
    except ValueError:
        return None
    return dict(pairs) if len(dict(pairs)) == len(pairs) else None  # a value sent twice is refused


@router.post("/oauth/token", include_in_schema=False)
async def token(request: Request) -> JSONResponse:
    form = await _form(request)
    if form is None or "grant_type" not in form:
        return _failed(400, "invalid_request")
    if form["grant_type"] != "client_credentials":
        return _failed(400, "unsupported_grant_type")
    basic = _basic(request)
    if basic is not None and "client_secret" in form:
        return _failed(400, "invalid_request")
    name, secret = basic or (form.get("client_id", ""), form.get("client_secret", ""))
    unknown = _failed(401, "invalid_client", {"WWW-Authenticate": "Basic"} if basic else None)
    if not name or not secret or len(name) > 64 or "\x00" in name:
        return unknown
    try:
        await tokens.limiter_of(request).hit(SIGN_INS, f"{client_ip(request)}|{name}", "")
    except Limited as exc:
        return _failed(429, "temporarily_unavailable", {"Retry-After": str(exc.retry_after)})
    async with db.sessionmaker()() as session, session.begin():
        found = (await session.execute(_FIND, {"client": name})).one_or_none()
    if found is None:
        return unknown
    ctx = TenantContext(found.tenant_id, client=found.id)
    async with tenant_transaction(db.sessionmaker(), ctx, app_settings(request)) as session:
        row = (await session.execute(_CLIENT, {"id": found.id})).one()
        right = compare_digest(row.secret_hash, sha256(secret.encode()).hexdigest())
        if not right or row.status != "active" or not await module_enabled(session, found.tenant_id, "M75"):
            return unknown
        held = [*row.scopes, *(ONEROSTER_SCOPES if set(row.scopes) >= ONEROSTER_RIGHTS else ())]
        if not set(form.get("scope", "").split()) <= set(held):
            return _failed(400, "invalid_scope")
        await record_audit(
            session,
            ctx,
            AuditInput(
                action="m75.apiClient.signedIn",
                actor_kind="api_client",
                actor_id=found.id,
                target_type="apiClient",
                target_id=found.id,
            ),
        )
    value = tokens.issue(signer_of(request), found.tenant_id, found.id, row.secret_hash, datetime.now(UTC))
    answer = {"access_token": value, "token_type": "Bearer", "expires_in": tokens.TOKEN_SECONDS}
    return JSONResponse({**answer, "scope": " ".join(held)}, headers={"Cache-Control": "no-store"})


@router.get("/openapi.json", include_in_schema=False)
async def description(request: Request) -> dict[str, Any]:
    """What an API client can read. It names paths and shapes only, nothing of any institution."""
    return public_document(request.app)
