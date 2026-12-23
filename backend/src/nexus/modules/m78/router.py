"""M78 reads (D243, D296): published content for readers; drafts only for people who edit or publish that site."""

from typing import Annotated, get_args

from fastapi import APIRouter, Depends, Query
from sqlalchemy import Select, or_, select

from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, Resource
from nexus.core.validation import is_locale
from nexus.modules.m01.models import Institution
from nexus.modules.m47.service import read_page
from nexus.modules.m78.models import PageDraft, Site, WebPage
from nexus.modules.m78.schemas import Decision, PageDraftOut, PageOut, PageStatus, SiteOut, SiteStatus
from nexus.modules.online import filter_value, not_found, read_any

READ, MANAGE, PUBLISH = "m78.website.read", "m78.website.manage", "m78.pages.publish"
router = APIRouter(prefix="/api/v1", tags=["m78"])
Reader = Annotated[Authorized, Depends(read_any("M78", READ, MANAGE, PUBLISH), scope="function")]
Editor = Annotated[Authorized, Depends(read_any("M78", MANAGE, PUBLISH), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]
SiteId = Annotated[str | None, Query(alias="siteId")]


async def institutions_of(auth: Authorized, *permissions: str) -> list[str]:
    """The institutions one of these rights covers as a whole: a website belongs to the institution, not to a campus."""
    rows = await auth.ctx.db.execute(select(Institution.id, Institution.group_id))
    return [
        row.id
        for row in rows
        if any(auth.grants.allows(code, Resource(group_id=row.group_id, institution_id=row.id)) for code in permissions)
    ]


def _edited(institutions: list[str]) -> Select[str]:
    return select(Site.id).where(Site.institution_id.in_(institutions))


async def _site(auth: Authorized, seen: Select[Site], value: str | None) -> str | None:
    """The site named in the query; one the viewer may not see is the same as none."""
    site_id = filter_value(value, "siteId")
    if site_id is not None and await auth.ctx.db.scalar(seen.where(Site.id == site_id)) is None:
        raise not_found()
    return site_id


async def _sites(auth: Authorized) -> tuple[Select[Site], list[str]]:
    edits = await institutions_of(auth, MANAGE, PUBLISH)
    return select(Site).where(or_(Site.status == "published", Site.institution_id.in_(edits))), edits


@router.get("/websites")
async def websites(auth: Reader, page: Paging, status: str | None = None) -> Page[SiteOut]:
    query, _ = await _sites(auth)
    if (wanted := filter_value(status, "status", get_args(SiteStatus))) is not None:
        query = query.where(Site.status == wanted)
    return await read_page(auth, query.order_by(Site.created_at, Site.id), SiteOut, page)


@router.get("/website-pages")
async def pages(
    auth: Reader, page: Paging, site_id: SiteId = None, status: str | None = None, locale: str | None = None
) -> Page[PageOut]:
    sites, edits = await _sites(auth)
    query = select(WebPage).where(
        WebPage.site_id.in_(sites.with_only_columns(Site.id)),
        or_(WebPage.status == "published", WebPage.site_id.in_(_edited(edits))),
    )
    if (row_id := await _site(auth, sites, site_id)) is not None:
        query = query.where(WebPage.site_id == row_id)
    if (wanted := filter_value(status, "status", get_args(PageStatus))) is not None:
        query = query.where(WebPage.status == wanted)
    known = (locale,) if locale is not None and is_locale(locale) else ()
    if (language := filter_value(locale, "locale", known)) is not None:
        query = query.where(WebPage.locale == language)
    order = (WebPage.site_id, WebPage.path, WebPage.locale, WebPage.version.desc(), WebPage.id)
    return await read_page(auth, query.order_by(*order), PageOut, page)


@router.get("/website-page-drafts")
async def drafts(auth: Editor, page: Paging, site_id: SiteId = None, decision: str | None = None) -> Page[PageDraftOut]:
    sites, edits = await _sites(auth)
    query = select(PageDraft).where(PageDraft.site_id.in_(_edited(edits)))
    if (row_id := await _site(auth, sites, site_id)) is not None:
        query = query.where(PageDraft.site_id == row_id)
    if (wanted := filter_value(decision, "decision", get_args(Decision))) is not None:
        query = query.where(PageDraft.decision == wanted)
    return await read_page(auth, query.order_by(PageDraft.created_at.desc(), PageDraft.id), PageDraftOut, page)
