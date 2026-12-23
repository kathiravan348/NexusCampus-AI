"""Running an extension (M76, D295): outside code in a closed frame.

The code runs in a frame without an origin of its own: no cookies, no storage, no network, no other page. It can only
ask the page around it, and that page reads from the API with `X-Nexus-Extension`, which **narrows** the rights of the
person at the screen (`core/permissions`). The address holds a short-lived signed token, as the frame sends no cookie.
"""

import base64
import hashlib
from collections import OrderedDict
from datetime import UTC, datetime, timedelta
from typing import Annotated
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, Request
from fastapi.responses import HTMLResponse, Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from nexus.commands import load_public_keys
from nexus.core import db
from nexus.core.entitlements import module_enabled
from nexus.core.errors import ApiError
from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.core.request_context import app_settings
from nexus.core.schemas import Contract
from nexus.core.tenancy import TenantContext, tenant_transaction
from nexus.modules.m47.service import read_page
from nexus.modules.m75.lti import seal, unseal
from nexus.modules.m76.models import Extension, Install, PackageFile, Version
from nexus.modules.m76.package import RESERVED, TYPES, BadPackage, Package, open_package, signature_valid
from nexus.modules.m83.grant_auth import signer_of
from nexus.modules.online import not_found, own_row

router = APIRouter(prefix="/api/v1", tags=["m76"])
Person = Annotated[Authorized, Depends(require("m76.marketplace.read", "M76", people_only=True), scope="function")]
FRAME_SECONDS = 3600
_PLACE = "/api/v1/extension-frames"
#: Checked packages of this process; the key holds the digest and signature, so a changed row is checked anew.
_checked: OrderedDict[tuple[str, ...], Package] = OrderedDict()
_KEEP = 8

#: Between the extension and our page. It passes messages on and does nothing else.
_RELAY = """
const inner = document.querySelector("iframe");
addEventListener("message", (event) => {
  if (event.source === inner.contentWindow) parent.postMessage(event.data, location.origin);
  else if (event.source === parent && event.origin === location.origin)
    inner.contentWindow.postMessage(event.data, "*");
});
"""
_STYLE = "html,body,iframe{margin:0;border:0;width:100%;height:100%;display:block}"
#: Added to every page of an extension. It offers `await nexus.get("/tenant")` and `await nexus.context()`.
SDK = b"""(() => {
  // Browsers have no policy yet that closes these, and they could carry data out.
  for (const name of Object.getOwnPropertyNames(window)) if (/RTC|WebTransport/.test(name)) delete window[name];
  const waiting = new Map();
  let last = 0;
  addEventListener("message", (event) => {
    const { nexus, id, data, error } = event.data ?? {};
    if (event.source !== parent || nexus !== 1 || !waiting.has(id)) return;
    const [resolve, reject] = waiting.get(id);
    waiting.delete(id);
    if (error) reject(Object.assign(new Error(error.code), error));
    else resolve(data);
  });
  const ask = (message) =>
    new Promise((resolve, reject) => {
      const id = ++last;
      waiting.set(id, [resolve, reject]);
      parent.postMessage({ nexus: 1, id, ...message }, "*");
    });
  window.nexus = Object.freeze({
    get: (path, query = {}) => ask({ type: "get", path, query }),
    context: () => ask({ type: "context" }),
  });
})();
"""


class ExtensionFrameOut(Contract):
    url: str
    expires_at: datetime


class InstalledExtensionOut(Contract):
    """What everyone who may see the marketplace may know of an install: that it can be opened."""

    id: str
    extension_id: str


def _sha(text: str) -> str:
    return f"'sha256-{base64.b64encode(hashlib.sha256(text.encode()).digest()).decode()}'"


async def _running(session: AsyncSession, install_id: str) -> tuple[Install, Version, Extension] | None:
    """An installed extension that was not withdrawn: withdrawing one stops it everywhere."""
    stmt = select(Install, Version, Extension).join(Version, Version.id == Install.version_id)
    found = await session.execute(
        stmt.join(Extension, Extension.id == Version.extension_id).where(
            Install.id == install_id, Install.status == "installed", Extension.status != "withdrawn"
        )
    )
    row = found.one_or_none()
    return None if row is None else (row[0], row[1], row[2])


async def _package(request: Request, session: AsyncSession, version: Version, extension: Extension) -> Package | None:
    signature = version.signature
    trusted = load_public_keys(app_settings(request).extension_public_keys)
    if not signature_valid(signature, trusted, extension.slug, version.version, version.sha256):
        return None
    key = (version.id, version.sha256, signature["keyId"], signature["value"])
    if key not in _checked:
        content = await session.scalar(select(PackageFile.content).where(PackageFile.version_id == version.id))
        if content is None:
            return None
        try:
            package = open_package(content)
        except BadPackage:
            return None
        if package.sha256 != version.sha256:
            return None
        _checked[key] = package
        while len(_checked) > _KEEP:
            _checked.popitem(last=False)
    _checked.move_to_end(key)
    return _checked[key]


@router.get("/installed-extensions")
async def installed(auth: Person, page: Annotated[PageQuery, Depends(page_query)]) -> Page[InstalledExtensionOut]:
    query = (
        select(Install)
        .join(Extension, Extension.id == Install.extension_id)
        .where(Install.status == "installed", Extension.status != "withdrawn", Extension.kind == "module")
        .order_by(Install.id)
    )
    return await read_page(auth, query, InstalledExtensionOut, page)


@router.get("/extension-installs/{row_id}/frame")
async def frame_address(auth: Person, request: Request, row_id: str) -> ExtensionFrameOut:
    """Where the page finds the extension, for an hour. 409 when it is not installed, withdrawn or not genuine."""
    row = await own_row(auth, Install, row_id)
    found = await _running(auth.ctx.db, row.id)
    if found is None or await _package(request, auth.ctx.db, found[1], found[2]) is None:
        raise ApiError(409, "conflict", "This extension cannot be opened.")
    token = seal(signer_of(request), "nxf1", {"t": row.tenant_id, "i": row.id}, FRAME_SECONDS)
    until = datetime.now(UTC).replace(microsecond=0) + timedelta(seconds=FRAME_SECONDS)
    return ExtensionFrameOut(url=f"{_PLACE}/{token}/", expires_at=until)


def _headers(policy: str) -> dict[str, str]:
    return {
        "Cache-Control": "no-store",
        "Content-Security-Policy": f"{policy}; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "SAMEORIGIN",
    }


def _own(request: Request, token: str) -> str:
    """This token's addresses, as the browser sees them (the app's own origin)."""
    parts = urlsplit(app_settings(request).app_public_url)
    return f"{parts.scheme}://{parts.netloc}{_PLACE}/{token}/app/"


@router.get("/extension-frames/{token}/", include_in_schema=False)
async def frame(request: Request, token: str) -> HTMLResponse:
    """Our own page around the extension. Its policy keeps the inner frame at the extension's own addresses, so the code
    cannot carry anything away by going to another page."""
    unseal(signer_of(request), "nxf1", token)
    page = (
        f'<!doctype html><meta charset="utf-8"><style>{_STYLE}</style>'
        f'<iframe sandbox="allow-scripts" src="app/index.html"></iframe><script>{_RELAY}</script>'
    )
    policy = (
        f"default-src 'none'; script-src {_sha(_RELAY)}; style-src {_sha(_STYLE)}; frame-src {_own(request, token)}"
    )
    return HTMLResponse(page, headers=_headers(policy))


@router.get("/extension-frames/{token}/app/{path:path}", include_in_schema=False)
async def frame_file(request: Request, token: str, path: str) -> Response:
    claims = unseal(signer_of(request), "nxf1", token)
    name = f"app/{path}"
    content: bytes | None = SDK
    if name != RESERVED:
        ctx = TenantContext(claims["t"])
        async with tenant_transaction(db.sessionmaker(), ctx, app_settings(request)) as session:
            found = (
                await _running(session, claims["i"]) if await module_enabled(session, ctx.tenant_id, "M76") else None
            )
            package = None if found is None else await _package(request, session, found[1], found[2])
        content = None if package is None else package.files.get(name)
    if content is None:
        raise not_found()
    own = _own(request, token)
    kind = path.rsplit(".", 1)[-1]
    if kind == "html":  # the platform's script runs first in every page, so the package cannot come before it
        content = f'<!doctype html><script src="{_PLACE}/{token}/{RESERVED}"></script>'.encode() + content
    scripts = own if kind == "html" else "'none'"  # an SVG opened as a page runs nothing
    policy = (
        f"sandbox allow-scripts; default-src 'none'; script-src {scripts}; style-src {own} 'unsafe-inline'; "
        f"img-src {own} data:; font-src {own}; connect-src 'none'"
    )
    return Response(content, media_type=TYPES[kind], headers=_headers(policy))
