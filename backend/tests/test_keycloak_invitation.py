"""An invited person gets the e-mail to choose a password, once; without a mail server the account still exists."""

import json
import logging

import httpx2
import pytest

from nexus.modules.m02.keycloak_admin import HttpKeycloakAdmin
from nexus.settings import Settings

EMAIL = "new.person@example.edu"


@pytest.mark.anyio
@pytest.mark.parametrize(("created", "mail", "sent", "warned"), [(201, 204, 1, 0), (201, 500, 1, 1), (409, 204, 0, 0)])
async def test_invitation(created: int, mail: int, sent: int, warned: int, caplog: pytest.LogCaptureFixture) -> None:
    mails: list[httpx2.Request] = []

    def handler(request: httpx2.Request) -> httpx2.Response:
        path = request.url.path
        if path.endswith("/token"):
            return httpx2.Response(200, json={"access_token": "opaque"})
        if path.endswith("/execute-actions-email"):
            mails.append(request)
            return httpx2.Response(mail)
        if path.endswith("/organizations"):
            return httpx2.Response(200, json=[{"id": "org-1", "alias": "ten-1"}])
        if path.endswith("/users") and request.method == "GET":
            return httpx2.Response(200, json=[{"id": "kc-1"}])
        return httpx2.Response(created if path.endswith("/users") else 204)

    with caplog.at_level(logging.WARNING, logger="nexus.m02.keycloak"):
        async with httpx2.AsyncClient(transport=httpx2.MockTransport(handler)) as http:
            admin = HttpKeycloakAdmin(Settings(environment="test"), http)
            account = await admin.invite(tenant_id="ten-1", email=EMAIL, legal_name="New Person")
            assert account == ("kc-1", not warned)
    assert len(mails) == sent
    if mails:
        assert mails[0].url.path.endswith("/users/kc-1/execute-actions-email")
        assert json.loads(mails[0].content) == ["VERIFY_EMAIL", "UPDATE_PASSWORD"]
    assert len(caplog.records) == warned and EMAIL not in caplog.text
