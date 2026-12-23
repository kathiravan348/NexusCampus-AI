"""How an LTI tool signs in (M75, D293): it signs a short statement with its own private key; we check it with the
public keys at its registered address. No secret is shared, and each statement counts once."""

import re
from datetime import UTC, datetime
from typing import Any
from urllib.parse import parse_qsl

import httpx2
import jwt
from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from sqlalchemy import text

from nexus.core import db
from nexus.core.errors import ApiError
from nexus.core.request_context import app_settings
from nexus.core.tenancy import TenantContext, tenant_transaction
from nexus.core.vault import KeyDestroyed
from nexus.modules.m12.ratelimit import Limited, Window
from nexus.modules.m75 import lti, sender, tokens
from nexus.modules.m75.lti_models import LtiTool
from nexus.modules.m83.grant_auth import signer_of

router = APIRouter(prefix="/api/v1/lti", tags=["m75 lti"], include_in_schema=False)
TOKEN_SECONDS = 900
MAX_BODY = 20_000
_ASSERTION = "urn:ietf:params:oauth:client-assertion-type:jwt-bearer"
_FIND = text("SELECT id, tenant_id FROM nexus_lti_tool_tenant(:client)")
_TENANT = re.compile(r"[A-Za-z0-9_-]{1,128}")


@router.get("/tenants/{tenant_id}/jwks")
async def jwks(request: Request, tenant_id: str) -> dict[str, Any]:
    """The public keys that check what this institution signs. Public by nature."""
    if not _TENANT.fullmatch(tenant_id):
        raise lti.not_found()
    try:
        return await lti.public_jwks(request.app.state.vault, tenant_id)
    except (KeyDestroyed, ApiError):
        raise lti.not_found() from None


async def body_of(request: Request) -> bytes:
    body = b""
    async for part in request.stream():
        body += part
        if len(body) > MAX_BODY:
            raise ApiError(400, "invalid_request", "The request is too long.")
    return body


async def _tool_keys(url: str) -> jwt.PyJWKSet | None:
    async with httpx2.AsyncClient(timeout=sender.TIMEOUT, trust_env=False) as http:
        found = await sender.fetch_json(http, url)
    try:
        return jwt.PyJWKSet.from_dict(found) if isinstance(found, dict) else None
    except jwt.PyJWTError:
        return None


async def _check(request: Request, tool: LtiTool, assertion: str) -> bool:
    keys = await _tool_keys(tool.jwks_url)
    if keys is None:
        return False
    own = f"{app_settings(request).api_public_url.rstrip('/')}/api/v1/lti/token"
    try:
        kid = jwt.get_unverified_header(assertion).get("kid")
        key = next(key for key in keys.keys if key.key_id == kid and key.key_type == "RSA")
        claims = jwt.decode(
            assertion,
            key.key,
            algorithms=["RS256"],
            audience=own,
            issuer=tool.client_id,
            subject=tool.client_id,
            options={"require": ["exp", "iat", "jti", "sub", "aud", "iss"]},
        )
    except (jwt.PyJWTError, StopIteration, ValueError):
        return False
    if claims["exp"] > datetime.now(UTC).timestamp() + 600 or not 0 < len(str(claims["jti"])) <= 200:
        return False
    try:  # each signed request counts once
        once = (Window("jti", 1, 660),)
        await tokens.limiter_of(request).hit(once, f"{tool.id}|{claims['jti']}", "")
    except Limited:
        return False
    return True


def _failed(status: int, code: str) -> JSONResponse:
    return JSONResponse({"error": code}, status_code=status, headers={"Cache-Control": "no-store"})


@router.post("/token")
async def token(request: Request) -> JSONResponse:
    raw = await body_of(request)
    try:
        form = dict(parse_qsl(raw.decode(), max_num_fields=10))
        name = str(jwt.decode(form["client_assertion"], options={"verify_signature": False}).get("sub"))
    except (ValueError, KeyError, jwt.PyJWTError):
        return _failed(400, "invalid_request")
    if form.get("grant_type") != "client_credentials" or form.get("client_assertion_type") != _ASSERTION:
        return _failed(400, "invalid_request")
    if "\x00" in name or len(name) > 64:
        return _failed(401, "invalid_client")
    try:
        await tokens.limiter_of(request).hit((Window("lti", 60, 600),), name, "")
    except Limited:
        return _failed(429, "temporarily_unavailable")
    async with db.sessionmaker()() as session, session.begin():
        found = (await session.execute(_FIND, {"client": name})).one_or_none()
    if found is None:
        return _failed(401, "invalid_client")
    ctx = TenantContext(found.tenant_id, client=found.id)
    async with tenant_transaction(db.sessionmaker(), ctx, app_settings(request)) as session:
        tool = await lti.active_tool(session, found.tenant_id, found.id)
        if tool is not None:
            session.expunge(tool)
    if tool is None or not await _check(request, tool, form["client_assertion"]):
        return _failed(401, "invalid_client")
    asked = set(form.get("scope", "").split())
    given = [key for key, scope in lti.SCOPES.items() if scope in asked]
    if not given:
        return _failed(400, "invalid_scope")
    values = {"t": found.tenant_id, "o": tool.id, "s": "".join(given)}
    answer = {
        "access_token": lti.seal(signer_of(request), "nlt1", values, TOKEN_SECONDS),
        "token_type": "Bearer",
        "expires_in": TOKEN_SECONDS,
        "scope": " ".join(lti.SCOPES[key] for key in given),
    }
    return JSONResponse(answer, headers={"Cache-Control": "no-store"})
