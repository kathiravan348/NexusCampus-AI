"""M78 writing pages, publishing, the site's state and name, and decisions on AI drafts (D273, D274, D296)."""

from secrets import token_hex
from typing import Annotated

from fastapi import APIRouter, Depends, Request
from sqlalchemy import select, text

from nexus.core.ids import new_id
from nexus.modules.m12.models import EnquiryForm
from nexus.modules.m78 import pages
from nexus.modules.m78.models import PageDraft, Site, WebPage
from nexus.modules.m78.router import MANAGE, PUBLISH
from nexus.modules.m78.schemas import (
    DraftDecisionIn,
    PageChangeIn,
    PageCreateIn,
    PageDraftOut,
    PageOut,
    SiteDomainIn,
    SiteOut,
    SiteStatusIn,
)
from nexus.modules.online import Writer, conflict, online_writer, out, own_row, parse

router = APIRouter(prefix="/api/v1", tags=["m78"])
Manager = Annotated[Writer, Depends(online_writer("M78", MANAGE), scope="function")]
Publisher = Annotated[Writer, Depends(online_writer("M78", PUBLISH), scope="function")]
STATE = ("status", "publishedAt", "publishedByStaffProfileId")


async def _saved(writer: Writer, page: WebPage, *fields: str) -> PageOut:
    await writer.auth.ctx.db.flush()
    await writer.audit("websitePage", page.id, *fields)
    return out(PageOut, page)


@router.post("/websites/{row_id}/status")
async def set_status(writer: Publisher, request: Request, row_id: str) -> SiteOut:
    """Online only with a published start page in the main language."""
    site = await pages.own_site(writer, PUBLISH, row_id)
    online = parse(SiteStatusIn, await request.body()).status == "published"
    start = await pages.page_at(writer, site.id, site.default_locale, "/", "published")
    if online == (site.status == "published") or (online and start is None):
        raise conflict()
    site.status, site.published_at = ("published", pages.now()) if online else ("offline", None)
    await writer.audit("website", site.id, "status", "publishedAt")
    return out(SiteOut, site)


@router.patch("/websites/{row_id}/domain")
async def set_domain(writer: Manager, request: Request, row_id: str) -> SiteOut:
    """The name works once its owner's proof was checked; a new name always needs a new proof."""
    site = await pages.own_site(writer, MANAGE, row_id)
    domain = parse(SiteDomainIn, await request.body()).custom_domain
    if domain is not None:
        taken = text("SELECT nexus_website_domain_taken(:domain, :site)")
        if await writer.auth.ctx.db.scalar(taken, {"domain": domain, "site": site.id}):
            raise conflict()
    if domain != site.custom_domain:
        site.custom_domain, site.domain_verified_at = domain, None
    await writer.audit("website", site.id, "customDomain")
    return out(SiteOut, site)


async def _own_form(writer: Writer, site: Site) -> str:
    """The institution's public enquiry form; it gets one with its first admissions page."""
    db = writer.auth.ctx.db
    form = await db.scalar(select(EnquiryForm.id).where(EnquiryForm.institution_id == site.institution_id))
    if form is None:
        form = f"pef-{token_hex(16)}"  # whoever knows the id can send an enquiry, so it cannot be guessed
        db.add(EnquiryForm(id=form, tenant_id=site.tenant_id, institution_id=site.institution_id))
        await db.flush()
        await writer.audit("enquiryForm", form, "created")
    return form


@router.post("/website-pages", status_code=201)
async def create(writer: Manager, request: Request) -> PageOut:
    body = parse(PageCreateIn, await request.body())
    site = await pages.own_site(writer, MANAGE, body.site_id)
    blocks = pages.dumped(body.blocks)
    pages.check_blocks(blocks, [])
    if body.kind == "admissions_landing":
        # The form is the institution's own, put there by the server.
        if len(blocks) >= 100:
            raise conflict()
        form = await _own_form(writer, site)
        blocks.append({"id": new_id("wbl"), "type": pages.FORM, "enquiryFormId": form})
    values = {"kind": body.kind, "title": body.title, "blocks": blocks, "seo": body.seo.model_dump(by_alias=True)}
    page = await pages.new_page(writer, site, (body.locale, body.path), values)
    return await _saved(writer, page, "locale", "kind", "path", "title", "blocks", "seo", "status")


@router.patch("/website-pages/{row_id}")
async def change(writer: Manager, request: Request, row_id: str) -> PageOut:
    """Changes the draft, or makes one from a page that has none. 409 when somebody saved in between."""
    page, _ = await pages.own_page(writer, MANAGE, row_id)
    body = parse(PageChangeIn, await request.body())
    beside = await pages.page_at(writer, page.site_id, page.locale, page.path, "draft")
    if page.updated_at != body.updated_at or (beside is not None and beside.id != page.id):
        raise conflict()
    blocks = pages.dumped(body.blocks)
    pages.check_blocks(blocks, page.blocks)
    draft = await pages.draft_for(writer, page)
    draft.title, draft.blocks, draft.seo = body.title, blocks, body.seo.model_dump(by_alias=True)
    return await _saved(
        writer, draft, "title", "blocks", "seo", *(() if draft.id == page.id else ("status", "version"))
    )


@router.delete("/website-pages/{row_id}")
async def discard(writer: Manager, row_id: str) -> PageOut:
    page, _ = await pages.own_page(writer, MANAGE, row_id)
    if page.status != "draft":
        raise conflict()
    answer = out(PageOut, page)
    await writer.audit("websitePage", page.id, "deleted")
    await pages.throw_away(writer, page)
    return answer


@router.post("/website-pages/{row_id}/publish")
async def publish(writer: Publisher, row_id: str) -> PageOut:
    """The draft takes the place of the published page, which is archived, in one step."""
    page, _ = await pages.own_page(writer, PUBLISH, row_id)
    if page.status != "draft":
        raise conflict()
    before = await pages.page_at(writer, page.site_id, page.locale, page.path, "published")
    if before is not None:
        _archive(before)
        await writer.auth.ctx.db.flush()  # its place must be free first
    page.status, page.published_at, page.updated_at = "published", pages.now(), pages.now()
    page.published_by_staff_profile_id = writer.staff_id
    return await _saved(writer, page, *STATE)


def _archive(page: WebPage) -> None:
    page.status, page.published_at, page.published_by_staff_profile_id = "archived", None, None
    page.updated_at = pages.now()


@router.post("/website-pages/{row_id}/archive")
async def archive(writer: Publisher, row_id: str) -> PageOut:
    """An online site keeps its start page; take the site offline first."""
    page, site = await pages.own_page(writer, PUBLISH, row_id)
    start = page.path == "/" and page.locale == site.default_locale
    if page.status != "published" or (start and site.status == "published"):
        raise conflict()
    _archive(page)
    return await _saved(writer, page, *STATE)


@router.post("/website-page-drafts/{row_id}/decision")
async def decide(writer: Manager, request: Request, row_id: str) -> PageDraftOut:
    row = await own_row(writer.auth, PageDraft, row_id)
    site = await pages.own_site(writer, MANAGE, row.site_id)
    body = parse(DraftDecisionIn, await request.body())
    if row.decision != "pending":
        raise conflict()
    fields = ["decision", "decidedByStaffProfileId", "decidedAt"]
    if body.decision == "accepted":
        page = await pages.accepted(writer, site, row, body.path)
        await writer.auth.ctx.db.flush()
        row.page_id = page.id
        fields.append("pageId")
    row.decision, row.decided_by_staff_profile_id, row.decided_at = body.decision, writer.staff_id, pages.now()
    await writer.audit("websitePageDraft", row.id, *fields)
    return out(PageDraftOut, row)
