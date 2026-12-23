"""Appeals reach only alumni who agree to be contacted, and a refund is posted to the ledger once (D281)."""

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from nexus.modules.m07.channels import LogChannel, dev_channels
from nexus.settings import Settings
from nexus.workers.outbox import notifications, run_once
from tests.db.conftest import DbUrls
from tests.db.m52 import key, manager, post
from tests.db.m60 import API
from tests.db.m64 import activities_db as activities_db
from tests.db.m70 import alumni_db as alumni_db
from tests.db.m70 import alumnus_input, campaign_input, gift_input
from tests.fake_keycloak import FakeKeycloak

EVENT = "m70.appeal.sent"
SEND = "appeal-drafts/appeal-one/send"
EVERYONE = {"segmentId": None}
ACCOUNTS = {"incomeAccountId": "m70-gifts", "paidFromAccountId": "m70-bank"}


@pytest.fixture
def campaign(client: TestClient, kc: FakeKeycloak, alumni_db: Engine) -> Iterator[str]:
    """A live campaign with a pending appeal, and the ledger accounts of its institution."""
    manager(client, kc)
    campaign = str(post(client, "campaigns", campaign_input(), 201)["id"])
    post(client, f"campaigns/{campaign}/status", {"status": "live"}, 200)
    with alumni_db.begin() as conn:
        conn.execute(
            text("""
                INSERT INTO appeal_drafts
                    (id, tenant_id, campaign_id, locale, subject, body, reasons, decision, created_at)
                VALUES ('appeal-one', 'ten-nb', :c, 'en', 'Help {us}', 'Text with {braces}', ARRAY['Goal'], 'pending',
                    now() - interval '1 day')
            """),
            {"c": campaign},
        )
        for account, code, kind, active in (
            ("m70-bank", "9101", "asset", True),
            ("m70-gifts", "9401", "income", True),
            ("m70-old", "9402", "income", False),
        ):
            conn.execute(
                text("""
                    INSERT INTO ledger_accounts (id, tenant_id, institution_id, code, name, kind, active)
                    SELECT :id, tenant_id, id, :code, 'Account', :kind, :active FROM institutions
                    WHERE tenant_id = 'ten-nb' ORDER BY id LIMIT 1
                """),
                {"id": account, "code": code, "kind": kind, "active": active},
            )
    try:
        yield campaign
    finally:
        with alumni_db.begin() as conn:
            conn.execute(text("ALTER TABLE donations DISABLE TRIGGER donation_immutable"))
            conn.execute(text("DELETE FROM donations"))
            conn.execute(text("ALTER TABLE donations ENABLE TRIGGER donation_immutable"))
            conn.execute(text("DELETE FROM journal_entries WHERE reference LIKE 'REFUND-%'"))
            conn.execute(text("DELETE FROM ledger_accounts WHERE id LIKE 'm70-%'"))


def consenting(client: TestClient, name: str, person: str | None = None) -> str:
    alumnus = post(client, "alumni", {**alumnus_input(), "name": name, "personId": person}, 201)
    post(client, f"alumni/{alumnus['id']}/consent", {"consentToContact": True}, 200)
    return str(alumnus["id"])


@pytest.mark.anyio
async def test_appeal_reaches_consenting_people_only(
    client: TestClient, alumni_db: Engine, campaign: str, test_db: DbUrls
) -> None:
    with alumni_db.connect() as conn:
        people = list(conn.scalars(text("SELECT id FROM people WHERE tenant_id = 'ten-nb' ORDER BY id LIMIT 3")))
    kept = consenting(client, "Kept", people[0])
    gone = consenting(client, "Withdrawn", people[1])
    consenting(client, "No record")
    post(client, "alumni", {**alumnus_input(), "name": "Never asked", "personId": people[2]}, 201)

    post(client, SEND, EVERYONE, 409)  # nobody has approved it
    post(client, "appeal-drafts/appeal-one/decide", {"decision": "accepted"}, 200)
    post(client, SEND, {}, 422)
    post(client, SEND, {"segmentId": "unknown"}, 404)
    with alumni_db.begin() as conn:
        conn.execute(
            text("""
                INSERT INTO donor_segments (id, tenant_id, name, alumnus_ids, reasons, decision, created_at)
                VALUES ('appeal-segment', 'ten-nb', 'Giving', ARRAY[:id], ARRAY['History'], 'pending', now())
            """),
            {"id": gone},
        )
    post(client, SEND, {"segmentId": "appeal-segment"}, 409)  # not accepted
    post(client, "donor-segments/appeal-segment/decide", {"decision": "accepted"}, 200)
    post(client, f"alumni/{gone}/consent", {"consentToContact": False}, 200)
    post(client, SEND, {"segmentId": "appeal-segment"}, 409)  # nobody in it agrees any more

    headers = key()
    response = client.post(API + SEND, json=EVERYONE, headers=headers)
    assert response.status_code == 200, response.text
    sending = response.json()["sending"]
    assert (sending["recipients"], sending["notReachable"], sending["segmentId"]) == (1, 1, None)
    assert client.post(API + SEND, json=EVERYONE, headers=headers).json() == response.json()
    post(client, SEND, EVERYONE, 409)

    with alumni_db.connect() as conn:
        payload = conn.scalar(text("SELECT payload FROM domain_events_outbox WHERE event_type = :e"), {"e": EVENT})
        audit = conn.execute(
            text("SELECT changes::text FROM audit_events WHERE target_id IN ('appeal-one', :k)"), {"k": kept}
        ).all()
    assert payload["recipientPersonIds"] == [people[0]]
    assert payload["channels"] == ["email"]
    assert "example.com" not in str(payload) and "example.com" not in str(audit)

    engine, sink = create_async_engine(test_db.app_url), LogChannel()
    try:
        settings = Settings(environment="test", region="in")
        await run_once(async_sessionmaker(engine), settings, notifications(dev_channels(sink)))
    finally:
        await engine.dispose()
    sent = [message for message in sink.sent if message.recipient_person_id == people[0]]
    assert [(message.subject, message.body) for message in sent] == [("Help {us}", "Text with {braces}")]
    listed = client.get(API + "appeal-drafts").json()["items"][0]["sending"]
    assert (listed["delivered"], listed["failed"]) == (1, 0)


def test_appeal_needs_a_live_campaign(client: TestClient, alumni_db: Engine, campaign: str) -> None:
    with alumni_db.connect() as conn:
        person = conn.scalar(text("SELECT id FROM people WHERE tenant_id = 'ten-nb' ORDER BY id LIMIT 1"))
    consenting(client, "Kept", person)
    post(client, "appeal-drafts/appeal-one/decide", {"decision": "accepted"}, 200)
    post(client, f"campaigns/{campaign}/status", {"status": "closed"}, 200)
    post(client, SEND, EVERYONE, 409)


def test_refund_entry(client: TestClient, alumni_db: Engine, campaign: str) -> None:
    gift = post(client, "donations", gift_input(campaign), 201)
    path = f"donations/{gift['id']}/refund-entry"
    post(client, path, ACCOUNTS, 409)  # not refunded
    post(client, f"donations/{gift['id']}/refund", {}, 200)
    post(client, path, {**ACCOUNTS, "incomeAccountId": "m70-old"}, 422)  # inactive
    post(client, path, {**ACCOUNTS, "incomeAccountId": "m70-bank"}, 422)  # wrong kind
    post(client, path, {**ACCOUNTS, "paidFromAccountId": "unknown"}, 422)
    post(client, "donations/unknown/refund-entry", ACCOUNTS, 404)
    posted = post(client, path, ACCOUNTS, 200)
    post(client, path, ACCOUNTS, 409)
    with alumni_db.connect() as conn:
        entry = conn.execute(
            text("SELECT * FROM journal_entries WHERE id = :id"), {"id": posted["refundEntryId"]}
        ).one()
    assert entry.lines == [
        {"accountId": "m70-gifts", "debit": 1234567, "credit": 0},
        {"accountId": "m70-bank", "debit": 0, "credit": 1234567},
    ]
    assert entry.reference == f"REFUND-{gift['id']}" and entry.currency == "INR"
    assert "Private donor" not in str(entry)
    for change in ("refund_entry_id = NULL", "amount = 1"):
        with pytest.raises(DBAPIError), alumni_db.begin() as conn:
            conn.execute(text(f"UPDATE donations SET {change} WHERE id = :id"), {"id": gift["id"]})  # noqa: S608


def test_refund_entry_needs_accounting(client: TestClient, alumni_db: Engine, campaign: str) -> None:
    gift = post(client, "donations", gift_input(campaign), 201)
    post(client, f"donations/{gift['id']}/refund", {}, 200)
    path = f"donations/{gift['id']}/refund-entry"
    with alumni_db.begin() as conn:
        taken = conn.execute(
            text(
                "DELETE FROM role_permissions WHERE tenant_id = 'ten-nb' AND permission_code = 'm19.accounts.manage' "
                "RETURNING role_id"
            )
        ).all()
    assert taken
    try:
        post(client, path, ACCOUNTS, 403)
    finally:
        with alumni_db.begin() as conn:
            conn.execute(
                text(
                    "INSERT INTO role_permissions (role_id, permission_code, tenant_id) "
                    "VALUES (:r, 'm19.accounts.manage', 'ten-nb')"
                ),
                [{"r": role} for (role,) in taken],
            )
