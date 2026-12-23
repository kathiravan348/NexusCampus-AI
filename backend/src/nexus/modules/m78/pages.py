"""Rules for changing a web page (D273, D274): a published page never changes; its next version is a draft beside it."""

from collections.abc import Sequence
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import delete, func, select

from nexus.core.ids import new_id
from nexus.core.permissions import Resource
from nexus.modules.m01.models import Institution
from nexus.modules.m78.models import PageDraft, Site, WebPage
from nexus.modules.m78.schemas import Block
from nexus.modules.online import Writer, conflict, forbidden, invalid_field, own_row

FORM = "enquiry_form"


def now() -> datetime:
    value = datetime.now(UTC)
    return value.replace(microsecond=value.microsecond // 1000 * 1000)


def dumped(blocks: Sequence[Block]) -> list[dict[str, Any]]:
    return [block.model_dump(by_alias=True) for block in blocks]


async def may_change(writer: Writer, permission: str, site: Site) -> Site:
    """The right must cover the site's whole institution (D296); someone who holds it elsewhere is refused."""
    group_id = await writer.auth.ctx.db.scalar(
        select(Institution.group_id).where(Institution.id == site.institution_id)
    )
    if not writer.auth.grants.allows(permission, Resource(group_id=group_id, institution_id=site.institution_id)):
        raise forbidden()
    return site


async def own_site(writer: Writer, permission: str, site_id: str) -> Site:
    return await may_change(writer, permission, await own_row(writer.auth, Site, site_id))


async def own_page(writer: Writer, permission: str, page_id: str) -> tuple[WebPage, Site]:
    page = await own_row(writer.auth, WebPage, page_id)
    return page, await own_site(writer, permission, page.site_id)


async def page_at(writer: Writer, site_id: str, locale: str, path: str, status: str) -> WebPage | None:
    found: WebPage | None = await writer.auth.ctx.db.scalar(
        select(WebPage).where(
            WebPage.site_id == site_id, WebPage.locale == locale, WebPage.path == path, WebPage.status == status
        )
    )
    return found


async def next_version(writer: Writer, site_id: str, locale: str, path: str) -> int:
    stmt = select(func.max(WebPage.version)).where(
        WebPage.site_id == site_id, WebPage.locale == locale, WebPage.path == path
    )
    return (await writer.auth.ctx.db.scalar(stmt) or 0) + 1


async def new_page(writer: Writer, site: Site, place: tuple[str, str], values: dict[str, Any]) -> WebPage:
    """A new page at a free place: always a draft."""
    locale, path = place
    if locale not in site.locales:
        raise invalid_field("locale")
    for status in ("draft", "published"):
        if await page_at(writer, site.id, locale, path, status) is not None:
            raise conflict()
    page = WebPage(
        id=new_id("wpg"),
        tenant_id=site.tenant_id,
        site_id=site.id,
        locale=locale,
        path=path,
        status="draft",
        version=await next_version(writer, site.id, locale, path),
        updated_at=now(),
        **values,
    )
    writer.auth.ctx.db.add(page)
    return page


async def draft_for(writer: Writer, page: WebPage) -> WebPage:
    """The draft to change for a page: itself, the one beside it, or a copy with the next version number."""
    draft = page
    if page.status != "draft":
        beside = await page_at(writer, page.site_id, page.locale, page.path, "draft")
        if beside is None:
            beside = WebPage(
                id=new_id("wpg"),
                tenant_id=page.tenant_id,
                site_id=page.site_id,
                locale=page.locale,
                path=page.path,
                kind=page.kind,
                title=page.title,
                blocks=page.blocks,
                seo=page.seo,
                status="draft",
                version=await next_version(writer, page.site_id, page.locale, page.path),
            )
            writer.auth.ctx.db.add(beside)
        draft = beside
    # Always later than before, so a save written from the older state is noticed.
    before = page.updated_at if draft.updated_at is None else draft.updated_at
    draft.updated_at = max(now(), before + timedelta(milliseconds=1))
    return draft


def check_blocks(blocks: list[dict[str, Any]], before: list[dict[str, Any]]) -> None:
    """The form stays as it is, and a picture is one the page already has: no foreign form or file gets in."""
    files = {block["fileId"] for block in before if block["type"] == "image"}
    if any(block["type"] == "image" and block["fileId"] not in files for block in blocks):
        raise invalid_field("blocks")
    if [block for block in blocks if block["type"] == FORM] != [block for block in before if block["type"] == FORM]:
        raise invalid_field("blocks")


def merged(blocks: list[dict[str, Any]], proposed: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Known blocks are replaced, new ones added at the end; an AI text never brings or changes a form or picture."""
    known = {block["id"]: block for block in blocks}
    for block in proposed:
        old = known.get(block["id"])
        kinds = {block["type"], old["type"] if old else block["type"]}
        if block != old and kinds & {FORM, "image"}:
            raise conflict()
    replaced = {block["id"]: block for block in proposed}
    result = [replaced.get(block["id"], block) for block in blocks]
    result += [block for block in proposed if block["id"] not in known]
    if len(result) > 100:
        raise conflict()
    return result


async def accepted(writer: Writer, site: Site, draft: PageDraft, path: str | None) -> WebPage:
    """The draft page that accepting an AI suggestion makes or changes; nothing is published."""
    if draft.page_id is None:
        if path is None:
            raise invalid_field("path")
        seo = draft.proposed_seo
        title = draft.proposed_title or (seo and seo["title"])
        if not title:
            raise conflict()
        short = {"title": _cut(title, 70), "description": _cut(title, 160), "canonicalUrl": None, "noIndex": False}
        values = {
            "kind": "standard",
            "title": title,
            "blocks": merged([], draft.proposed_blocks),
            "seo": seo or short,
        }
        return await new_page(writer, site, (draft.locale, path), values)
    page = await writer.auth.ctx.db.scalar(
        select(WebPage).where(WebPage.id == draft.page_id, WebPage.site_id == draft.site_id)
    )
    if page is None:
        raise conflict()
    changed = await draft_for(writer, page)
    changed.title = draft.proposed_title or changed.title
    changed.blocks = merged(changed.blocks, draft.proposed_blocks)
    changed.seo = draft.proposed_seo or changed.seo
    return changed


def _cut(text: str, limit: int) -> str:
    """At most `limit` UTF-16 units, as the contract counts, and never half a character."""
    return text.encode("utf-16-le")[: limit * 2].decode("utf-16-le", "ignore").strip()


async def throw_away(writer: Writer, page: WebPage) -> None:
    await writer.auth.ctx.db.execute(delete(WebPage).where(WebPage.id == page.id))
