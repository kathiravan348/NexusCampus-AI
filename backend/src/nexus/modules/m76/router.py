"""M76 reads (D242): the catalogue shows what is offered and passed its review, and what the tenant itself installed."""

from typing import Annotated, get_args

from fastapi import APIRouter, Depends, Query
from sqlalchemy import Select, and_, or_, select

from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized
from nexus.modules.m47.service import read_page
from nexus.modules.m76.models import Extension, Install, Review, Version
from nexus.modules.m76.schemas import (
    ExtensionInstallOut,
    ExtensionKind,
    ExtensionOut,
    ExtensionReviewOut,
    ExtensionVersionOut,
    InstallStatus,
)
from nexus.modules.online import filter_value, not_found, read_any

READ, INSTALL, APPROVE = "m76.marketplace.read", "m76.extensions.install", "m76.extensions.approve"
router = APIRouter(prefix="/api/v1", tags=["m76"])
Catalogue = Annotated[Authorized, Depends(read_any("M76", READ, INSTALL, APPROVE), scope="function")]
Installs = Annotated[Authorized, Depends(read_any("M76", INSTALL, APPROVE), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]

PASSED = select(Review.version_id).where(Review.status == "approved")


def _extensions() -> Select[Extension]:
    # Row security limits the installs to the tenant's own.
    return select(Extension).where(or_(Extension.status == "listed", Extension.id.in_(select(Install.extension_id))))


def _versions() -> Select[Version]:
    listed = select(Extension.id).where(Extension.status == "listed")
    own = select(Install.extension_id)
    return select(Version).where(
        or_(
            and_(or_(Version.extension_id.in_(listed), Version.extension_id.in_(own)), Version.id.in_(PASSED)),
            Version.id.in_(select(Install.version_id)),
        )
    )


@router.get("/marketplace-extensions")
async def extensions(auth: Catalogue, page: Paging, kind: str | None = None) -> Page[ExtensionOut]:
    query = _extensions().order_by(Extension.name, Extension.id)
    if (wanted := filter_value(kind, "kind", get_args(ExtensionKind))) is not None:
        query = query.where(Extension.kind == wanted)
    return await read_page(auth, query, ExtensionOut, page)


@router.get("/extension-versions")
async def versions(
    auth: Catalogue, page: Paging, extension_id: Annotated[str | None, Query(alias="extensionId")] = None
) -> Page[ExtensionVersionOut]:
    query = _versions().order_by(Version.published_at.desc(), Version.id)
    if (row_id := filter_value(extension_id, "extensionId")) is not None:
        # One the viewer may not see is the same as none.
        if await auth.ctx.db.scalar(_extensions().where(Extension.id == row_id)) is None:
            raise not_found()
        query = query.where(Version.extension_id == row_id)
    return await read_page(auth, query, ExtensionVersionOut, page)


@router.get("/extension-reviews")
async def reviews(
    auth: Installs, page: Paging, version_id: Annotated[str | None, Query(alias="versionId")] = None
) -> Page[ExtensionReviewOut]:
    seen = _versions().with_only_columns(Version.id)
    query = select(Review).where(Review.version_id.in_(seen)).order_by(Review.decided_at.desc(), Review.id)
    if (row_id := filter_value(version_id, "versionId")) is not None:
        if await auth.ctx.db.scalar(_versions().where(Version.id == row_id)) is None:
            raise not_found()
        query = query.where(Review.version_id == row_id)
    return await read_page(auth, query, ExtensionReviewOut, page)


@router.get("/extension-installs")
async def installs(auth: Installs, page: Paging, status: str | None = None) -> Page[ExtensionInstallOut]:
    query = select(Install).order_by(Install.created_at.desc(), Install.id)
    if (wanted := filter_value(status, "status", get_args(InstallStatus))) is not None:
        query = query.where(Install.status == wanted)
    return await read_page(auth, query, ExtensionInstallOut, page)
