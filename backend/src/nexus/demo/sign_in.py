"""The sign-in accounts of the demo in Keycloak (NEX-889): a realm of its own beside the one of development.

Every account has the password `NEXUS_DEMO_USER_PASSWORD` of `backend/.env`; it is never printed. Repeating this
changes nothing, and links the accounts again after the Keycloak container was made anew.
"""

import asyncio
import json
from typing import Any

import httpx2

from nexus.demo.accounts import Account
from nexus.demo.institutions import Institution
from nexus.demo.load import DemoFailed
from nexus.devtools.keycloak import admin_token, link_subjects, put_accounts
from nexus.settings import BACKEND_ROOT, Settings


def realm(settings: Settings) -> dict[str, Any]:
    """The realm of development under the demo's name, with the demo's addresses and the same client secret."""
    source = (BACKEND_ROOT / "keycloak" / "realm-dev.json").read_text(encoding="utf-8")
    found: dict[str, Any] = json.loads(source.replace("http://127.0.0.1:8000/", f"{settings.api_public_url}/"))
    found |= {"realm": settings.keycloak_realm, "displayName": "NexusCampus demo"}
    for client in found["clients"]:
        client["secret"] = settings.oidc_client_secret.get_secret_value()
    return found


def fixtures(school: Institution, accounts: list[Account]) -> dict[str, Any]:
    """The six in the shape of the demo fixtures, which `put_accounts` reads."""
    tenant = {"id": school.tenant_id, "name": school.name}
    people = [{"id": a.person_id, "legalName": a.name.replace(". ", " ", 1)} for a in accounts]
    users = [
        {
            "id": "usr" + a.person_id.removeprefix("per"),
            "tenantId": school.tenant_id,
            "personId": a.person_id,
            "email": a.email,
        }
        for a in accounts
    ]
    return {"tenants": [tenant], "people": people, "users": users}


async def _put(settings: Settings, data: dict[str, Any]) -> dict[str, str]:
    async with httpx2.AsyncClient(timeout=30, trust_env=False) as http:
        http.headers["Authorization"] = f"Bearer {await admin_token(http, settings)}"
        base = f"{settings.keycloak_url}/admin/realms"
        if (await http.get(f"{base}/{settings.keycloak_realm}")).status_code == 404:
            (await http.post(base, json=realm(settings))).raise_for_status()
            # The first token knows nothing of the new realm.
            http.headers["Authorization"] = f"Bearer {await admin_token(http, settings)}"
        _, links = await put_accounts(http, settings, data)
    return links


def put(settings: Settings, school: Institution, accounts: list[Account]) -> None:
    if not settings.demo_user_password.get_secret_value():
        raise DemoFailed("Set NEXUS_DEMO_USER_PASSWORD in backend/.env, then run nexus-demo accounts.")
    try:
        links = asyncio.run(_put(settings, fixtures(school, accounts)))
    except httpx2.HTTPError as exc:
        raise DemoFailed(
            f"The data is there, but Keycloak did not take the accounts ({type(exc).__name__}). "
            "Check that it runs, then run nexus-demo accounts."
        ) from None
    link_subjects(settings, links)
