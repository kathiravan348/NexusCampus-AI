"""Rate-limited public credential verification (D81, D121)."""

import re

from fastapi import APIRouter, Request, Response
from fastapi.routing import APIRoute
from opentelemetry.trace import get_current_span
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from starlette.types import Receive, Scope, Send

from nexus.core import db
from nexus.core.errors import ApiError, ApiErrorDetail, error_response
from nexus.core.redis import init_redis
from nexus.modules.m12.ratelimit import GET_LIMITS, Limited, Limiter, ValkeyLimiter, client_ip
from nexus.modules.m45 import service
from nexus.modules.m45.models import VERIFICATION_CODE
from nexus.modules.m45.schemas import CredentialVerificationOut

_CODE = re.compile(VERIFICATION_CODE, re.ASCII)
_REDACTED_PATH = "/api/v1/credential-verifications/{code}"
_NOT_FOUND = CredentialVerificationOut(
    verification_code="UNKNOWN",
    result="not_found",
    kind=None,
    credential_name=None,
    institution_name=None,
    issued_on=None,
    expires_on=None,
)


class VerificationRoute(APIRoute):
    async def handle(self, scope: Scope, receive: Receive, send: Send) -> None:
        # The router has already extracted the path parameter. Access logs use the request scope at response time.
        scope["path"] = _REDACTED_PATH
        scope["raw_path"] = _REDACTED_PATH.encode("ascii")
        scope["query_string"] = b""
        span = get_current_span()
        for attribute in ("http.target", "http.url", "url.path", "url.full"):
            span.set_attribute(attribute, _REDACTED_PATH)
        span.set_attribute("url.query", "")
        await super().handle(scope, receive, send)


router = APIRouter(prefix="/api/v1", tags=["m45 public verification"], route_class=VerificationRoute)


def _limiter(request: Request) -> Limiter:
    installed: Limiter | None = getattr(request.app.state, "credential_verification_limiter", None)
    if installed is not None:
        return installed
    return ValkeyLimiter(init_redis(request.app.state.settings), namespace="m45:pub")


async def _lookup(code: str) -> CredentialVerificationOut:
    if len(code) > 16 or _CODE.fullmatch(code) is None:
        return _NOT_FOUND
    try:
        async with db.sessionmaker()() as session, session.begin():
            result = await session.execute(
                text(
                    "SELECT verification_code, result, kind, credential_name, institution_name, issued_on, expires_on "
                    "FROM nexus_public_credential_verification(:code, :now)"
                ),
                {"code": code, "now": service._now()},
            )
            row = result.mappings().one_or_none()
    except SQLAlchemyError:
        # Driver errors can carry bound parameters. Keep the verification code out of error logs.
        raise ApiError(500, "internal", "Could not check the credential.") from None
    return CredentialVerificationOut.model_validate(row) if row is not None else _NOT_FOUND


@router.get("/credential-verifications/{code:path}", response_model=CredentialVerificationOut)
async def verify(code: str, request: Request) -> CredentialVerificationOut | Response:
    try:
        await _limiter(request).hit(GET_LIMITS, client_ip(request), "")
    except Limited as exc:
        response = error_response(
            request,
            429,
            "rate_limited",
            "Too many requests. Please try again later.",
            [ApiErrorDetail(path="", message="Too many requests")],
        )
        response.headers["Retry-After"] = str(exc.retry_after)
        return response
    return await _lookup(code)
