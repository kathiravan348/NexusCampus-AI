"""Authenticated M45 credential routes."""

from collections.abc import Callable, Coroutine
from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response
from fastapi.routing import APIRoute
from sqlalchemy.exc import SQLAlchemyError

from nexus.core.errors import ApiError
from nexus.core.idempotency import HEADER
from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.core.vault import Vault
from nexus.modules.m45 import service, writes
from nexus.modules.m45.schemas import CredentialTemplateOut, HiddenCredentialsOut, IssuedCredentialOut


class CredentialRoute(APIRoute):
    def get_route_handler(self) -> Callable[[Request], Coroutine[object, object, Response]]:
        handler = super().get_route_handler()
        if self.methods is None or "POST" not in self.methods:
            return handler

        async def handle(request: Request) -> Response:
            # M45 replays from tenant rows and keeps credential responses out of the shared cache.
            request.state.m45_request_key = request.headers.get(HEADER)
            scope = {
                **request.scope,
                "headers": [(name, value) for name, value in request.scope["headers"] if name != b"idempotency-key"],
            }
            try:
                response = await handler(Request(scope, receive=request.receive))
            except SQLAlchemyError:
                # SQL and driver errors can carry verification codes, signatures and user-supplied reasons.
                raise ApiError(500, "internal", "Could not save the credential.") from None
            response.headers["Cache-Control"] = "no-store"
            return response

        return handle


router = APIRouter(prefix="/api/v1", tags=["m45 credentials"], route_class=CredentialRoute)
Reader = Annotated[Authorized, Depends(require(service.READ, "M45"), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]


@router.get("/credential-templates")
async def templates(auth: Reader, page: Paging) -> Page[CredentialTemplateOut]:
    return await service.templates(auth, page)


@router.get("/issued-credentials")
async def issued(auth: Reader, page: Paging) -> Page[IssuedCredentialOut]:
    return await service.issued(auth, page)


@router.get("/issued-credentials/hidden")
async def hidden(auth: Reader) -> HiddenCredentialsOut:
    return await service.hidden(auth)


@router.get("/issued-credentials/{credential_id}")
async def detail(auth: Reader, credential_id: str) -> IssuedCredentialOut:
    return await service.detail(auth, credential_id)


@router.post("/issued-credentials", status_code=201, responses={200: {"model": IssuedCredentialOut}})
async def issue(auth: Reader, request: Request, response: Response) -> IssuedCredentialOut:
    w = await writes.writer(auth, "staff", request)
    vault: Vault = request.app.state.vault
    credential, created = await writes.issue(w, vault, await request.body())
    if not created:
        response.status_code = 200
    return credential


@router.post("/issued-credentials/{credential_id}/revoke")
async def revoke(auth: Reader, request: Request, credential_id: str) -> IssuedCredentialOut:
    w = await writes.writer(auth, "staff", request)
    return await writes.revoke(w, credential_id, await request.body())


@router.post("/issued-credentials/{credential_id}/share")
async def share(auth: Reader, request: Request, credential_id: str) -> HiddenCredentialsOut:
    w = await writes.writer(auth, "learner", request)
    return await writes.share(w, credential_id, await request.body())
