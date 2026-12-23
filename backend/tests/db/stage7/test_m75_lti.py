"""LTI 1.3 (D293): a class opens an outside tool, the tool proves who it is, and its scores never pass a person's."""

import argparse
import asyncio
import re
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from typing import Any
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4

import httpx2
import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi import FastAPI
from fastapi.testclient import TestClient
from jwt.algorithms import RSAAlgorithm
from sqlalchemy import Engine, text

from nexus.devtools.lti_tool import register
from nexus.modules.m75 import lti, sender
from tests.db.conftest import DbUrls
from tests.db.stage7 import API, TENANT, audited, insert, owner, person, send
from tests.db.stage7 import stage7_db as stage7_db
from tests.db.stage7.riverside_class import OFFERING, OTHER_OFFERING
from tests.db.stage7.riverside_class import classes as classes
from tests.db.stage7.test_m75_public_api import Counting
from tests.db.stage7.test_m75_public_api import app as app
from tests.db.stage7.test_m75_public_api import limits as limits
from tests.fake_keycloak import FakeKeycloak

TOM, OLIVER = "tom.walsh@riverside.example.edu", "oliver.bennett@riverside.example.edu"
ITEM = "asm-rv-lti"
PLACE = f"{API}lti/contexts/{OFFERING}"
KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
ISSUER = "https://testserver"


class Tool:
    """The outside product: its registration and its own key."""

    def __init__(self, client: TestClient, connection: str, client_id: str) -> None:
        self.client, self.connection, self.client_id = client, connection, client_id

    def assertion(self, key: Any = KEY, **claims: Any) -> str:
        now = datetime.now(UTC)
        body: dict[str, Any] = {
            "iss": self.client_id,
            "sub": self.client_id,
            "aud": f"{ISSUER}{API}lti/token",
            "jti": uuid4().hex,
        }
        body |= {"iat": now, "exp": now + timedelta(minutes=5), **claims}
        return jwt.encode(body, key, "RS256", headers={"kid": "k1"})

    def token(self, scopes: str = "lrsm", assertion: str | None = None) -> httpx2.Response:
        form = {
            "grant_type": "client_credentials",
            "client_assertion_type": "urn:ietf:params:oauth:client-assertion-type:jwt-bearer",
            "client_assertion": assertion or self.assertion(),
            "scope": " ".join(lti.SCOPES[key] for key in scopes),
        }
        return self.client.post(f"{API}lti/token", data=form)

    def head(self, scopes: str = "lrsm") -> dict[str, str]:
        answer = self.token(scopes)
        assert answer.status_code == 200, answer.text
        return {"Authorization": f"Bearer {answer.json()['access_token']}"}

    def score(self, head: dict[str, str], given: float | None = 8, minute: int = 0, **more: Any) -> httpx2.Response:
        body = {
            "userId": "per-rv-oliver",
            "timestamp": f"2026-12-01T10:{minute:02}:00Z",
            "activityProgress": "Completed",
            "gradingProgress": "FullyGraded",
            "scoreGiven": given,
            "scoreMaximum": 10,
            "comment": "not kept",
            **more,
        }
        return self.client.post(f"{PLACE}/lineitems/{ITEM}/scores", json=body, headers=head)


@pytest.fixture
def item(stage7_db: Engine, classes: None) -> Iterator[str]:
    with stage7_db.begin() as conn:
        insert(
            conn, "assessments", id=ITEM, tenant_id=TENANT, subject_offering_id=OFFERING, name="Quiz", kind="test",
            max_marks=20, weight_percent=5, status="open",
        )  # fmt: skip
    yield ITEM
    with stage7_db.begin() as conn:
        for table in ("lti_scores", "lti_line_items", "mark_entries"):
            conn.execute(text(f"DELETE FROM {table} WHERE assessment_id = :i"), {"i": ITEM})  # noqa: S608
        conn.execute(text("DELETE FROM assessments WHERE id = :i"), {"i": ITEM})


def _args(connection: str, **more: Any) -> argparse.Namespace:
    values = {
        "tenant": TENANT,
        "connection": connection,
        "login_url": "https://tool.example.org/login?x=1",
        "launch_url": "https://tool.example.org/launch",
        "jwks_url": "https://tool.example.org/keys",
        "redirect_url": ["https://tool.example.org/launch"],
        "staff": "rp-rv-tom-staff",
        "offering": [OFFERING],
        "assessment": [ITEM],
        "share_names": False,
    }
    return argparse.Namespace(**{**values, **more})


@pytest.fixture
def tool(
    client: TestClient, kc: FakeKeycloak, app: FastAPI, item: str, test_db: DbUrls, limits: Counting,
    monkeypatch: pytest.MonkeyPatch,
) -> Tool:  # fmt: skip
    owner(client, kc)
    body = {"kind": "lti", "name": "Demo <Tool>"}
    made = send(client, "POST", "integration-connections", body, 201)
    work = register(test_db.owner_url, app.state.vault, _args(made["id"]))
    client_id = asyncio.run(work, loop_factory=asyncio.SelectorEventLoop)

    async def keys(http: httpx2.AsyncClient, url: str) -> object:
        assert url == "https://tool.example.org/keys"
        return {"keys": [{**RSAAlgorithm.to_jwk(KEY.public_key(), as_dict=True), "kid": "k1", "alg": "RS256"}]}

    monkeypatch.setattr(sender, "fetch_json", keys)
    return Tool(client, made["id"], client_id)


def _login(client: TestClient, tool: Tool) -> dict[str, str]:
    """Follows the first step; returns what the tool then sends back."""
    start = client.get(f"{API}lti/launch/{tool.connection}/{OFFERING}", follow_redirects=False)
    assert start.status_code == 302, start.text
    place = urlsplit(start.headers["location"])
    sent = {name: values[0] for name, values in parse_qs(place.query).items()}
    assert (place.netloc, sent["x"], sent["iss"], sent["client_id"]) == (
        "tool.example.org", "1", ISSUER, tool.client_id,
    )  # fmt: skip
    return {
        "client_id": tool.client_id,
        "redirect_uri": "https://tool.example.org/launch",
        "login_hint": sent["login_hint"],
        "lti_message_hint": sent["lti_message_hint"],
        "nonce": "n-1",
        "state": 's"><script>',
        "response_type": "id_token",
        "scope": "openid",
    }


@pytest.mark.parametrize(
    ("email", "who", "role"), [(TOM, "per-rv-tom", "Instructor"), (OLIVER, "per-rv-oliver", "Learner")]
)
def test_a_launch_tells_the_tool_who_opened_it_and_no_name(
    client: TestClient, kc: FakeKeycloak, tool: Tool, email: str, who: str, role: str
) -> None:
    person(client, kc, email)
    page = client.get(f"{API}lti/authorize", params=_login(client, tool))
    assert page.status_code == 200, page.text
    assert "form-action https://tool.example.org;" in page.headers["content-security-policy"]
    assert page.headers["cache-control"] == "no-store"
    assert '"><script>' not in page.text and "Demo &lt;Tool&gt;" in page.text
    found = re.search(r'name="id_token" value="([^"]+)"', page.text)
    assert found
    jwks = jwt.PyJWKSet.from_dict(client.get(f"{API}lti/tenants/{TENANT}/jwks").json())
    kid = jwt.get_unverified_header(found[1])["kid"]
    claims = jwt.decode(found[1], jwks[kid].key, algorithms=["RS256"], audience=tool.client_id, issuer=ISSUER)
    assert (claims["sub"], claims["nonce"]) == (who, "n-1")
    assert claims[f"{lti.CLAIM}roles"] == [f"{lti.ROLE}{role}"]
    assert claims[f"{lti.CLAIM}context"]["id"] == OFFERING
    assert not {"name", "email", "given_name"} & set(claims)


def test_a_launch_is_only_for_the_class_and_the_person(client: TestClient, kc: FakeKeycloak, tool: Tool) -> None:
    person(client, kc, TOM)
    back = _login(client, tool)
    wrong = {
        "redirect_uri": "https://evil.example.org/launch",
        "client_id": "nxl_" + "0" * 32,
        "login_hint": "per-rv-helen",
    }
    for name, value in wrong.items():
        answer = client.get(f"{API}lti/authorize", params={**back, name: value}, follow_redirects=False)
        assert answer.status_code == 403, name
    forged = back["lti_message_hint"][:-3] + "AAA"
    assert client.get(f"{API}lti/authorize", params={**back, "lti_message_hint": forged}).status_code == 401
    assert client.get(f"{API}lti/authorize", params={**back, "response_type": "code"}).status_code == 400
    other = client.get(f"{API}lti/launch/{tool.connection}/{OTHER_OFFERING}", follow_redirects=False)
    assert other.status_code == 404  # his class, but the tool is not used there

    person(client, kc, OLIVER)
    assert client.get(f"{API}lti/authorize", params=back).status_code == 403  # another person's step
    for email in ("helen.carter@riverside.example.edu", "grace.bennett@family.test"):
        person(client, kc, email)
        outside = client.get(f"{API}lti/launch/{tool.connection}/{OFFERING}", follow_redirects=False)
        assert outside.status_code == 403, email


def test_a_tool_signs_in_with_its_own_key_once(tool: Tool) -> None:
    once = tool.assertion()
    answer = tool.token("m", once)
    assert answer.json()["scope"] == lti.SCOPES["m"] and answer.headers["cache-control"] == "no-store"
    assert tool.token("m", once).json() == {"error": "invalid_client"}
    stranger = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    now = datetime.now(UTC)
    for bad in (
        tool.assertion(stranger),
        tool.assertion(aud="https://elsewhere.example.org"),
        tool.assertion(iss="somebody"),
        tool.assertion(sub="nxl_" + "0" * 32),
        tool.assertion(exp=now - timedelta(minutes=1)),
        tool.assertion(exp=now + timedelta(days=1)),
        jwt.encode({"sub": tool.client_id}, "x" * 32, "HS256", headers={"kid": "k1"}),
        jwt.encode({"sub": tool.client_id}, "", "none"),
    ):
        answer = tool.token("m", bad)
        assert (answer.status_code, answer.json()) == (401, {"error": "invalid_client"})
    assert tool.token("", tool.assertion()).json() == {"error": "invalid_scope"}


def test_members_and_line_items(client: TestClient, tool: Tool, stage7_db: Engine) -> None:
    client.cookies.clear()
    head = tool.head()
    found = client.get(f"{PLACE}/memberships", headers=head)
    assert found.headers["content-type"] == "application/vnd.ims.lti-nrps.v2.membershipcontainer+json"
    assert {(m["user_id"], m["roles"][0].split("#")[1]) for m in found.json()["members"]} == {
        ("per-rv-oliver", "Learner"),
        ("per-rv-tom", "Instructor"),
    }
    assert "Oliver" not in found.text
    items = client.get(f"{PLACE}/lineitems", headers=head).json()
    assert [(i["resourceId"], i["scoreMaximum"]) for i in items] == [(ITEM, 20.0)]
    assert client.get(items[0]["id"].removeprefix(ISSUER), headers=head).json() == items[0]
    assert client.get(f"{PLACE}/lineitems/asm-rv-2", headers=head).status_code == 404  # not linked to the tool
    elsewhere = f"{API}lti/contexts/{OTHER_OFFERING}/memberships"
    assert client.get(elsewhere, headers=head).status_code == 404
    assert client.get(f"{PLACE}/memberships", headers=tool.head("l")).status_code == 403
    for other in ({}, {"Authorization": "Bearer nlt1.e30.x"}, {"Authorization": head["Authorization"] + "x"}):
        assert client.get(f"{PLACE}/memberships", headers=other).status_code == 401
    assert client.get(f"{API}learners", headers=head).status_code == 401  # an LTI token opens nothing else
    with stage7_db.connect() as conn:
        row = conn.execute(
            text(
                "SELECT actor_kind FROM audit_events WHERE action = 'm75.ltiMembership.read' ORDER BY seq DESC LIMIT 1"
            )
        ).scalar_one()
        assert row == "api_client"


def _marks(engine: Engine) -> list[tuple[Any, ...]]:
    with engine.connect() as conn:
        rows = conn.execute(
            text("SELECT id, marks, entered_by_staff_profile_id FROM mark_entries WHERE assessment_id = :i"),
            {"i": ITEM},
        )
        return [tuple(row) for row in rows]


def test_scores_become_marks_and_never_pass_a_person(client: TestClient, tool: Tool, stage7_db: Engine) -> None:
    client.cookies.clear()
    head = tool.head()
    assert tool.score(head, gradingProgress="Pending").status_code == 204
    assert _marks(stage7_db) == []
    assert tool.score(head, 7.3, 1).status_code == 204
    [(entry, marks, staff)] = _marks(stage7_db)
    assert (float(marks), staff) == (14.5, "rp-rv-tom-staff")  # 14.6 of 20, in halves
    with stage7_db.connect() as conn:
        assert audited(conn, entry) == ["marks"]
    assert tool.score(head, 9, 1).status_code == 409  # not newer
    assert tool.score(head, 9, 2).status_code == 204
    shown = client.get(f"{PLACE}/lineitems/{ITEM}/results", headers=head).json()
    assert [(r["userId"], r["resultScore"], r["resultMaximum"]) for r in shown] == [("per-rv-oliver", 18.0, 20.0)]

    assert tool.score(head, 11, 3).status_code == 400
    assert tool.score(head, -1, 3).status_code == 400
    assert tool.score(head, 5, 3, userId="per-rv-ella").status_code == 400
    assert tool.score(head, 5, 3, userId="per-rv-tom").status_code == 400
    assert tool.score(tool.head("lrm"), 5, 3).status_code == 403

    with stage7_db.begin() as conn:
        conn.execute(
            text("UPDATE mark_entries SET marks = 3, entered_at = now() WHERE assessment_id = :i"), {"i": ITEM}
        )
    assert tool.score(head, 10, 4).status_code == 409
    assert float(_marks(stage7_db)[0][1]) == 3
    assert client.get(f"{PLACE}/lineitems/{ITEM}/results", headers=head).json() == []

    with stage7_db.begin() as conn:
        conn.execute(text("DELETE FROM mark_entries WHERE assessment_id = :i"), {"i": ITEM})
        conn.execute(text("UPDATE assessments SET status = 'published' WHERE id = :i"), {"i": ITEM})
    assert tool.score(head, 10, 5).status_code == 409


def test_disconnecting_stops_the_tool_and_removing_forgets_it(
    client: TestClient, kc: FakeKeycloak, tool: Tool, stage7_db: Engine
) -> None:
    head = tool.head()
    assert tool.score(head).status_code == 204
    send(client, "POST", f"integration-connections/{tool.connection}/disconnect", None, 200)
    assert client.get(f"{PLACE}/memberships", headers=head).status_code == 401
    assert tool.token().status_code == 401
    person(client, kc, TOM)
    assert client.get(f"{API}lti/launch/{tool.connection}/{OFFERING}").status_code == 404
    owner(client, kc)
    send(client, "DELETE", f"integration-connections/{tool.connection}", None, 200)
    with stage7_db.connect() as conn:
        for table in ("lti_tools", "lti_line_items", "lti_scores"):
            assert conn.scalar(text(f"SELECT count(*) FROM {table}")) == 0  # noqa: S608
    assert len(_marks(stage7_db)) == 1  # the mark stays


def test_registration_refuses_what_does_not_fit(
    client: TestClient, kc: FakeKeycloak, app: FastAPI, item: str, test_db: DbUrls, stage7_db: Engine
) -> None:
    owner(client, kc)
    body = {"kind": "lti", "name": "Demo"}
    made = send(client, "POST", "integration-connections", body, 201)["id"]
    for wrong in (
        {"jwks_url": "https://127.0.0.1/keys"},
        {"redirect_url": ["http://tool.example.org"]},
        {"staff": "rp-rv-oliver-learner"},
        {"offering": ["off-ls-none"]},
        {"assessment": ["asm-none"]},
        {"connection": "itc-none"},
        {"tenant": "ten-nb"},
    ):
        work = register(test_db.owner_url, app.state.vault, _args(**{"connection": made, **wrong}))
        with pytest.raises(ValueError):
            asyncio.run(work, loop_factory=asyncio.SelectorEventLoop)
    with stage7_db.connect() as conn:
        assert conn.scalar(text("SELECT count(*) FROM lti_tools")) == 0
        assert conn.scalar(text("SELECT status FROM integration_connections WHERE id = :i"), {"i": made}) == "draft"


def test_a_tools_keys_are_fetched_with_care() -> None:
    async def ask(address: str, answer: httpx2.Response, url: str = "https://tool.example.org/keys") -> object:
        async def find(host: str) -> list[str]:
            return [address]

        def reply(request: httpx2.Request) -> httpx2.Response:
            assert request.url.host == address and request.headers["host"] == "tool.example.org"
            return answer

        async with httpx2.AsyncClient(transport=httpx2.MockTransport(reply)) as http:
            return await sender.fetch_json(http, url, find)

    good, public = httpx2.Response(200, json={"keys": []}), "93.184.216.34"
    assert asyncio.run(ask(public, good)) == {"keys": []}
    for address, answer, url in (
        ("169.254.169.254", good, "https://tool.example.org/keys"),
        (public, good, "http://tool.example.org/keys"),
        (public, httpx2.Response(302, headers={"location": "https://10.0.0.1/"}), "https://tool.example.org/keys"),
        (public, httpx2.Response(200, content=b"x" * 200_000), "https://tool.example.org/keys"),
        (public, httpx2.Response(200, content=b"no json"), "https://tool.example.org/keys"),
    ):
        assert asyncio.run(ask(address, answer, url)) is None
