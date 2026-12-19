"""M70 giving and decision tests."""

from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from tests.db.m52 import key, manager, post
from tests.db.m60 import API
from tests.db.m64 import activities_db as activities_db
from tests.db.m70 import alumni_db as alumni_db
from tests.db.m70 import alumnus_input, campaign_input, fund_input, gift_input
from tests.fake_keycloak import FakeKeycloak


def test_giving(client: TestClient, kc: FakeKeycloak, alumni_db: Engine) -> None:
    manager(client, kc)
    fund = post(client, "endowment-funds", fund_input(), 201)
    path = API + f"endowment-funds/{fund['id']}"
    assert client.patch(path, json={"purpose": "New purpose"}, headers=key()).status_code == 200
    assert client.patch(path, json={"corpus": 1}, headers=key()).status_code == 422
    post(client, "campaigns", {**campaign_input(str(fund["id"])), "currency": "USD"}, 422)
    campaign = post(client, "campaigns", campaign_input(str(fund["id"])), 201)
    path = f"campaigns/{campaign['id']}"
    assert client.patch(API + path, json={"goal": 2000}, headers=key()).status_code == 200
    gift = gift_input(str(campaign["id"]), str(fund["id"]))
    post(client, "donations", gift, 409)
    post(client, path + "/status", {"status": "live"}, 200)
    assert client.patch(API + path, json={"goal": 3000}, headers=key()).status_code == 409
    post(client, "donations", {**gift, "currency": "USD"}, 422)
    post(client, "donations", {**gift, "method": "online"}, 422)
    donation = post(client, "donations", gift, 201)
    assert donation["providerReference"] is None
    refund = f"donations/{donation['id']}/refund"
    post(client, refund, {"extra": True}, 422)
    post(client, refund, {}, 200)
    post(client, refund, {}, 409)
    post(client, path + "/status", {"status": "closed"}, 200)
    post(client, path + "/status", {"status": "live"}, 409)


def test_decisions(client: TestClient, kc: FakeKeycloak, alumni_db: Engine) -> None:
    manager(client, kc)
    alumnus = post(client, "alumni", alumnus_input(), 201)
    campaign = post(client, "campaigns", campaign_input(), 201)
    with alumni_db.begin() as conn:
        conn.execute(
            text("""
            INSERT INTO donor_segments
                (id, tenant_id, name, alumnus_ids, reasons, decision, created_at)
            VALUES ('segment', 'ten-nb', 'Giving', ARRAY[:id], ARRAY['History'], 'pending', now() - interval '1 day'),
                   ('new-segment', 'ten-nb', 'Giving', ARRAY[:id], ARRAY['History'], 'pending', now())
        """),
            {"id": alumnus["id"]},
        )
        conn.execute(
            text("""
            INSERT INTO appeal_drafts
                (id, tenant_id, campaign_id, locale, subject, body, reasons, decision, created_at)
            VALUES ('draft', 'ten-nb', :campaign, 'en', 'Appeal', 'Sample', ARRAY['History'], 'pending',
                    now() - interval '1 day'),
                   ('new-draft', 'ten-nb', :campaign, 'en', 'Appeal', 'Sample', ARRAY['History'], 'pending', now())
        """),
            {"campaign": campaign["id"]},
        )
    post(client, "donor-segments/segment/decide", {"decision": "accepted"}, 409)
    row = post(client, "donor-segments/segment/decide", {"decision": "dismissed"}, 200)
    assert row["decidedByStaffProfileId"]
    post(client, "donor-segments/segment/decide", {"decision": "dismissed"}, 409)
    post(client, f"alumni/{alumnus['id']}/consent", {"consentToContact": True}, 200)
    assert [row["id"] for row in client.get(API + "donor-segments").json()["items"]] == ["new-segment", "segment"]
    post(client, "donor-segments/new-segment/decide", {"decision": "accepted"}, 200)
    assert [row["id"] for row in client.get(API + "appeal-drafts").json()["items"]] == ["new-draft", "draft"]
    post(client, "appeal-drafts/new-draft/decide", {"decision": "accepted"}, 200)
    post(client, "appeal-drafts/draft/decide", {"decision": "edited", "subject": "New"}, 422)
    result = post(client, "appeal-drafts/draft/decide", {"decision": "edited", "subject": "New", "body": "Edited"}, 200)
    assert result["body"] == "Edited" and result["decidedAt"]
    post(client, "appeal-drafts/draft/decide", {"decision": "rejected"}, 409)
