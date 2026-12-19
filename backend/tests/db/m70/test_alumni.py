"""M70 read and migration checks."""

from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, inspect, text
from sqlalchemy.exc import DBAPIError, IntegrityError

from tests.db.conftest import DbUrls, create_test_database, downgrade, drop_test_database, migrate
from tests.db.m52 import manager, post
from tests.db.m60 import API, TENANT_A, tenant_ids
from tests.db.m64 import activities_db as activities_db
from tests.db.m70 import TABLES, alumnus_input, campaign_input, event_input, fund_input, gift_input
from tests.db.m70 import alumni_db as alumni_db
from tests.fake_keycloak import FakeKeycloak


def test_reads(client: TestClient, kc: FakeKeycloak, alumni_db: Engine) -> None:
    manager(client, kc)
    alumnus = post(client, "alumni", alumnus_input(), 201)
    other = post(client, "alumni", {**alumnus_input(), "name": "Another alumni"}, 201)
    post(client, f"alumni/{alumnus['id']}/consent", {"consentToContact": True}, 200)
    post(client, "alumni-events", event_input(), 201)
    fund = post(client, "endowment-funds", fund_input(), 201)
    campaign = post(client, "campaigns", campaign_input(str(fund["id"])), 201)
    post(client, f"campaigns/{campaign['id']}/status", {"status": "live"}, 200)
    post(client, "donations", gift_input(str(campaign["id"]), str(fund["id"])), 201)
    with alumni_db.begin() as conn:
        conn.execute(
            text("""
                INSERT INTO donor_segments
                    (id, tenant_id, name, alumnus_ids, reasons, decision, created_at)
                VALUES ('segment', 'ten-nb', 'Giving', ARRAY[:a,:b], ARRAY['History'], 'pending', now()),
                       ('empty-segment', 'ten-nb', 'Giving', ARRAY[:b], ARRAY['History'], 'pending', now())
            """),
            {"a": alumnus["id"], "b": other["id"]},
        )
        conn.execute(
            text("""
                INSERT INTO appeal_drafts
                    (id, tenant_id, campaign_id, locale, subject, body, reasons, decision, created_at)
                VALUES ('draft', 'ten-nb', :campaign, 'en', 'Appeal', 'Sample', ARRAY['History'], 'pending', now())
            """),
            {"campaign": campaign["id"]},
        )
        conn.execute(
            text("""
            INSERT INTO endowment_funds
                (id, tenant_id, name, purpose, restricted, currency, corpus, created_at)
            VALUES ('foreign-fund', 'ten-rv', 'Foreign', 'Books', false, 'INR', 0, now())
        """)
        )
    for path in (
        "alumni?status=active&graduationYear=2025&consentToContact=true",
        "alumni-events?status=draft&mode=in_person",
        "endowment-funds",
        f"campaigns?status=live&fundId={fund['id']}",
        f"donations?method=cash&campaignId={campaign['id']}&fundId={fund['id']}",
        "donor-segments?decision=pending",
        f"appeal-drafts?decision=pending&campaignId={campaign['id']}",
    ):
        response = client.get(API + path)
        assert response.status_code == 200, response.text
        assert response.json()["total"] == 1
    rows = client.get(API + "alumni").json()["items"]
    assert [r["id"] for r in rows] == [other["id"], alumnus["id"]]
    assert rows[0]["email"] is None and rows[0]["phone"] is None
    assert rows[1]["email"] == alumnus_input()["email"]
    segment = client.get(API + "donor-segments").json()["items"][0]
    assert segment["alumnusIds"] == [alumnus["id"]]
    assert segment["aiGenerated"] is True
    for path in (
        "alumni?status=unknown",
        "alumni?graduationYear=1899",
        "alumni?consentToContact=yes",
        "alumni-events?mode=unknown",
        "alumni-events?status=unknown",
        "campaigns?status=unknown",
        "campaigns?fundId=",
        "donations?method=unknown",
        "donor-segments?decision=unknown",
        "appeal-drafts?decision=unknown",
    ):
        response = client.get(API + path)
        assert response.status_code == 400, response.text
        assert "Invalid filter value" in response.text
    for path in ("campaigns?fundId=foreign-fund", "donations?fundId=unknown", "appeal-drafts?campaignId=unknown"):
        assert client.get(API + path).status_code == 404
    for table, changes in (
        (
            "alumni",
            (
                "name = ' '",
                "graduation_year = 1899",
                "email = 'bad'",
                "phone = 'bad'",
                "city = ' '",
                "country = 'in'",
                "employer = ' '",
                "status = 'bad'",
                "updated_at = created_at - interval '1 day'",
            ),
        ),
        (
            "alumni_events",
            (
                "title = ' '",
                "mode = 'bad'",
                "venue = ' '",
                "capacity = 0",
                "status = 'bad'",
            ),
        ),
        ("endowment_funds", ("name = ' '", "purpose = ' '", "currency = 'inr'", "corpus = -1")),
        (
            "campaigns",
            (
                "title = ' '",
                "goal = 0",
                "currency = 'inr'",
                "ends_on = starts_on - 1",
                "status = 'unknown'",
                "updated_at = created_at - interval '1 day'",
            ),
        ),
        (
            "donor_segments",
            (
                "name = ' '",
                "alumnus_ids = ARRAY[]::text[]",
                "alumnus_ids = ARRAY['a','a']",
                "alumnus_ids = ARRAY['a/b']",
                "reasons = ARRAY[' ']",
                "decision = 'unknown'",
                "decision = 'accepted'",
                "decided_at = now()",
            ),
        ),
        (
            "appeal_drafts",
            (
                "locale = 'bad_locale'",
                "subject = ' '",
                "body = ' '",
                "reasons = ARRAY[' '] ",
                "decision = 'unknown'",
                "decision = 'edited'",
                "decided_at = now()",
            ),
        ),
    ):
        for change in changes:
            with pytest.raises(IntegrityError), alumni_db.begin() as conn:
                conn.execute(text(f"UPDATE {table} SET {change}"))  # noqa: S608
    with alumni_db.begin() as conn:
        rows = conn.execute(
            text("""
            SELECT target_id, target_type, changes FROM audit_events
            WHERE tenant_id = 'ten-nb' AND action = 'm70.donation.read'
        """)
        ).all()
        assert len(rows) == 1
        assert rows[0].target_id is None and rows[0].target_type == "donation"
        assert rows[0].changes == []
        conn.execute(text("UPDATE entitlements SET enabled = false WHERE tenant_id = 'ten-nb' AND module_id = 'M70'"))
    assert client.get(API + "alumni").status_code == 403


def test_grants_and_checks(client: TestClient, kc: FakeKeycloak, alumni_db: Engine, test_db: DbUrls) -> None:
    manager(client, kc)
    with alumni_db.begin() as conn:
        learner = tenant_ids(conn, TENANT_A)["learner"]
    alumnus = post(client, "alumni", alumnus_input(learner), 201)
    post(client, "alumni-events", event_input(), 201)
    post(client, "donations", gift_input(), 201)
    for table, change in (
        ("alumni", "status = 'deceased', consent_to_contact = true, consent_at = now()"),
        ("alumni", "consent_to_contact = true"),
        ("alumni_events", "venue = NULL"),
        ("alumni_events", "ends_at = starts_at"),
        ("donations", "refunded_at = received_at - interval '1 day'"),
    ):
        with pytest.raises(IntegrityError), alumni_db.begin() as conn:
            conn.execute(text(f"UPDATE {table} SET {change}"))  # noqa: S608
    with pytest.raises(IntegrityError), alumni_db.begin() as conn:
        conn.execute(
            text("""
            INSERT INTO alumni
            SELECT 'duplicate', tenant_id, person_id, learner_id, name, graduation_year, programme_id,
                email, phone, consent_to_contact, consent_at, city, country, employer, status, created_at, updated_at
            FROM alumni
        """)
        )
    for donor, amount, method, reference in (
        (alumnus["id"], 100, "cash", None),
        (None, 0, "cash", None),
        (None, 100, "online", None),
        (None, 100, "cash", "reference"),
        (None, 9007199254740992, "cash", None),
    ):
        with pytest.raises(IntegrityError), alumni_db.begin() as conn:
            conn.execute(
                text("""
                    INSERT INTO donations
                        (id, tenant_id, alumnus_id, donor_name, amount, currency, method,
                         provider_reference, anonymous, received_at)
                    VALUES ('invalid-gift', 'ten-nb', :donor, 'Sample', :amount, 'INR',
                            :method, :reference, false, now())
                """),
                {"donor": donor, "amount": amount, "method": method, "reference": reference},
            )
    engine = create_engine(test_db.app_url)
    try:
        for table in TABLES:
            with pytest.raises(DBAPIError), engine.begin() as conn:
                conn.execute(text("SELECT set_config('app.tenant_id', 'ten-nb', true)"))
                conn.execute(text(f"DELETE FROM {table}"))  # noqa: S608
        for statement in (
            "INSERT INTO donor_segments SELECT * FROM donor_segments",
            "INSERT INTO appeal_drafts SELECT * FROM appeal_drafts",
            "UPDATE donations SET amount = 1",
            "TRUNCATE donations",
        ):
            with pytest.raises(DBAPIError), engine.begin() as conn:
                conn.execute(text("SELECT set_config('app.tenant_id', 'ten-nb', true)"))
                conn.execute(text(statement))
    finally:
        engine.dispose()
    for statement in ("DELETE FROM donations", "TRUNCATE donations", "UPDATE donations SET amount = 1"):
        with pytest.raises(DBAPIError), alumni_db.begin() as conn:
            conn.execute(text(statement))
    with alumni_db.begin() as conn:
        conn.execute(text("UPDATE donations SET refunded_at = now()"))
    with pytest.raises(DBAPIError), alumni_db.begin() as conn:
        conn.execute(text("UPDATE donations SET refunded_at = now()"))


def test_read_order(client: TestClient, kc: FakeKeycloak, alumni_db: Engine) -> None:
    manager(client, kc)
    older_event = post(client, "alumni-events", event_input(), 201)
    newer_event = post(
        client,
        "alumni-events",
        {**event_input(), "startsAt": "2027-01-01T10:00:00Z", "endsAt": "2027-01-01T12:00:00Z"},
        201,
    )
    later_fund = post(client, "endowment-funds", fund_input(), 201)
    earlier_fund = post(client, "endowment-funds", {**fund_input(), "name": "Arts fund"}, 201)
    older_campaign = post(client, "campaigns", campaign_input(), 201)
    newer_campaign = post(client, "campaigns", {**campaign_input(), "startsOn": "2026-06-01"}, 201)
    older_gift = post(client, "donations", gift_input(), 201)
    newer_gift = post(client, "donations", {**gift_input(), "receivedAt": "2025-02-01T00:00:00Z"}, 201)
    for path, first, second in (
        ("alumni-events", newer_event, older_event),
        ("endowment-funds", earlier_fund, later_fund),
        ("campaigns", newer_campaign, older_campaign),
        ("donations", newer_gift, older_gift),
    ):
        response = client.get(API + path)
        assert response.status_code == 200, response.text
        assert [row["id"] for row in response.json()["items"]] == [first["id"], second["id"]]


def test_migration_round_trip(postgres: None) -> None:
    name = f"nexus_test_{uuid4().hex[:8]}"
    url, password = create_test_database(name)
    try:
        migrate(url, password)
        engine = create_engine(url)
        try:
            assert set(TABLES) <= set(inspect(engine).get_table_names())
            downgrade(url, password, "0114_international")
            assert not set(TABLES) & set(inspect(engine).get_table_names())
            migrate(url, password)
            assert set(TABLES) <= set(inspect(engine).get_table_names())
        finally:
            engine.dispose()
    finally:
        drop_test_database(name)
