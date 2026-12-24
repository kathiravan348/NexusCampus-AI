"""What devices on the campus talk to (D301): the app itself, through this server.

With the internet everything goes straight on to the main server, and the answers the L3 screens need are kept. Without
it, those answers come from the copies of the same person, and changes on the L3 list are held until the line is back.
Nobody can sign in without the internet, and nothing else is answered.
"""

import asyncio
import json
import re
import secrets
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any
from urllib.parse import parse_qsl

import httpx2
from starlette.applications import Starlette
from starlette.background import BackgroundTask
from starlette.requests import Request
from starlette.responses import JSONResponse, Response, StreamingResponse
from starlette.routing import Route

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER, SESSION_COOKIE
from nexus.edge import readers
from nexus.edge.link import HUB, MARK, ONLINE_ONLY, Link, items_in
from nexus.edge.store import SHARED, Held, Person, moment
from nexus.modules.m79.travel import API, Change, change_of, read_of
from nexus.modules.m80.messages import PATH as DEVICE_PATH

MAX_CHANGE = 68 * 1024
MAX_COPY = 8 * 1024 * 1024
HOP = frozenset(
    [
        "connection",
        "keep-alive",
        "proxy-authenticate",
        "proxy-authorization",
        "te",
        "trailer",
        "transfer-encoding",
        "upgrade",
        "content-length",
        "content-encoding",
        "date",
    ]
)
KEEP_HEADERS = frozenset(
    [
        "content-type",
        "cache-control",
        "content-security-policy",
        "x-frame-options",
        "x-content-type-options",
        "referrer-policy",
        "service-worker-allowed",
    ]
)
#: Not part of the app's own files.
NOT_FILES = ("/api/", "/site/", "/own-site/", "/nexus-files", "/.well-known/")
_KEY = re.compile(r"[\x21-\x7e]{1,200}")


def _no_line() -> Response:
    body = {"error": {"code": "internal", "message": "This needs the internet. The campus server cannot reach it."}}
    return JSONResponse(body, 503, {MARK: "offline", "Cache-Control": "no-store"})


class Proxy:
    def __init__(self, link: Link) -> None:
        self.link, self.store = link, link.store

    async def __call__(self, request: Request) -> Response:
        path = request.scope["raw_path"].decode("ascii", "replace").partition("?")[0]
        if MARK in request.headers or path.startswith(HUB):
            return JSONResponse({"error": {"code": "not_found", "message": "Not found."}}, 404)
        target = path + (f"?{request.url.query}" if request.url.query else "")
        inner = path.removeprefix(API) if path.startswith(API + "/") else None
        change = change_of(request.method, inner) if inner is not None and not request.url.query else None
        from_device = request.method == "POST" and path == DEVICE_PATH
        body = await self._small_body(request) if change or from_device else None
        if self.link.up:
            answer = await self._pass_on(request, target, body)
            if answer is not None:
                return answer
        if change and inner is not None and body is not None and ONLINE_ONLY not in request.headers:
            return self._hold(request, inner, body, change)
        if from_device and body is not None:
            return readers.hold(self.store, body, MARK) or _no_line()
        if inner == "/auth/logout" and request.method == "POST":
            return self._sign_out(request)
        if request.method in ("GET", "HEAD"):
            return self._from_copy(request, inner, path, request.url.query)
        return _no_line()

    async def _small_body(self, request: Request) -> bytes:
        parts = bytearray()
        async for part in request.stream():
            parts += part
            if len(parts) > MAX_CHANGE:
                raise ValueError("too large")
        return bytes(parts)

    async def _pass_on(self, request: Request, target: str, body: bytes | None) -> Response | None:
        """The main server's own answer; None when there is no line to it."""
        headers = [(k, v) for k, v in request.headers.items() if k not in HOP and not k.startswith("x-forwarded-")]
        came_from = request.client.host if request.client else ""
        headers += [("X-Forwarded-For", came_from), ("X-Forwarded-Proto", request.url.scheme), (MARK, "device")]
        content: Any = body
        if body is None and request.method not in ("GET", "HEAD"):
            content = request.stream()
        if "content-length" in request.headers and request.method not in ("GET", "HEAD"):
            headers.append(("Content-Length", request.headers["content-length"]))
        outgoing = self.link.http.build_request(request.method, target, headers=headers, content=content)
        try:
            answer = await self.link.http.send(outgoing, stream=True, follow_redirects=False)
        except httpx2.TransportError:
            self.link.lost()
            return None
        if answer.status_code in (502, 504) or (answer.status_code == 503 and "json" not in _type(answer)):
            await answer.aclose()  # the main server's own proxy, not the app
            self.link.lost()
            return None
        kept = await self._keep(request, target, answer)
        response = (
            Response(kept, answer.status_code)
            if kept is not None
            else StreamingResponse(answer.aiter_bytes(), answer.status_code, background=BackgroundTask(answer.aclose))
        )
        response.raw_headers = [(k.lower(), v) for k, v in answer.headers.raw if k.lower().decode() not in HOP] + (
            [(b"content-length", str(len(kept)).encode())] if kept is not None else []
        )
        return response

    async def _keep(self, request: Request, target: str, answer: httpx2.Response) -> bytes | None:
        """Keeps what the L3 screens need; returns the content when it had to be read for that."""
        path, _, query = target.partition("?")
        cookie = request.cookies.get(SESSION_COOKIE)
        if answer.status_code == 401 and path.startswith(API) and cookie:
            if (person := self.store.person(cookie)) is not None:
                self.store.forget(person.cookie_id)  # signed out, or ended from somewhere else
            return None
        if (
            request.method != "GET"
            or answer.status_code != 200
            or "no-store" in answer.headers.get("cache-control", "")
        ):
            return None
        headers = {k: v for k, v in answer.headers.items() if k in KEEP_HEADERS}
        if path.startswith(API + "/"):
            inner = path.removeprefix(API)
            module = read_of(inner)
            if module is None or not cookie or "json" not in _type(answer):
                return None
            person = self.store.person(cookie) or await self.link.pass_for(cookie)
            content = await answer.aread()
            if person is not None and len(content) <= MAX_COPY:
                place = inner + (f"?{query}" if query else "")
                self.store.keep(person.owner, place, module, headers, content, items_in(content))
            return content
        if query or path.startswith(NOT_FILES) or "set-cookie" in answer.headers:
            return None
        content = await answer.aread()
        if len(content) <= MAX_COPY:
            self.store.keep(SHARED, path, "", headers, content)
        return content

    # Without the internet.
    def _from_copy(self, request: Request, inner: str | None, path: str, query: str) -> Response:
        if inner is None:
            page = "text/html" in request.headers.get("accept", "")
            copy = self.store.copy(SHARED, path)
            if copy is None and page and not path.startswith(NOT_FILES):
                copy = self.store.copy(SHARED, "/index.html") or self.store.copy(SHARED, "/")
            return _no_line() if copy is None else Response(copy.content, 200, copy.headers)
        cookie = request.cookies.get(SESSION_COOKIE, "")
        person = self.store.person(cookie)
        copy = self.store.copy(person.owner, inner + (f"?{query}" if query else "")) if person else None
        if person is None or copy is None:
            return _no_line()
        content = self._with_held(person, inner, query, copy.content)
        answer = Response(content, 200, {**copy.headers, MARK: "copy", f"{MARK}-At": copy.at})
        answer.headers["Cache-Control"] = "no-store"
        if inner == "/me":  # the browser would drop its cookies after half a day; here the pass decides
            csrf = request.cookies.get(CSRF_COOKIE) or secrets.token_urlsafe(24)
            for name, value, hidden in ((SESSION_COOKIE, cookie, True), (CSRF_COOKIE, csrf, False)):
                answer.set_cookie(name, value, max_age=7 * 86_400, secure=True, httponly=hidden, samesite="lax")
        return answer

    def _with_held(self, person: Person, inner: str, query: str, content: bytes) -> bytes:
        """Adds held entries to a list, so a second gate sees what the first one recorded.

        Another person's entry is added only where the reader's own copy already shows the same campus, trip or event.
        """
        change = change_of("POST", inner)
        if change is None or change.place is None:
            return content
        page = json.loads(content)
        wanted = {k: v for k, v in parse_qsl(query) if k not in ("page", "pageSize")}
        if not isinstance(page, dict) or dict(parse_qsl(query)).get("page", "1") != "1":
            return content
        seen = {row.get(change.place) for row in page["items"]}
        new = [
            {
                **held.body,
                "id": f"held-{held.id[:32]}",
                "tenantId": person.tenant_id,
                "recordedByStaffProfileId": by,
            }
            for held in reversed(self.store.held())
            if held.path == inner
            and (by := held.staff_profile_id) is not None
            and (held.owner == person.owner or held.body.get(change.place) in seen)
            and all(held.body.get(k) == v for k, v in wanted.items())
        ]
        page["items"] = new + page["items"]
        page["total"] = page["total"] + len(new)
        return json.dumps(page, ensure_ascii=False).encode()

    def _hold(self, request: Request, inner: str, body: bytes, change: Change) -> Response:
        person = self.store.person(request.cookies.get(SESSION_COOKIE, ""))
        csrf, key = request.cookies.get(CSRF_COOKIE, ""), request.headers.get("idempotency-key", "")
        if person is None or not _KEY.fullmatch(key):
            return _no_line()
        if not csrf or not secrets.compare_digest(csrf.encode(), request.headers.get(CSRF_HEADER, "").encode()):
            return JSONResponse({"error": {"code": "forbidden", "message": "Reload the page and try again."}}, 403)
        try:
            values = json.loads(body)
        except ValueError:
            values = None
        if not isinstance(values, dict):
            return JSONResponse({"error": {"code": "invalid_request", "message": "The request is not valid."}}, 422)
        device = request.headers.get("x-device-id") or values.get("deviceId")
        row_id = self.store.name("held", person.owner, inner, key)
        device_id = device if isinstance(device, str) and 0 < len(device) <= 128 else None
        self.store.hold(
            Held(row_id, person.owner, person.secret, person.staff_profile_id, inner, key, device_id, moment(), values),
            change.priority,
        )
        return JSONResponse({"held": True}, 202, {MARK: "held", "Cache-Control": "no-store"})

    def _sign_out(self, request: Request) -> Response:
        """Ends the sign-in here at once. The main server ends its own by itself, long before the line is back."""
        if (person := self.store.person(request.cookies.get(SESSION_COOKIE, ""))) is not None:
            self.store.forget(person.cookie_id)
        answer = JSONResponse({"logoutUrl": None}, 200, {MARK: "copy"})
        answer.delete_cookie(SESSION_COOKIE, secure=True, httponly=True, samesite="lax")
        answer.delete_cookie(CSRF_COOKIE, secure=True, samesite="lax")
        return answer


def _type(answer: httpx2.Response) -> str:
    return str(answer.headers.get("content-type", ""))


def make_app(link: Link, *, background: bool = True) -> Starlette:
    proxy = Proxy(link)

    async def handle(request: Request) -> Response:
        try:
            return await proxy(request)
        except ValueError:
            return JSONResponse({"error": {"code": "invalid_request", "message": "The request is not valid."}}, 413)

    async def healthz(_: Request) -> Response:
        return JSONResponse({"line": link.up, "waiting": link.store.count()[0]})

    @asynccontextmanager
    async def lifespan(_: Starlette) -> AsyncIterator[None]:
        task = asyncio.create_task(link.run()) if background else None
        yield
        if task is not None:
            task.cancel()

    methods = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]
    routes = [Route("/edge/healthz", healthz), Route("/{path:path}", handle, methods=methods)]
    return Starlette(routes=routes, lifespan=lifespan)
