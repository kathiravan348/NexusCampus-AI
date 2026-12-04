"""Every exported mock request has a matching Campus API operation (NEX-300)."""

import json
import re
from pathlib import Path
from typing import TypedDict

from nexus.main import create_app

API_PREFIX = "/api/v1"
MOCK_ONLY: dict[tuple[str, str, str], str] = {}  # (module, method, mock path) -> reason


class MockRoute(TypedDict):
    module: str
    method: str
    path: str


def _template(path: str) -> str:
    return re.sub(r"\{[^{}]+\}", "{}", path)


def test_mock_routes_match_campus_api() -> None:
    routes: list[MockRoute] = json.loads(Path(__file__).with_name("mock_routes.json").read_text(encoding="utf-8"))
    assert routes, "The mock route export is empty"

    # OpenAPI expands the app's included routers without entering its database and cache lifespan.
    paths: dict[str, dict[str, object]] = create_app().openapi()["paths"]
    backend = {(method.upper(), _template(path)) for path, operations in paths.items() for method in operations}
    missing = {
        (row["module"], row["method"], row["path"])
        for row in routes
        if (row["method"], _template(API_PREFIX + row["path"])) not in backend
    }

    assert not (stale := MOCK_ONLY.keys() - missing), f"Stale mock-only routes: {sorted(stale)}"
    assert not (unmatched := missing - MOCK_ONLY.keys()), f"Missing Campus API routes: {sorted(unmatched)}"
