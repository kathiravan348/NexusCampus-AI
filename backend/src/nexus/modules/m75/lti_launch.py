"""LTI 1.3 launch (M75, D293): a teacher or learner of a class opens a tool from NexusCampus.

`launch` sends the browser to the tool's login address; the tool sends it back to `authorize`, which answers with a page
that posts the signed identity to one of the tool's registered addresses. Only for people of that very class, and only
for the person who started it.
"""

import base64
import hashlib
import html
from datetime import UTC, datetime
from typing import Annotated, Any
from urllib.parse import urlencode, urlsplit

from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import HTMLResponse, RedirectResponse
from sqlalchemy import select

from nexus.core.audit import AuditInput, record_audit
from nexus.core.errors import ApiError
from nexus.core.permissions import Authorized, require
from nexus.core.request_context import app_settings
from nexus.modules.m15.models import Subject
from nexus.modules.m75 import lti
from nexus.modules.m75.lti_models import LtiTool
from nexus.modules.m75.models import Connection
from nexus.modules.m83.grant_auth import signer_of

router = APIRouter(prefix="/api/v1/lti", tags=["m75 lti"])
Person = Annotated[Authorized, Depends(require(None, "M75"), scope="function")]
STEP_SECONDS = 300
_SCRIPT = "document.forms[0].submit()"
_HASH = base64.b64encode(hashlib.sha256(_SCRIPT.encode()).digest()).decode()


def _forbidden() -> ApiError:
    return ApiError(403, "forbidden", "This tool is not open to you here.")


async def _member(auth: Authorized, tool: LtiTool, offering_id: str) -> lti.Member:
    offering = await lti.offering_of(auth.ctx.db, tool, offering_id)
    for member in await lti.members_of(auth.ctx.db, offering):
        if member.person_id == auth.ctx.person_id:
            return member
    raise _forbidden()


@router.get("/launch/{connection_id}/{offering_id}", include_in_schema=False)
async def launch(auth: Person, request: Request, connection_id: str, offering_id: str) -> RedirectResponse:
    db, tenant = auth.ctx.db, auth.ctx.tenant.tenant_id
    tool_id = await db.scalar(select(LtiTool.id).where(LtiTool.connection_id == connection_id))
    tool = await lti.active_tool(db, tenant, tool_id) if tool_id is not None else None
    if tool is None:
        raise lti.not_found()
    await _member(auth, tool, offering_id)
    hint = {"t": tenant, "o": tool.id, "c": offering_id, "u": auth.ctx.user_id}
    query = {
        "iss": app_settings(request).api_public_url.rstrip("/"),
        "login_hint": auth.ctx.person_id,
        "target_link_uri": tool.launch_url,
        "lti_message_hint": lti.seal(signer_of(request), "nlh1", hint, STEP_SECONDS),
        "client_id": tool.client_id,
        "lti_deployment_id": tool.connection_id,
    }
    joint = "&" if urlsplit(tool.login_url).query else "?"
    headers = {"Cache-Control": "no-store", "Referrer-Policy": "no-referrer"}
    return RedirectResponse(f"{tool.login_url}{joint}{urlencode(query)}", 302, headers)


async def _claims(auth: Authorized, tool: LtiTool, offering_id: str, issuer: str, nonce: str) -> dict[str, Any]:
    db = auth.ctx.db
    member = await _member(auth, tool, offering_id)
    offering = await lti.offering_of(db, tool, offering_id)
    subject = await db.get_one(Subject, offering.subject_id)
    service = await db.get_one(Connection, tool.connection_id)
    now = int(datetime.now(UTC).timestamp())
    base = f"{issuer}/api/v1/lti/contexts/{offering_id}"
    claims: dict[str, Any] = {
        "iss": issuer,
        "sub": member.person_id,
        "aud": tool.client_id,
        "iat": now,
        "exp": now + STEP_SECONDS,
        "nonce": nonce,
        f"{lti.CLAIM}message_type": "LtiResourceLinkRequest",
        f"{lti.CLAIM}version": "1.3.0",
        f"{lti.CLAIM}deployment_id": tool.connection_id,
        f"{lti.CLAIM}target_link_uri": tool.launch_url,
        f"{lti.CLAIM}resource_link": {"id": f"{tool.connection_id}:{offering_id}", "title": service.name},
        f"{lti.CLAIM}roles": [f"{lti.ROLE}{member.role}"],
        f"{lti.CLAIM}context": {
            "id": offering_id,
            "label": subject.code,
            "title": subject.name,
            "type": ["http://purl.imsglobal.org/vocab/lis/v2/course#CourseSection"],
        },
        f"{lti.AGS}claim/endpoint": {
            "scope": [lti.SCOPES[key] for key in ("l", "r", "s")],
            "lineitems": f"{base}/lineitems",
        },
        f"{lti.NRPS}claim/namesroleservice": {
            "context_memberships_url": f"{base}/memberships",
            "service_versions": ["2.0"],
        },
    }
    if tool.shares_names:
        claims["name"] = member.name
    return claims


def _posting(address: str, title: str, fields: dict[str, str]) -> HTMLResponse:
    """A page without a word of its own: it posts at once; without scripts a button with the tool's name does it."""
    inputs = "".join(
        f'<input type="hidden" name="{name}" value="{html.escape(value)}">' for name, value in fields.items()
    )
    name = html.escape(title)
    page = (
        f'<!doctype html><meta charset="utf-8"><title>{name}</title>'
        f'<form method="post" action="{html.escape(address)}">{inputs}'
        f'<noscript><button type="submit">{name}</button></noscript></form><script>{_SCRIPT}</script>'
    )
    parts = urlsplit(address)
    policy = (
        f"default-src 'none'; script-src 'sha256-{_HASH}'; form-action {parts.scheme}://{parts.netloc}; "
        "base-uri 'none'; frame-ancestors 'none'"
    )
    headers = {"Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "Content-Security-Policy": policy}
    return HTMLResponse(page, headers=headers)


@router.get("/authorize", include_in_schema=False)
async def authorize(
    auth: Person,
    request: Request,
    client_id: str,
    redirect_uri: str,
    login_hint: str,
    lti_message_hint: str,
    nonce: Annotated[str, Query(min_length=1, max_length=512)],
    response_type: str,
    scope: str,
    state: Annotated[str, Query(max_length=4096)] = "",
) -> HTMLResponse:
    hint = lti.unseal(signer_of(request), "nlh1", lti_message_hint)
    tenant = auth.ctx.tenant.tenant_id
    if (hint["t"], hint["u"], login_hint) != (tenant, auth.ctx.user_id, auth.ctx.person_id):
        raise _forbidden()
    tool = await lti.active_tool(auth.ctx.db, tenant, hint["o"])
    if tool is None or tool.client_id != client_id or redirect_uri not in tool.redirect_urls:
        raise _forbidden()  # never a redirect: an address that is not registered gets nothing
    if response_type != "id_token" or "openid" not in scope.split():
        raise ApiError(400, "invalid_request", "This is not an LTI 1.3 login.")
    issuer = app_settings(request).api_public_url.rstrip("/")
    claims = await _claims(auth, tool, hint["c"], issuer, nonce)
    token = await lti.id_token(request.app.state.vault, tenant, claims)
    await record_audit(
        auth.ctx.db,
        auth.ctx.tenant,
        AuditInput(
            action="m75.ltiTool.opened",
            actor_kind="user",
            actor_id=auth.ctx.user_id,
            target_type="ltiTool",
            target_id=tool.id,
        ),
    )
    return _posting(redirect_uri, claims[f"{lti.CLAIM}resource_link"]["title"], {"id_token": token, "state": state})
