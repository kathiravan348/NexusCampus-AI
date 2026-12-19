"""M69 read and database checks."""

from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, inspect, text
from sqlalchemy.exc import DBAPIError, IntegrityError

from tests.db.conftest import DbUrls, create_test_database, downgrade, drop_test_database, migrate
from tests.db.m52 import manager, post
from tests.db.m60 import API, TENANT_A, TENANT_B, tenant_ids
from tests.db.m64 import activities_db as activities_db
from tests.db.m69 import TABLES, agreement_input, profile_input, visa_input
from tests.db.m69 import international_db as international_db
from tests.fake_keycloak import FakeKeycloak


def test_reads(client: TestClient, kc: FakeKeycloak, international_db: Engine) -> None:
    manager(client, kc)
    with international_db.begin() as conn:
        learner = tenant_ids(conn, TENANT_A)["learner"]
        conn.execute(
            text("""
                INSERT INTO exchange_agreements
                    (id, tenant_id, partner_name, partner_country, direction, starts_on, ends_on,
                     seats_per_year, credit_system, status, created_at)
                VALUES ('m69-other', :tenant, 'Other', 'IN', 'inbound', '2026-01-01', '2090-01-01',
                    20, 'ects', 'draft', now())
            """),
            {"tenant": TENANT_B},
        )
    profile = post(client, "international-profiles", profile_input(learner), 201)
    post(client, "visa-records", visa_input(learner), 201)
    agreement = post(client, "exchange-agreements", agreement_input(), 201)
    for path, total in (
        ("international-profiles?sponsor=self", 1),
        (f"visa-records?learnerId={learner}&status=planned", 1),
        ("exchange-agreements?direction=inbound", 1),
        (f"exchange-enrolments?agreementId={agreement['id']}", 0),
        ("credit-transfers?status=requested", 0),
        ("mobility-checklists?decision=pending", 0),
    ):
        response = client.get(API + path)
        assert response.status_code == 200, response.text
        assert response.json()["total"] == total
    assert client.get(API + f"international-profiles/{profile['id']}").json() == profile
    assert client.get(API + "visa-records").json()["items"][0]["conditions"] == "Private note"
    for path, field in (
        ("international-profiles?sponsor=unknown", "sponsor"),
        ("visa-records?status=unknown", "status"),
        ("exchange-agreements?direction=unknown", "direction"),
        ("exchange-enrolments?status=unknown", "status"),
        ("credit-transfers?status=unknown", "status"),
        ("mobility-checklists?decision=unknown", "decision"),
    ):
        response = client.get(API + path)
        assert response.status_code == 400, response.text
        assert f'"path":"{field}"' in response.text
        assert '"message":"Invalid filter value"' in response.text
    for path in (
        "international-profiles/unknown",
        "visa-records?learnerId=unknown",
        "exchange-enrolments?agreementId=unknown",
        "exchange-enrolments?agreementId=m69-other",
    ):
        assert client.get(API + path).status_code == 404
    cases = (
        (
            "international_profiles",
            (
                "nationality = 'in'",
                "second_nationality = 'invalid'",
                "second_nationality = nationality",
                "passport_last4 = 'ABCDE'",
                "passport_file_ids = ARRAY['a','b','c','d']",
                "passport_file_ids = ARRAY['a','a']",
                "passport_file_ids = ARRAY['a/b']",
                "sponsor = 'unknown'",
                "updated_at = created_at - interval '1 day'",
            ),
        ),
        (
            "visa_records",
            (
                "country = 'invalid'",
                "kind = 'unknown'",
                "reference_last4 = 'ABCDE'",
                "status = 'unknown'",
                "status = 'granted'",
                "status = 'granted', issued_on = '2027-01-01', expires_on = '2026-01-01'",
                "issued_on = '2027-01-01'",
                "expires_on = '2027-01-01'",
                "conditions = 'plain'",
                "file_ids = ARRAY['a','b','c','d','e','f']",
                "file_ids = ARRAY['a','a']",
                "updated_at = created_at - interval '1 day'",
            ),
        ),
        (
            "exchange_agreements",
            (
                "partner_name = ' '",
                "partner_country = 'invalid'",
                "direction = 'unknown'",
                "ends_on = starts_on",
                "seats_per_year = 501",
                "credit_system = 'unknown'",
                "status = 'unknown'",
            ),
        ),
    )
    for table, changes in cases:
        for change in changes:
            with pytest.raises(IntegrityError), international_db.begin() as conn:
                conn.execute(text(f"UPDATE {table} SET {change}"))  # noqa: S608
    with pytest.raises(IntegrityError), international_db.begin() as conn:
        conn.execute(
            text("""
                INSERT INTO international_profiles
                SELECT 'duplicate', tenant_id, learner_id, nationality, second_nationality, passport_last4,
                    passport_expires_on, passport_file_ids, sponsor, arrival_on, created_at, updated_at
                FROM international_profiles
            """)
        )
    with international_db.begin() as conn:
        assert conn.scalar(text("SELECT conditions FROM visa_records")) != "Private note"
        audited = set(
            conn.execute(
                text("""
                    SELECT target_type, target_id FROM audit_events
                    WHERE tenant_id = 'ten-nb' AND action = 'm69.international.read'
                """)
            ).all()
        )
        assert {
            ("internationalProfile", None),
            ("internationalProfile", profile["id"]),
            ("visaRecord", None),
            ("creditTransfer", None),
        } <= audited
        conn.execute(text("UPDATE entitlements SET enabled = false WHERE tenant_id = 'ten-nb' AND module_id = 'M69'"))
    assert client.get(API + "international-profiles").status_code == 403


def test_read_order(client: TestClient, kc: FakeKeycloak, international_db: Engine) -> None:
    manager(client, kc)
    with international_db.begin() as conn:
        learner = tenant_ids(conn, TENANT_A)["learner"]
    post(client, "international-profiles", profile_input(learner), 201)
    planned = post(client, "visa-records", visa_input(learner), 201)
    granted = post(
        client,
        "visa-records",
        {**visa_input(learner), "status": "granted", "issuedOn": "2026-01-01", "expiresOn": "2027-01-01"},
        201,
    )
    assert [row["id"] for row in client.get(API + "visa-records").json()["items"]] == [
        granted["id"],
        planned["id"],
    ]
    older = post(client, "exchange-agreements", agreement_input(), 201)
    newer = post(client, "exchange-agreements", {**agreement_input(), "startsOn": "2027-01-01"}, 201)
    assert [row["id"] for row in client.get(API + "exchange-agreements?status=draft").json()["items"]] == [
        newer["id"],
        older["id"],
    ]


def test_grants(test_db: DbUrls, international_db: Engine) -> None:
    engine = create_engine(test_db.app_url)
    try:
        for table in TABLES:
            with pytest.raises(DBAPIError), engine.begin() as conn:
                conn.execute(text("SELECT set_config('app.tenant_id', 'ten-nb', true)"))
                conn.execute(text(f"DELETE FROM {table}"))  # noqa: S608
        with pytest.raises(DBAPIError), engine.begin() as conn:
            conn.execute(text("INSERT INTO mobility_checklists SELECT * FROM mobility_checklists"))
    finally:
        engine.dispose()


def test_migration_round_trip(postgres: None) -> None:
    name = f"nexus_test_{uuid4().hex[:8]}"
    url, password = create_test_database(name)
    try:
        migrate(url, password)
        engine = create_engine(url)
        try:
            assert set(TABLES) <= set(inspect(engine).get_table_names())
            downgrade(url, password, "0113_internships")
            assert not set(TABLES) & set(inspect(engine).get_table_names())
            migrate(url, password)
            assert set(TABLES) <= set(inspect(engine).get_table_names())
        finally:
            engine.dispose()
    finally:
        drop_test_database(name)
