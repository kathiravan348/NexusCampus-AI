"""Authenticated M45 credential routes."""

from collections.abc import Callable, Coroutine
from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response
from fastapi.routing import APIRoute
from sqlalchemy.exc import SQLAlchemyError

from nexus.core.errors import ApiError
from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.core.vault import Vault
from nexus.modules.m45 import service, writes
from nexus.modules.m45.schemas import CredentialTemplateOut, HiddenCredentialsOut, IssuedCredentialOut


class CredentialWriteRoute(APIRoute):
    def get_route_handler(self) -> Callable[[Request], Coroutine[object, object, Response]]:
        handler = super().get_route_handler()

        async def handle(request: Request) -> Response:
            try:
                response = await handler(request)
            except SQLAlchemyError:
                # SQL and driver errors can carry verification codes, signatures and user-supplied reasons.
                raise ApiError(500, "internal", "Could not save the credential.") from None
            response.headers["Cache-Control"] = "no-store"
            return response

        return handle


router = APIRouter(prefix="/api/v1", tags=["m45 credentials"])
write_router = APIRouter(route_class=CredentialWriteRoute)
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


@write_router.post("/issued-credentials", status_code=201, responses={200: {"model": IssuedCredentialOut}})
async def issue(auth: Reader, request: Request, response: Response) -> IssuedCredentialOut:
    w = await writes.writer(auth, "staff", request.url.path, request.headers.get("Idempotency-Key"))
    vault: Vault = request.app.state.vault
    credential, created = await writes.issue(w, vault, await request.body())
    if not created:
        response.status_code = 200
    return credential


@write_router.post("/issued-credentials/{credential_id}/revoke")
async def revoke(auth: Reader, request: Request, credential_id: str) -> IssuedCredentialOut:
    w = await writes.writer(auth, "staff", request.url.path, request.headers.get("Idempotency-Key"))
    return await writes.revoke(w, credential_id, await request.body())


@write_router.post("/issued-credentials/{credential_id}/share")
async def share(auth: Reader, request: Request, credential_id: str) -> HiddenCredentialsOut:
    w = await writes.writer(auth, "learner", request.url.path, request.headers.get("Idempotency-Key"))
    return await writes.share(w, credential_id, await request.body())


router.include_router(write_router)
