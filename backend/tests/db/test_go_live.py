"""Setup and live (NEX-792): an institution in setup reaches none of its families, and goes live once it is ready."""

import json
from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

from nexus.core.tenancy import TenantContext, bind_tenant
from nexus.modules.m01.live import HELD
from nexus.modules.m07.channels import dev_channels
from nexus.modules.m07.dispatch import Event, dispatch
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.db.m24 import test_communication as m24
from tests.fake_keycloak import FakeKeycloak

m13_vault, comms, guardian, csrf = m24.m13_vault, m24.comms, m24.guardian, m24.csrf
API = "/api/v1/"
PATH = API + "institutions/ins-ls/"
GUARDIAN, STAFF = m24.SUNITA, m24.PRIYA
LINE = {"feeHeadId": "fee-tuition", "description": "Tuition"}
TEACHER = {"email": "arjun.mehta@littlesteps.example.edu", "sub": "kc-arjun"}


@pytest.fixture
def setup(comms: Engine) -> Iterator[Engine]:
    """Little Steps back in setup, with an invoice for Rohan, and a second institution that is live."""
    with comms.begin() as conn:
        conn.execute(text("UPDATE institutions SET live_at = NULL WHERE id = 'ins-ls'"))
        conn.execute(
            text(
                "INSERT INTO institutions SELECT (jsonb_populate_record(i, "
                "jsonb_build_object('id', 'nex792-ins', 'live_at', now()))).* FROM institutions i WHERE id = 'ins-ls'"
            )
        )
        conn.execute(
            text(
                "INSERT INTO fee_invoices (id, tenant_id, learner_id, invoice_number, currency, issued_on, due_on, "
                "lines, total, paid, status) VALUES ('nex792-inv', 'ten-ls', 'm24-a', 'nex792', 'INR', '2026-05-01', "
                "'2026-06-01', CAST(:lines AS jsonb), 1000, 0, 'issued')"
            ),
            {"lines": json.dumps([{**LINE, "amount": 1000, "discount": 0, "tax": 0}])},
        )
    try:
        yield comms
    finally:
        with comms.begin() as conn:
            conn.execute(text("DELETE FROM fee_invoices WHERE id = 'nex792-inv'"))
            conn.execute(text("DELETE FROM role_assignments WHERE id = 'nex792-ra'"))
            conn.execute(text("DELETE FROM role_profiles WHERE institution_id = 'nex792-ins'"))
            conn.execute(text("DELETE FROM institutions WHERE id = 'nex792-ins'"))
            conn.execute(text("UPDATE institutions SET live_at = created_at WHERE id = 'ins-ls'"))


def seen(client: TestClient) -> tuple[int, int, int]:
    """How many threads, notices and invoices the viewer gets."""
    counts = []
    for path in ("message-threads", "notices", "fee-invoices"):
        answer = client.get(API + path, params={"pageSize": 100})
        assert answer.status_code == 200, answer.text
        counts.append(sum(row["id"].startswith(("m24-", "nex792-")) for row in answer.json()["items"]))
    return counts[0], counts[1], counts[2]


async def delivered(db_url: str, event_id: str, **payload: Any) -> dict[str, set[tuple[str, str | None]]]:
    """Dispatches an announcement to a guardian and a teacher; what became of it for each of them."""
    engine = create_async_engine(db_url)
    async with AsyncSession(engine) as db, db.begin():
        await bind_tenant(db, TenantContext("ten-ls"))
        people = {"recipientPersonIds": [GUARDIAN, STAFF], "values": {"institution": "Little Steps", "title": "Test"}}
        event = Event(event_id, "ten-ls", "m07.announcement.published", {**people, "urgent": True, **payload})
        await dispatch(db, event, dev_channels())
        rows = await db.execute(
            text("SELECT recipient_person_id AS p, status, reason FROM notification_deliveries WHERE event_id = :e"),
            {"e": event_id},
        )
        found: dict[str, set[tuple[str, str | None]]] = {GUARDIAN: set(), STAFF: set()}
        for row in rows:
            found[row.p].add((row.status, row.reason))
        await db.rollback()
    await engine.dispose()
    return found


@pytest.mark.anyio
async def test_no_message_leaves_for_a_family(setup: Engine, test_db: DbUrls) -> None:
    held = {("suppressed", HELD)}
    first = await delivered(test_db.app_url, "nex792-e1")
    assert first[GUARDIAN] == held
    assert first[STAFF] and first[STAFF] != held

    # A tie to a live institution lets messages through, except those of the institution in setup.
    with setup.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO role_profiles SELECT (jsonb_populate_record(r, jsonb_build_object('id', 'nex792-rp', "
                "'institution_id', 'nex792-ins', 'campus_id', NULL))).* FROM role_profiles r "
                "WHERE person_id = :p AND kind = 'guardian' LIMIT 1"
            ),
            {"p": GUARDIAN},
        )
    assert (await delivered(test_db.app_url, "nex792-e2"))[GUARDIAN] != held
    assert (await delivered(test_db.app_url, "nex792-e3", institutionId="ins-ls"))[GUARDIAN] == held
    assert (await delivered(test_db.app_url, "nex792-e4", institutionId="nex792-ins"))[GUARDIAN] != held


def test_families_see_nothing_until_go_live(client: TestClient, kc: FakeKeycloak, setup: Engine) -> None:
    sign_in(client, kc)
    assert min(seen(client)) > 0
    state = client.get(PATH + "readiness").json()
    assert state["liveAt"] is None
    assert {c["key"]: c["required"] for c in state["checks"]} == {
        "campus": True,
        "academicYear": True,
        "classGroups": False,
        "subjects": False,
        "staff": False,
        "notifications": False,
    }
    guardian(client, kc, setup)
    assert seen(client) == (0, 0, 0)
    assert client.get(API + "message-threads/m24-t1/messages").status_code == 404
    reply = client.post(API + "message-threads/m24-t1/messages", json={"body": "Hi"}, headers=csrf(client, "nex792-r"))
    assert reply.status_code == 404
    home = client.get(API + "me/home").json()
    assert home["learnerIds"] == [] and all(not card["count"] for card in home["cards"])

    sign_in(client, kc)
    live = client.post(PATH + "go-live", headers=csrf(client))
    assert live.status_code == 200 and live.json()["liveAt"]
    again = client.post(PATH + "go-live", headers=csrf(client))
    assert again.json()["liveAt"] == live.json()["liveAt"]
    with setup.connect() as conn:
        audits = conn.execute(
            text("SELECT changes::text FROM audit_events WHERE action = 'm01.institution.wentLive'")
        ).all()
    assert len(audits) == 1 and "liveAt" in audits[0][0]
    guardian(client, kc, setup)
    assert min(seen(client)) > 0


def test_go_live_needs_the_required_parts_and_the_right(client: TestClient, kc: FakeKeycloak, setup: Engine) -> None:
    sign_in(client, kc)
    other = API + "institutions/nex792-ins/"
    assert client.get(other + "readiness").status_code == 404  # the same tenant, but a place outside the right
    with setup.begin() as conn:
        conn.execute(text("UPDATE institutions SET live_at = NULL WHERE id = 'nex792-ins'"))
        conn.execute(
            text(
                "INSERT INTO role_assignments SELECT (jsonb_populate_record(a, jsonb_build_object('id', 'nex792-ra', "
                "'scope_target_id', 'nex792-ins'))).* FROM role_assignments a JOIN users u ON u.id = a.user_id "
                "WHERE u.person_id = :p AND a.scope_kind = 'institution' LIMIT 1"
            ),
            {"p": STAFF},
        )
    refused = client.post(other + "go-live", headers=csrf(client))
    assert refused.status_code == 409
    assert [d["path"] for d in refused.json()["error"]["details"]] == ["campus", "academicYear"]
    for method, path in (("GET", "readiness"), ("POST", "go-live")):
        unknown = client.request(method, API + f"institutions/ins-rv/{path}", headers=csrf(client))
        assert unknown.status_code == 404
    sign_in(client, kc, **TEACHER)
    for method, path in (("GET", "readiness"), ("POST", "go-live")):
        assert client.request(method, PATH + path, headers=csrf(client)).status_code == 403
