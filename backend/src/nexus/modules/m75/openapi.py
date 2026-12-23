"""The public API description (M75, E-7, D291): version 1, only what an API client can reach."""

import re
from collections.abc import Iterator
from typing import Any

from fastapi import FastAPI
from fastapi.dependencies.models import Dependant
from fastapi.routing import APIRoute

from nexus.core.permissions import client_rights_of

VERSION = "1"
PREFIX = "/api/v1"
_REF = "#/components/schemas/"


def rights_of(dependant: Dependant) -> tuple[str, ...]:
    """The rights that open a route to a client: each on its own is enough. None = the route is closed."""
    for part in dependant.dependencies:
        if found := client_rights_of(part.call) or rights_of(part):
            return found
    return ()


def _routes(app: FastAPI) -> Iterator[APIRoute]:
    pending = list(app.router.routes)
    while pending:
        route = pending.pop()
        if isinstance(route, APIRoute):
            yield route
        elif inner := getattr(route, "original_router", None):
            pending.extend(inner.routes)


def public_routes(app: FastAPI) -> dict[str, tuple[str, ...]]:
    """Path → rights, of every read that is open to clients."""
    found = {
        r.path: rights_of(r.dependant) for r in _routes(app) if "GET" in (r.methods or ()) and r.path.startswith(PREFIX)
    }
    return {path: rights for path, rights in sorted(found.items()) if rights}


def operation_name(path: str) -> str:
    """`/api/v1/learners/{id}/documents` → `learnersByIdDocuments`."""
    words = re.sub(r"\{([^}:]+)[^}]*\}", "by-id", path.removeprefix(PREFIX)).replace("/", "-").strip("-").split("-")
    return words[0] + "".join(word.capitalize() for word in words[1:])


def _written(path: str) -> str:
    return re.sub(r":[a-z]+\}", "}", path)


def _refs(node: Any) -> Iterator[str]:
    if isinstance(node, dict):
        if isinstance(ref := node.get("$ref"), str) and ref.startswith(_REF):
            yield ref.removeprefix(_REF)
        for value in node.values():
            yield from _refs(value)
    elif isinstance(node, list):
        for value in node:
            yield from _refs(value)


def public_document(app: FastAPI) -> dict[str, Any]:
    cached: dict[str, Any] | None = getattr(app.state, "public_openapi", None)
    if cached is not None:
        return cached
    whole = app.openapi()
    # Standards of their own (OneRoster) are open to clients, but their shapes stand in the standard, not here.
    open_paths = {path: rights for path, rights in public_routes(app).items() if _written(path) in whole["paths"]}
    paths: dict[str, Any] = {}
    for path, rights in open_paths.items():
        source = whole["paths"][_written(path)]["get"]
        paths[path] = {
            "get": {
                "operationId": operation_name(path),
                "tags": source.get("tags", []),
                "parameters": [p for p in source.get("parameters", []) if p["in"] in ("query", "path")],
                "responses": source["responses"],
                "security": [{"client": [right]} for right in rights],
            }
        }
    schemas, wanted, pending = whole["components"]["schemas"], set[str](), set(_refs(paths))
    while pending:
        wanted |= pending
        pending = {ref for name in pending for ref in _refs(schemas[name])} - wanted
    flow = {
        "tokenUrl": f"{PREFIX}/oauth/token",
        "scopes": {right: right for right in sorted({r for rights in open_paths.values() for r in rights})},
    }
    document = {
        "openapi": whole["openapi"],
        "info": {"title": "NexusCampus public API", "version": VERSION},
        "paths": paths,
        "components": {
            "schemas": {name: schemas[name] for name in sorted(wanted)},
            "securitySchemes": {"client": {"type": "oauth2", "flows": {"clientCredentials": flow}}},
        },
    }
    app.state.public_openapi = document
    return document
