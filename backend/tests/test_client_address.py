"""The caller's address behind the installation's own proxies (NEX-710, D307)."""

import pytest
from starlette.applications import Starlette
from starlette.requests import Request

from nexus.core.client_address import client_address
from nexus.settings import Settings

FAMILY, SPOOFED, PROXY = "203.0.113.7", "198.51.100.1", "172.18.0.1"


def seen(proxies: int, *forwarded: str) -> str | None:
    app = Starlette()
    app.state.settings = Settings(trusted_proxies=proxies)
    headers = [(b"x-forwarded-for", value.encode()) for value in forwarded]
    return client_address(Request({"type": "http", "app": app, "headers": headers, "client": ("172.18.0.9", 5000)}))


def test_the_header_is_ignored_unless_the_installation_has_proxies() -> None:
    assert seen(0, FAMILY) == "172.18.0.9"


@pytest.mark.parametrize("forwarded", [(f"{FAMILY}, {PROXY}",), (FAMILY, PROXY), (f"{SPOOFED}, {FAMILY}, {PROXY}",)])
def test_only_what_our_own_proxies_added_counts(forwarded: tuple[str, ...]) -> None:
    assert seen(2, *forwarded) == FAMILY


def test_two_families_behind_one_proxy_are_two_callers() -> None:
    assert seen(1, "203.0.113.7") != seen(1, "203.0.113.8")


def test_missing_short_or_wrong_headers() -> None:
    assert seen(2) == "172.18.0.9"
    assert seen(2, FAMILY) == FAMILY
    assert seen(1, "unknown") == "172.18.0.9"
    assert seen(1, " 2001:DB8::1 ") == "2001:db8::1"
