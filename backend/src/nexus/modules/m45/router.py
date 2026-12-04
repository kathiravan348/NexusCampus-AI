"""Authenticated M45 credential reads."""

from typing import Annotated

from fastapi import APIRouter, Depends

from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m45 import service
from nexus.modules.m45.schemas import CredentialTemplateOut, HiddenCredentialsOut, IssuedCredentialOut

router = APIRouter(prefix="/api/v1", tags=["m45 credentials"])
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
