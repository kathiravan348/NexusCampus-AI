"""M78 websites for visitors (NEX-697, D297): plain pages made on the server, without sign-in, cookies or scripts.

`/site/<site id>/…` is on the app's own address; `/own-site/…` answers for a proved name of a school and is reached only
through the web server's second port. Whatever may not be shown looks like a page that does not exist.
"""

from collections.abc import AsyncIterator, Mapping, Sequence
from contextlib import asynccontextmanager
from dataclasses import dataclass, replace
from typing import Any
from urllib.parse import parse_qsl
from xml.sax.saxutils import escape as xml

from fastapi import APIRouter, Request, Response
from fastapi.responses import HTMLResponse, PlainTextResponse, RedirectResponse
from pydantic import ValidationError
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from nexus.core import db
from nexus.core.entitlements import module_enabled
from nexus.core.errors import ApiError
from nexus.core.request_context import app_settings
from nexus.core.tenancy import TenantContext, tenant_transaction
from nexus.modules.m01.models import Institution
from nexus.modules.m03.service import merge_themes, tenant_layers
from nexus.modules.m12.models import EnquiryForm
from nexus.modules.m12.public import enquiry_options, store_enquiry
from nexus.modules.m12.ratelimit import POST_LIMITS, Limited, client_ip, limiter_of
from nexus.modules.m12.schemas import PublicEnquiryIn
from nexus.modules.m78 import render
from nexus.modules.m78.models import Site, WebPage

router = APIRouter(tags=["m78 public website"], include_in_schema=False)
MAX_FORM = 20_000
_FIELDS = ("learnerName", "contactName", "contactPhone", "contactEmail", "programId", "campusId")
_WRONG = {
    "learnerName": "m12.add.invalidName",
    "contactName": "m12.add.invalidName",
    "contactPhone": "m12.add.invalidPhone",
    "contactEmail": "m12.add.invalidEmail",
    "consent": "m12.public.consentRequired",
}
NAMES = {
    "ar": "العربية", "as": "অসমীয়া", "bn": "বাংলা", "de": "Deutsch", "en": "English", "es": "Español", "fr": "Français",
    "gu": "ગુજરાતી", "hi": "हिन्दी", "id": "Bahasa Indonesia", "kn": "ಕನ್ನಡ", "ml": "മലയാളം", "mr": "मराठी",
    "ms": "Bahasa Melayu", "ne": "नेपाली", "or": "ଓଡ଼ିଆ", "pa": "ਪੰਜਾਬੀ", "pt": "Português", "si": "සිංහල", "ta": "தமிழ்",
    "te": "తెలుగు", "ur": "اردو", "zh": "中文",
}  # fmt: skip


class NoPage(Exception): ...  # there is nothing to show here


@dataclass(frozen=True)
class Visit:
    session: AsyncSession
    tenant: TenantContext
    site: Site
    institution: Institution
    #: What stands before a path of the site: nothing on the school's own name.
    base: str
    origin: str

    def prefix(self, locale: str) -> str:
        return self.base if locale == self.site.default_locale else f"{self.base}/{locale}"

    def href(self, locale: str, path: str) -> str:
        return self.prefix(locale) + path

    def place(self, path: str) -> tuple[str, str]:
        """The language and the path of the page; the main language has no prefix."""
        first, _, rest = path.partition("/")
        if first in self.site.locales and first != self.site.default_locale:
            return first, "/" + rest.rstrip("/")
        return self.site.default_locale, "/" + path.rstrip("/")


@asynccontextmanager
async def _visit(request: Request, site_id: str | None, *, write: bool = False) -> AsyncIterator[Visit]:
    host = "" if site_id is not None else request.headers.get("host", "").split(":")[0].lower()
    if "\x00" in request.scope["path"] or len(site_id or host) > 253:
        raise NoPage
    async with db.sessionmaker()() as session, session.begin():
        find = text("SELECT site_id, tenant_id FROM nexus_public_site(:id, :host)")
        found = (await session.execute(find, {"id": site_id, "host": host or None})).one_or_none()
    if found is None:
        raise NoPage
    settings, tenant = app_settings(request), TenantContext(found.tenant_id)
    try:
        async with tenant_transaction(db.sessionmaker(), tenant, settings, write=write) as session:
            site = await session.get(Site, found.site_id)
            institution = await session.get(Institution, site.institution_id) if site is not None else None
            if (
                site is None
                or institution is None
                or institution.status == "suspended"
                or not await module_enabled(session, tenant.tenant_id, "M78")
            ):
                raise NoPage
            own = site.custom_domain if site.domain_verified_at is not None else None
            origin = f"https://{own}" if own else f"{settings.app_public_url.rstrip('/')}/site/{site.id}"
            yield Visit(session, tenant, site, institution, "" if site_id is None else f"/site/{site.id}", origin)
    except ApiError as exc:
        # Region, frozen tenant or any refusal of the tenant itself looks the same as no page.
        if exc.code in {"unauthorized", "tenant_frozen"} or exc.status == 503:
            raise NoPage from None
        raise


def _html(view: render.View, status: int = 200, *, keep: bool = False) -> Response:
    html, policy = render.page(view)
    headers = {
        "Cache-Control": "public, max-age=60" if keep else "no-store",
        "Content-Security-Policy": policy,
        "Referrer-Policy": "strict-origin-when-cross-origin",
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
    }
    return HTMLResponse(html, status, headers)


def _nothing(request: Request) -> Response:
    wanted = [part.split(";")[0].strip() for part in request.headers.get("accept-language", "")[:200].split(",")]
    locale = next((code for code in wanted if code.split("-")[0].lower() in render.TEXTS and code.isascii()), "en")
    title, body = (render.say(locale, f"m78.public.{key}") for key in ("notFoundTitle", "notFoundBody"))
    blocks = [{"type": "text", "markdown": body}]
    return _html(render.View(locale, title, "#content", title, blocks, merge_themes([])[0]), 404)


def _language(locale: str, among: Sequence[str]) -> str:
    base = locale.split("-")[0].lower()
    twins = sum(other.split("-")[0].lower() == base for other in among) > 1
    return NAMES.get(base, locale) + (f" ({locale})" if twins and base in NAMES else "")


async def _form(visit: Visit, page: WebPage) -> render.EnquiryForm | None:
    """The institution's own form, whatever the block names; none while admissions are switched off."""
    if page.kind != "admissions_landing" or not await module_enabled(visit.session, visit.tenant.tenant_id, "M12"):
        return None
    programs, campuses = await enquiry_options(visit.session, visit.institution.id)
    return render.EnquiryForm([(row.id, row.name) for row in programs], [(row.id, row.name) for row in campuses])


async def _view(visit: Visit, locale: str, path: str) -> tuple[render.View, WebPage]:
    live = select(WebPage).where(WebPage.site_id == visit.site.id, WebPage.status == "published")
    page = await visit.session.scalar(live.where(WebPage.locale == locale, WebPage.path == path))
    if page is None:
        raise NoPage
    columns = (WebPage.locale, WebPage.path, WebPage.title, WebPage.kind, WebPage.published_at)
    rows = (await visit.session.execute(live.with_only_columns(*columns).order_by(WebPage.path))).all()
    menu = [
        render.Link(row.title, visit.href(locale, row.path), current=row.path == path)
        for row in rows
        if row.locale == locale and row.kind != "news" and row.path.count("/") == 1
    ]
    news = [row for row in rows if row.locale == locale and row.kind == "news"] if path == "/" else []
    news.sort(key=lambda row: row.published_at, reverse=True)
    same = [row.locale for row in rows if row.path == path and row.locale in visit.site.locales]
    group, chosen = visit.institution.group_id, visit.site.theme_id
    layers = [
        layer
        for layer in await tenant_layers(visit.session)
        if layer.scope.kind == "platform" or layer.scope.target_id == group or layer.id == chosen
    ]
    canonical = page.seo["canonicalUrl"] or visit.origin + visit.href(locale, path).removeprefix(visit.base)
    view = render.View(
        locale=locale,
        institution=visit.institution.name,
        home=visit.href(locale, "/"),
        title=page.title,
        blocks=page.blocks,
        theme=merge_themes(layers)[0],
        seo=page.seo,
        canonical=canonical,
        alternates=[
            (code, visit.origin + visit.href(code, path).removeprefix(visit.base)) for code in same if len(same) > 1
        ],
        menu=menu,
        languages=[
            render.Link(_language(code, visit.site.locales), visit.href(code, path), code)
            for code in same
            if code != locale
        ],
        news=[render.Link(row.title, visit.href(locale, row.path)) for row in news[:10]],
        form=await _form(visit, page),
        prefix=visit.prefix(locale),
    )
    return view, page


async def _show(request: Request, site_id: str | None, path: str) -> Response:
    try:
        async with _visit(request, site_id) as visit:
            if path == "sitemap.xml":
                return await _sitemap(visit)
            if path == "robots.txt" and site_id is None:
                return PlainTextResponse(f"User-agent: *\nAllow: /\nSitemap: {visit.origin}/sitemap.xml\n")
            view, page = await _view(visit, *visit.place(path))
            if view.form is not None and request.query_params.get("sent") == "1":
                view = replace(view, form=replace(view.form, sent=True))
            return _html(view, keep=page.kind != "admissions_landing")
    except NoPage:
        return _nothing(request)


async def _sitemap(visit: Visit) -> Response:
    stmt = select(WebPage.locale, WebPage.path, WebPage.published_at).where(
        WebPage.site_id == visit.site.id, WebPage.status == "published", WebPage.seo["noIndex"].as_boolean().is_(False)
    )
    rows = await visit.session.execute(stmt.order_by(WebPage.locale, WebPage.path))
    urls = "".join(
        f"<url><loc>{xml(visit.origin + visit.href(row.locale, row.path).removeprefix(visit.base))}</loc>"
        f"<lastmod>{row.published_at:%Y-%m-%d}</lastmod></url>"
        for row in rows
    )
    body = (
        '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
        f"{urls}</urlset>"
    )
    return Response(body, media_type="application/xml", headers={"Cache-Control": "public, max-age=60"})


async def _sent_fields(request: Request) -> dict[str, str]:
    body = b""
    async for part in request.stream():
        body += part
        if len(body) > MAX_FORM:
            return {}
    try:
        return dict(parse_qsl(body.decode(), keep_blank_values=True, max_num_fields=20))
    except ValueError:
        return {}


def _checked(sent: Mapping[str, str]) -> tuple[PublicEnquiryIn | None, dict[str, str]]:
    values: dict[str, Any] = {name: sent.get(name, "").strip() or None for name in _FIELDS}
    if values["contactPhone"]:
        values["contactPhone"] = values["contactPhone"].translate(dict.fromkeys(map(ord, " .()-")))
    unreachable = values["contactPhone"] is None and values["contactEmail"] is None
    errors = {"contactPhone": "m12.add.contactRequired"} if unreachable else {}
    try:
        data = PublicEnquiryIn.model_validate({**values, "consent": sent.get("consent") == "yes", "website": ""})
    except ValidationError as exc:
        names = [str(issue["loc"][0]) if issue["loc"] else "" for issue in exc.errors(include_input=False)]
        return None, {name: _WRONG.get(name, "m12.public.submitFailed") for name in names} | errors
    return data, errors


async def _enquire(request: Request, site_id: str | None, path: str) -> Response:
    """An admissions enquiry from a page without a script; the same limits and rules as the app's own public form."""
    sent = await _sent_fields(request)
    try:
        async with _visit(request, site_id, write=True) as visit:
            view, page = await _view(visit, *visit.place(path))
            form = view.form
            if form is None:
                raise NoPage
            there = f"{visit.href(page.locale, page.path)}?sent=1#enquiry"
            own = select(EnquiryForm.id).where(EnquiryForm.institution_id == visit.institution.id)
            form_id = await visit.session.scalar(own) or visit.site.id
            form = replace(form, values={name: sent.get(name, "")[:300] for name in _FIELDS})
            try:
                await limiter_of(request).hit(POST_LIMITS, client_ip(request), form_id)
            except Limited as exc:
                answer = _html(replace(view, form=replace(form, errors={"": "m78.public.tooMany"})), 429)
                answer.headers["Retry-After"] = str(exc.retry_after)
                return answer
            if sent.get("website"):
                return RedirectResponse(there, 303)  # a robot filled the trap: nothing is stored
            data, errors = _checked(sent)
            offered = {None, *(key for key, _ in (*form.programs, *form.campuses))}
            if data is not None and not {data.program_id, data.campus_id} <= offered:
                errors = {"": "m12.public.submitFailed"}
            if data is None or errors:
                return _html(replace(view, form=replace(form, errors=errors)), 422)
            await store_enquiry(visit.session, visit.tenant, visit.institution.id, data)
            return RedirectResponse(there, 303)
    except NoPage:
        return _nothing(request)


@router.get("/site/{site_id}/{path:path}")
async def show(request: Request, site_id: str, path: str) -> Response:
    return await _show(request, site_id, path)


@router.post("/site/{site_id}/{path:path}")
async def enquire(request: Request, site_id: str, path: str) -> Response:
    return await _enquire(request, site_id, path)


@router.get("/own-site/{path:path}")
async def show_own(request: Request, path: str) -> Response:
    return await _show(request, None, path)


@router.post("/own-site/{path:path}")
async def enquire_own(request: Request, path: str) -> Response:
    return await _enquire(request, None, path)
