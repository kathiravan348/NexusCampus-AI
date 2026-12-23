"""Sends one signed webhook (M75, D270, D292). Never into an internal network, never following to another address.

Signature (the open "Standard Webhooks" form): headers `Webhook-Id`, `Webhook-Timestamp` and `Webhook-Signature:
v1,<base64>`, an HMAC-SHA-256 over `<id>.<timestamp>.<body>` with the signing secret as it was shown.
"""

import asyncio
import base64
import hashlib
import hmac
import ipaddress
import json
import logging
import socket
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from contextvars import ContextVar
from dataclasses import dataclass
from datetime import datetime
from typing import Protocol
from urllib.parse import urlsplit, urlunsplit

import httpx2

TIMEOUT = 10.0
MAX_JSON = 100_000
#: Public to the letter, but they lead to other networks (IPv6 forms that carry an IPv4 address).
_CARRIERS = tuple(ipaddress.ip_network(n) for n in ("64:ff9b::/96", "64:ff9b:1::/48", "2002::/16", "2001::/32"))
_quiet: ContextVar[bool] = ContextVar("webhook_call", default=False)


def _unless_quiet(_: logging.LogRecord) -> bool:
    return not _quiet.get()


# The client library writes every address it calls to its log; an address of a receiver can carry a key.
for _name in ("httpx2", "httpcore2.connection", "httpcore2.http11"):
    logging.getLogger(_name).addFilter(_unless_quiet)


@dataclass(frozen=True)
class Answer:
    """`status` None = nothing answered (no address, no connection, too slow, not a safe address)."""

    status: int | None


class Resolver(Protocol):
    async def __call__(self, host: str) -> list[str]: ...


async def resolve(host: str) -> list[str]:
    found = await asyncio.get_running_loop().getaddrinfo(host, 443, type=socket.SOCK_STREAM)
    return list(dict.fromkeys(str(item[4][0]) for item in found))


def is_public(address: str) -> bool:
    try:
        ip = ipaddress.ip_address(address)
    except ValueError:
        return False
    if isinstance(ip, ipaddress.IPv6Address):
        if ip.ipv4_mapped is not None:
            return is_public(str(ip.ipv4_mapped))
        if ip.scope_id is not None or any(ip in network for network in _CARRIERS):
            return False
    return ip.is_global and not ip.is_multicast and not ip.is_reserved


def body_of(event: dict[str, object]) -> bytes:
    return json.dumps(event, ensure_ascii=False, separators=(",", ":"), sort_keys=True).encode()


def signed_headers(secret: str, event_id: str, body: bytes, now: datetime) -> dict[str, str]:
    at = str(int(now.timestamp()))
    digest = hmac.new(secret.encode(), f"{event_id}.{at}.".encode() + body, hashlib.sha256).digest()
    return {
        "Content-Type": "application/json",
        "User-Agent": "NexusCampus-Webhooks/1",
        "Webhook-Id": event_id,
        "Webhook-Timestamp": at,
        "Webhook-Signature": f"v1,{base64.b64encode(digest).decode()}",
    }


@asynccontextmanager
async def _call(
    http: httpx2.AsyncClient, method: str, url: str, headers: dict[str, str], body: bytes | None, find: Resolver
) -> AsyncIterator[httpx2.Response | None]:
    """Asks for the address once, checks it and calls exactly that one, so a name cannot change in between."""
    parts = urlsplit(url)
    host = parts.hostname or ""
    mark = _quiet.set(True)
    try:
        addresses = await find(host)
        if parts.scheme != "https" or not addresses or not all(is_public(item) for item in addresses):
            yield None
            return
        place = f"[{addresses[0]}]" if ":" in addresses[0] else addresses[0]
        async with http.stream(
            method,
            urlunsplit(("https", place, parts.path or "/", parts.query, "")),
            content=body,
            headers={**headers, "Host": host},
            extensions={"sni_hostname": host},  # the certificate must still be the one of the name
            follow_redirects=False,
        ) as response:
            yield response
    finally:
        _quiet.reset(mark)


async def send(
    http: httpx2.AsyncClient, url: str, headers: dict[str, str], body: bytes, find: Resolver = resolve
) -> Answer:
    try:
        async with asyncio.timeout(TIMEOUT), _call(http, "POST", url, headers, body, find) as response:
            return Answer(None if response is None else response.status_code)  # what comes back is never read
    except (OSError, TimeoutError, httpx2.HTTPError, UnicodeError):
        return Answer(None)


async def fetch_json(http: httpx2.AsyncClient, url: str, find: Resolver = resolve) -> object | None:
    """A small public JSON document of another service (its public keys); None when it cannot be had safely."""
    try:
        async with asyncio.timeout(TIMEOUT), _call(http, "GET", url, {}, None, find) as response:
            if response is None or response.status_code != 200:
                return None
            data = b""
            async for part in response.aiter_bytes():
                data += part
                if len(data) > MAX_JSON:
                    return None
            found: object = json.loads(data)
            return found
    except (OSError, TimeoutError, httpx2.HTTPError, ValueError):
        return None
