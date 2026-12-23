"""Door readers behind a campus server (M80, D303). Their messages are signed, so they can wait here as they are.

This server knows the certificates of its own readers only; nobody else on the campus network can fill its disk.
"""

import json
import logging

from pydantic import ValidationError
from starlette.responses import JSONResponse, Response

from nexus.edge.store import Store
from nexus.modules.m80.messages import MAX_MESSAGE, Message, fingerprint_of, opened

log = logging.getLogger("nexus.edge")
FACT = "readers"


def remember(store: Store, found: list[dict[str, str]]) -> None:
    store.set_fact(FACT, json.dumps({row["fingerprint"]: row["certificate"] for row in found}))


def hold(store: Store, body: bytes, mark: str) -> Response | None:
    """Keeps a message of one of this server's readers; None for everybody else."""
    try:
        token = json.loads(body)["message"]
    except (ValueError, KeyError, TypeError):
        return None
    if not isinstance(token, str) or len(token) > MAX_MESSAGE:
        return None
    certificate = json.loads(store.fact(FACT) or "{}").get(fingerprint_of(token))
    content = opened(token, certificate) if certificate else None
    if content is None:
        return None
    try:
        Message.model_validate_json(content)
    except ValidationError:
        return JSONResponse({"error": {"code": "invalid_request", "message": "The message is not valid."}}, 422)
    store.hold_message(token)
    return JSONResponse({"held": True}, 202, {mark: "held", "Cache-Control": "no-store"})


def settled(status: int, answer: bytes) -> bool:
    """Whether the main server has dealt with a message for good. A refusal is logged without its content."""
    if status == 200:
        left_out = json.loads(answer).get("refused", [])
        if left_out:
            log.warning("the main server left out %d entries of a door reader's message", len(left_out))
        return True
    if status in (401, 403, 409, 422):
        log.warning("the main server refused a door reader's message (%d)", status)
        return True
    return False
