"""The campus server's line to the main server (D301): sends what waited, renews copies, reports its health."""

import asyncio
import json
import logging
import os
import shutil
from datetime import datetime, timedelta
from pathlib import Path
from time import monotonic
from typing import Any

import httpx2

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER, SESSION_COOKIE
from nexus.edge import readers
from nexus.edge.store import Held, Person, Store, moment
from nexus.modules.m79.travel import API, read_of
from nexus.modules.m80.messages import PATH as DEVICE_PATH

log = logging.getLogger("nexus.edge")
HUB = f"{API}/edge-hub"
EVERY = 60.0
REFRESH_EVERY = 15 * 60.0
AT_ONCE = 20
LOW_DISK = 10.0
#: Tells the main server's proxy, and another campus server, where a request came from; stops a request from circling.
MARK = "X-Nexus-Edge"
#: A device sends this with a change that needs an answer of the main server: it is never held here.
ONLINE_ONLY = "X-Nexus-Online-Only"


class Unreachable(Exception):
    """No answer that came from the app itself."""


class Ended(Exception):
    """The main server does not know this server any more, or has retired or refused it."""


def items_in(content: bytes) -> int:
    try:
        body = json.loads(content)
    except ValueError:
        return 0
    rows = body.get("items") if isinstance(body, dict) else body
    return len(rows) if isinstance(rows, list) else 1


class Link:
    def __init__(self, store: Store, http: httpx2.AsyncClient, folder: Path, version: str) -> None:
        self.store, self.http, self._folder, self._version = store, http, folder, version
        self._down_until = 0.0
        self._refreshed = float("-inf")
        self._failing = False
        self.wake = asyncio.Event()
        self._asking = asyncio.Lock()
        self._no_pass: dict[str, float] = {}

    @property
    def up(self) -> bool:
        return monotonic() >= self._down_until

    def lost(self) -> None:
        """Devices are answered from the copies at once for a while, instead of each waiting for a timeout."""
        self._down_until = monotonic() + 10

    async def _call(self, method: str, path: str, body: object = None, **headers: str) -> httpx2.Response:
        secret = self.store.fact("secret")
        if secret is None:
            raise Ended
        try:
            answer = await self.http.request(
                method, HUB + path, json=body, headers={"Authorization": f"Edge {secret}", MARK: "sync", **headers}
            )
        except httpx2.TransportError as error:
            self.lost()
            raise Unreachable from error
        if answer.status_code >= 500 or answer.status_code in (423, 429):
            raise Unreachable
        self._down_until = 0.0
        return answer

    async def state(self) -> str:
        answer = await self._call("GET", "/state")
        if answer.status_code == 401:
            raise Ended
        if answer.status_code != 200:
            raise Unreachable
        state = str(answer.json()["state"])
        if state in ("refused", "retired"):
            raise Ended
        return state

    async def pass_for(self, cookie: str) -> Person | None:
        """Someone signed in through this server: asks for a pass with their own session. Once per sign-in: a screen
        opens with many requests at the same time."""
        name = self.store.name("cookie", cookie)
        async with self._asking:
            if (known := self.store.person(cookie)) is not None:
                return known
            if self._no_pass.get(name, 0.0) > monotonic():
                return None
            person = await self._ask_for_pass(cookie)
            if person is None:
                self._no_pass = {k: v for k, v in self._no_pass.items() if v > monotonic()} | {name: monotonic() + 60}
            return person

    async def _ask_for_pass(self, cookie: str) -> Person | None:
        try:
            answer = await self._call(
                "POST",
                "/passes",
                None,
                Cookie=f"{SESSION_COOKIE}={cookie}; {CSRF_COOKIE}=edge",
                **{CSRF_HEADER: "edge"},
            )
        except (Unreachable, Ended):
            return None
        if answer.status_code != 201:
            return None
        made = answer.json()
        return self.store.add_person(cookie, made, moment_of(made["expiresAt"]))

    async def _forward(self, secret: str, items: list[dict[str, Any]]) -> dict[str, Any]:
        answer = await self._call("POST", "/forward", {"secret": secret, "items": items})
        if answer.status_code != 200:
            raise Unreachable
        found: dict[str, Any] = answer.json()
        return found

    async def send_waiting(self) -> None:
        """Emergencies and gates first, then in the order they were made. One that must wait stays."""
        waiting = self.store.held()
        stuck = False
        while waiting:
            first = waiting[0]
            batch: list[Held] = []
            while waiting and waiting[0].secret == first.secret and len(batch) < AT_ONCE:
                batch.append(waiting.pop(0))
            found = await self._forward(first.secret, [item_of(held) for held in batch])
            if not found["items"]:
                raise Unreachable  # an unknown pass: kept here until someone looks, never thrown away
            for held, result in zip(batch, found["items"], strict=True):
                if result["outcome"] == "later":
                    stuck = True  # one that cannot be taken now never holds up the others
                else:
                    self.store.sent(held.id)
        if stuck:
            raise Unreachable

    async def send_messages(self) -> None:
        """What door readers said while the internet was away, word for word."""
        while found := self.store.messages():
            for row_id, token in found:
                try:
                    answer = await self.http.post(DEVICE_PATH, json={"message": token}, headers={MARK: "sync"})
                except httpx2.TransportError as error:
                    self.lost()
                    raise Unreachable from error
                if not readers.settled(answer.status_code, answer.content):
                    raise Unreachable  # busy or down: the rest waits for the next round
                self.store.message_sent(row_id)

    async def learn_readers(self) -> None:
        answer = await self._call("GET", "/readers")
        if answer.status_code == 200:
            readers.remember(self.store, answer.json())

    async def refresh(self) -> None:
        for person in self.store.people():
            copies = [copy for copy in self.store.copies(person.owner) if read_of(copy.path.partition("?")[0])]
            for start in range(0, len(copies), AT_ONCE):
                part = copies[start : start + AT_ONCE]
                found = await self._forward(person.secret, [{"method": "GET", "path": copy.path} for copy in part])
                if not found["alive"]:
                    self.store.forget(person.cookie_id)
                    break
                for copy, result in zip(part, found["items"], strict=True):
                    if result["outcome"] == "refused":
                        self.store.drop_copy(person.owner, copy.path)
                    elif result["outcome"] == "done":
                        content = json.dumps(result["body"], ensure_ascii=False).encode()
                        module = read_of(copy.path.partition("?")[0]) or ""
                        self.store.keep(person.owner, copy.path, module, copy.headers, content, items_in(content))
        self.store.tidy()

    def health(self) -> dict[str, Any]:
        waiting, oldest = self.store.count()
        disk = shutil.disk_usage(self._folder)
        free = round(100 * disk.free / disk.total, 2)
        load = getattr(os, "getloadavg", lambda: (0.0,))()[0]
        issues = ["m79.health.issue.diskLow"] if free < LOW_DISK else []
        if self._failing:
            issues.append("m79.health.issue.syncFailing")
        return {
            "softwareVersion": self._version,
            "cpuPercent": min(100.0, round(100 * load / (os.cpu_count() or 1), 2)),
            "diskFreePercent": free,
            "outboxPending": waiting,
            "oldestPendingAt": oldest,
            "lastSyncAt": self.store.fact("synced"),
            "syncState": "failing" if self._failing else "behind" if waiting else "in_sync",
            "issueKeys": issues,
            "servedModules": [
                {"moduleId": module, "referenceDataSyncedAt": at, "referenceDataItems": items}
                for module, at, items in self.store.served()
            ],
        }

    async def once(self) -> bool:
        """One round. False: not let in yet, or no line. Raises `Ended` when this server is over."""
        try:
            if await self.state() != "joined":
                return False
            try:
                await self.send_waiting()
                await self.send_messages()
                self._failing = False
                self.store.set_fact("synced", moment())
            except Unreachable:
                self._failing = True
            await self.learn_readers()
            if monotonic() - self._refreshed >= REFRESH_EVERY:
                await self.refresh()
                self._refreshed = monotonic()
            await self._call("POST", "/report", self.health())
        except Unreachable:
            return False
        return not self._failing

    async def run(self) -> None:
        while True:
            try:
                await self.once()
            except Ended:
                log.warning("this server was retired or never let in: everything it kept is deleted")
                self.store.wipe()
                return
            except Exception:
                log.exception("sync round failed")
            self.wake.clear()
            try:
                await asyncio.wait_for(self.wake.wait(), EVERY)
            except TimeoutError:
                continue


def moment_of(value: str) -> str:
    """A minute early, so a copy is never shown after the main server ended the pass."""
    return moment(datetime.fromisoformat(value) - timedelta(minutes=1))


def item_of(held: Held) -> dict[str, Any]:
    return {
        "method": "POST",
        "path": held.path,
        "key": held.key,
        "deviceId": held.device_id,
        "capturedAt": held.at,
        "body": held.body,
    }
