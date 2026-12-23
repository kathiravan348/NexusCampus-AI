"""M75 rules: what a client may be given, and how secrets are made and kept (D270, D284 rule 5, D290)."""

import secrets
from dataclasses import dataclass

from fastapi import Request

from nexus.core.entitlements import module_enabled
from nexus.core.fieldcrypto import FieldCipher
from nexus.core.permissions import CATALOGUE, Authorized, Scope
from nexus.core.vault import key_name

READ = "m75.integrations.read"
MANAGE = "m75.integrations.manage"
CLIENTS = "m75.apiclients.manage"
WEBHOOKS = "m75.webhooks.manage"
SIGNING_SECRET = "webhook_subscriptions.signing_secret"  # noqa: S105 — a field path
BY_CODE = {item.code: item for item in CATALOGUE}


@dataclass(frozen=True)
class Grantable:
    code: str
    places: tuple[Scope, ...]


async def grantable(auth: Authorized) -> list[Grantable]:
    """What this person may hand on: their own rights at their own places, less sensitive ones and power over access
    itself. A right over only their own records means nothing for a client, so it is left out."""
    enabled: dict[str, bool] = {}
    found: list[Grantable] = []
    for item in CATALOGUE:
        places = tuple(place for place in auth.grants.scopes(item.code) if place.kind != "own")
        module = item.module_id
        if not places or item.sensitive or module == "M75" or (module == "M02" and not item.code.endswith(".read")):
            continue
        if module not in enabled:
            enabled[module] = await module_enabled(auth.ctx.db, auth.ctx.tenant.tenant_id, module)
        if enabled[module]:
            found.append(Grantable(item.code, places))
    return found


def new_secret() -> str:
    """256 random bits."""
    return secrets.token_hex(32)


async def seal(auth: Authorized, request: Request, secret: str) -> str:
    """Readable only with the tenant's key in OpenBao, and gone with it."""
    name = key_name(auth.ctx.tenant.tenant_id, "tenant_data")
    return await FieldCipher(request.app.state.vault).encrypt(name, SIGNING_SECRET, secret)
