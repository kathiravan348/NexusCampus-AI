"""Real PostgreSQL tests for aid scope, encryption and database constraints."""

import asyncio
import secrets
from base64 import b64decode, b64encode
from collections.abc import Iterator
from typing import cast

import pytest
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from fastapi import FastAPI
from fastapi.testclient import TestClient
from psycopg.errors import CheckViolation
from sqlalchemy import Engine, MetaData, create_engine, inspect, select, text
from sqlalchemy.exc import IntegrityError

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.models import Base
from nexus.core.vault import Vault, key_name
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls, create_test_database, downgrade, drop_test_database, migrate
from tests.db.m87 import APPLICATIONS, INCOME, MEANS_TESTS, PROGRAMMES, SPONSORS, STATEMENT, TABLES, seal, seed
from tests.fake_keycloak import FakeKeycloak

SPONSOR_ROUTE = "/api/v1/aid-sponsors"
PROGRAMME_ROUTE = "/api/v1/aid-programmes"
APPLICATION_ROUTE = "/api/v1/aid-applications"
MEANS_ROUTE = "/api/v1/aid-means-tests"
FIRST = "m87-rv-application-1"
SECOND = "m87-rv-application-2"
THIRD = "m87-rv-application-3"
OTHER = "m87-nb-application-1"


def _vault(client: TestClient) -> Vault:
    return cast(Vault, cast(FastAPI, client.app).state.vault)


@pytest.fixture
def aid(test_db: DbUrls, client: TestClient) -> Iterator[Engine]:
    cipher = FieldCipher(_vault(client))
    engine = create_engine(test_db.owner_url)
    try:
        with engine.begin() as conn:
            conn.execute(text("UPDATE tenants SET region = 'in' WHERE id = 'ten-rv'"))
            for suffix in ("rv", "nb"):
                seed(conn, suffix, asyncio.run(seal(cipher, f"ten-{suffix}")))
        yield engine
    finally:
        with engine.begin() as conn:
            for table in reversed(TABLES):
                conn.execute(table.delete().where(table.c.id.like("m87-%")))
            conn.execute(text("DELETE FROM learners WHERE id LIKE 'm87-%'"))
            conn.execute(text("UPDATE tenants SET region = 'eu' WHERE id = 'ten-rv'"))
        engine.dispose()


def _sign_in(client: TestClient, kc: FakeKeycloak, email: str, sub: str) -> None:
    sign_in(client, kc, organization=["ten-rv"], email=email, sub=sub)


def _ids(client: TestClient, route: str) -> list[str]:
    response = client.get(route)
    assert response.status_code == 200, response.text
    return [row["id"] for row in response.json()["items"]]


@pytest.mark.usefixtures("aid")
def test_manager_reads_all_five_routes(client: TestClient, kc: FakeKeycloak) -> None:
    _sign_in(client, kc, "helen.carter@riverside.example.edu", "kc-helen")
    assert _ids(client, SPONSOR_ROUTE) == ["m87-rv-sponsor"]
    assert _ids(client, PROGRAMME_ROUTE) == ["m87-rv-programme"]
    assert _ids(client, APPLICATION_ROUTE) == [FIRST, SECOND, THIRD]
    programme = client.get(PROGRAMME_ROUTE).json()["items"][0]
    assert programme["renewal"] == {"minGpa": 3.25, "minAttendancePercent": 85}
    detail = client.get(f"{APPLICATION_ROUTE}/{FIRST}").json()
    assert detail["statement"] == STATEMENT and detail["documentFileIds"] == ["fixture-opaque-document"]
    assert "clientId" not in detail
    page = client.get(APPLICATION_ROUTE, params={"page": 2, "pageSize": 1}).json()
    assert (page["total"], page["page"], page["pageSize"], page["items"][0]["id"]) == (3, 2, 1, SECOND)
    assert _ids(client, MEANS_ROUTE) == ["m87-rv-means"]
    filtered = client.get(MEANS_ROUTE, params={"applicationId": f"\ufeff{FIRST} "}).json()["items"]
    assert len(filtered) == 1 and filtered[0]["annualHouseholdIncome"] == INCOME
    assert filtered[0]["evidenceFileIds"] == ["fixture-opaque-evidence"]
    assert client.get(MEANS_ROUTE, params={"applicationId": SECOND}).json()["items"] == []
    for item in ("missing", OTHER):
        assert client.get(MEANS_ROUTE, params={"applicationId": item}).status_code == 404
        assert client.get(f"{APPLICATION_ROUTE}/{item}").status_code == 404


@pytest.mark.usefixtures("aid")
@pytest.mark.parametrize(
    ("email", "sub", "visible"),
    [
        ("grace.bennett@family.test", "kc-grace", [FIRST, SECOND]),
        ("oliver.bennett@riverside.example.edu", "kc-oliver", [FIRST]),
    ],
)
def test_applicant_scope(client: TestClient, kc: FakeKeycloak, email: str, sub: str, visible: list[str]) -> None:
    _sign_in(client, kc, email, sub)
    assert client.get(SPONSOR_ROUTE).status_code == 403
    assert _ids(client, PROGRAMME_ROUTE) == ["m87-rv-programme"]
    assert _ids(client, APPLICATION_ROUTE) == visible
    assert client.get(f"{APPLICATION_ROUTE}/{FIRST}").json()["statement"] == STATEMENT
    for row_id in {SECOND, THIRD, OTHER} - set(visible):
        assert client.get(f"{APPLICATION_ROUTE}/{row_id}").status_code == 404
    assert client.get(MEANS_ROUTE, params={"applicationId": FIRST}).status_code == 403


def test_enabled_module_required_on_all_reads(client: TestClient, kc: FakeKeycloak, aid: Engine) -> None:
    routes = (SPONSOR_ROUTE, PROGRAMME_ROUTE, APPLICATION_ROUTE, f"{APPLICATION_ROUTE}/{FIRST}", MEANS_ROUTE)
    assert all(client.get(route).status_code == 401 for route in routes)
    _sign_in(client, kc, "helen.carter@riverside.example.edu", "kc-helen")
    switch = text("UPDATE entitlements SET enabled = :enabled WHERE tenant_id = 'ten-rv' AND module_id = 'M87'")
    with aid.begin() as conn:
        conn.execute(switch, {"enabled": False})
    try:
        for route in routes:
            response = client.get(route)
            assert response.status_code == 403 and response.json()["error"]["code"] == "module_disabled"
    finally:
        with aid.begin() as conn:
            conn.execute(switch, {"enabled": True})


def _tamper(stored: str) -> str:
    envelope, payload = stored.rsplit(":", 1)
    content = bytearray(b64decode(payload))
    content[-1] ^= 1
    return f"{envelope}:{b64encode(content).decode()}"


@pytest.mark.parametrize("invalid_income", [None, "-1", "9007199254740992"])
def test_sealed_values_fail_closed(
    client: TestClient, kc: FakeKeycloak, aid: Engine, invalid_income: str | None
) -> None:
    cipher = FieldCipher(_vault(client))
    with aid.begin() as conn:
        statement = conn.scalar(select(APPLICATIONS.c.statement).where(APPLICATIONS.c.id == FIRST))
        income = conn.scalar(select(MEANS_TESTS.c.annual_household_income).where(MEANS_TESTS.c.id == "m87-rv-means"))
        assert isinstance(statement, str) and statement.startswith("v1:") and STATEMENT not in statement
        assert isinstance(income, str) and income.startswith("v1:") and str(INCOME) not in income
        conn.execute(APPLICATIONS.update().where(APPLICATIONS.c.id == FIRST).values(statement=_tamper(statement)))
        invalid = _tamper(income)
        if invalid_income is not None:
            invalid = asyncio.run(
                cipher.encrypt(
                    key_name("ten-rv", "tenant_data"), "aid_means_tests.annual_household_income", invalid_income
                )
            )
        conn.execute(
            MEANS_TESTS.update().where(MEANS_TESTS.c.id == "m87-rv-means").values(annual_household_income=invalid)
        )
    _sign_in(client, kc, "helen.carter@riverside.example.edu", "kc-helen")
    assert client.get(f"{APPLICATION_ROUTE}/{FIRST}").json()["statement"] is None
    assert client.get(MEANS_ROUTE).json()["items"][0]["annualHouseholdIncome"] is None


def test_database_constraints(aid: Engine) -> None:
    for table, row_id, data in (
        (SPONSORS, "m87-rv-sponsor", {"name": ""}),
        (SPONSORS, "m87-rv-sponsor", {"kind": "unknown"}),
        (SPONSORS, "m87-rv-sponsor", {"external_ref": "  "}),
        (SPONSORS, "m87-rv-sponsor", {"contact_email": "invalid"}),
        (PROGRAMMES, "m87-rv-programme", {"code": "lower"}),
        (PROGRAMMES, "m87-rv-programme", {"name": "  "}),
        (PROGRAMMES, "m87-rv-programme", {"kind": "unknown"}),
        (PROGRAMMES, "m87-rv-programme", {"currency": "inr"}),
        (PROGRAMMES, "m87-rv-programme", {"max_award_amount": 0}),
        (PROGRAMMES, "m87-rv-programme", {"budget_amount": 1}),
        (PROGRAMMES, "m87-rv-programme", {"closes_on": "2025-12-31"}),
        (PROGRAMMES, "m87-rv-programme", {"renewal": {"minGpa": 3.251, "minAttendancePercent": 85}}),
        (PROGRAMMES, "m87-rv-programme", {"renewal": {"minGpa": None}}),
        (APPLICATIONS, FIRST, {"programme_id": "m87-nb-programme"}),
        (APPLICATIONS, FIRST, {"learner_id": "m87-nb-jordan"}),
        (APPLICATIONS, FIRST, {"academic_year_id": "cal-nb-2026"}),
        (APPLICATIONS, FIRST, {"submitted_at": None}),
        (APPLICATIONS, FIRST, {"submitted_at": "2025-01-01T00:00:00Z"}),
        (APPLICATIONS, FIRST, {"status": "draft"}),
        (APPLICATIONS, FIRST, {"decided_at": "2026-12-12T07:00:00Z"}),
        (APPLICATIONS, FIRST, {"decided_by_staff_profile_id": "rp-rv-helen-staff"}),
        (
            APPLICATIONS,
            FIRST,
            {
                "status": "rejected",
                "decided_at": "2026-12-12T07:00:00Z",
                "decided_by_staff_profile_id": "rp-rv-helen-staff",
            },
        ),
        (APPLICATIONS, FIRST, {"document_file_ids": ["duplicate", "duplicate"]}),
        (APPLICATIONS, FIRST, {"statement": "plaintext"}),
        (APPLICATIONS, FIRST, {"statement": "v1:plaintext"}),
        (APPLICATIONS, FIRST, {"statement": "v1:1:A:100"}),
        (APPLICATIONS, FIRST, {"statement": "v1:1:=:===="}),
        (APPLICATIONS, FIRST, {"status": "invalid"}),
        (APPLICATIONS, FIRST, {"decision_note": "Plain decision note"}),
        (APPLICATIONS, FIRST, {"updated_at": "2025-01-01T00:00:00Z"}),
        (APPLICATIONS, FIRST, {"document_file_ids": ["t/ten-rv/m87/private-key"]}),
        (MEANS_TESTS, "m87-rv-means", {"annual_household_income": "100"}),
        (MEANS_TESTS, "m87-rv-means", {"annual_household_income": "v1:100"}),
        (MEANS_TESTS, "m87-rv-means", {"assessed_at": "2025-01-01T00:00:00Z"}),
        (MEANS_TESTS, "m87-rv-means", {"income_band": "unknown"}),
        (MEANS_TESTS, "m87-rv-means", {"currency": "inr"}),
        (MEANS_TESTS, "m87-rv-means", {"evidence_file_ids": ["https://example.test/fixture"]}),
        (MEANS_TESTS, "m87-rv-means", {"dependants": 3}),
        (MEANS_TESTS, "m87-rv-means", {"household_size": 0}),
        (MEANS_TESTS, "m87-rv-means", {"application_id": OTHER}),
    ):
        with pytest.raises(IntegrityError), aid.begin() as conn:
            conn.execute(table.update().where(table.c.id == row_id).values(data))


def test_decision_and_assessor_constraints(aid: Engine) -> None:
    decided = {
        "status": "approved",
        "decided_by_staff_profile_id": "rp-rv-helen-staff",
        "decided_at": "2026-12-12T07:00:00Z",
    }
    for table, row_id, data, constraint in (
        (APPLICATIONS, FIRST, {**decided, "decided_at": None}, "ck_aid_applications_decided_at_present"),
        (APPLICATIONS, FIRST, {**decided, "decided_by_staff_profile_id": None}, "ck_aid_applications_decider_present"),
        (APPLICATIONS, FIRST, {**decided, "decided_at": "2026-12-12T05:00:00Z"}, "ck_aid_applications_timeline_valid"),
        (
            APPLICATIONS,
            FIRST,
            {**decided, "decided_by_staff_profile_id": "rp-rv-oliver-learner"},
            "ck_aid_applications_decider_staff",
        ),
        (
            MEANS_TESTS,
            "m87-rv-means",
            {"assessed_by_staff_profile_id": "rp-rv-oliver-learner"},
            "ck_aid_means_tests_assessor_staff",
        ),
    ):
        with pytest.raises(IntegrityError) as failure, aid.begin() as conn:
            conn.execute(table.update().where(table.c.id == row_id).values(data))
        assert isinstance(failure.value.orig, CheckViolation)
        assert failure.value.orig.diag.constraint_name == constraint


@pytest.mark.usefixtures("aid")
def test_rls_and_grants(test_db: DbUrls) -> None:
    engine = create_engine(test_db.app_url)
    try:
        with engine.begin() as conn:
            for tenant_id in ("", "ten-rv", "ten-nb"):
                conn.execute(text("SELECT set_config('app.tenant_id', :tenant, true)"), {"tenant": tenant_id})
                for table in TABLES:
                    assert conn.scalars(select(table.c.tenant_id).distinct()).all() == (
                        [tenant_id] if tenant_id else []
                    )
                    flags = conn.execute(
                        text(
                            "SELECT relrowsecurity, relforcerowsecurity, has_table_privilege(oid, 'SELECT'), "
                            "has_table_privilege(oid, 'INSERT'), has_table_privilege(oid, 'UPDATE'), "
                            "has_table_privilege(oid, 'DELETE') FROM pg_class WHERE oid = to_regclass(:table)"
                        ),
                        {"table": table.name},
                    ).one()
                    assert tuple(flags) == (True, True, True, table is APPLICATIONS, table is APPLICATIONS, False)
    finally:
        engine.dispose()


def test_migration_round_trip(postgres: None) -> None:
    name = f"nexus_test_{secrets.token_hex(4)}"
    url, password = create_test_database(name)
    engine = create_engine(url)
    tables = {table.name for table in TABLES}
    try:
        migrate(url, password)
        downgrade(url, password, "0087_service_desk")
        assert tables.isdisjoint(inspect(engine).get_table_names())
        migrate(url, password)
        assert tables <= set(inspect(engine).get_table_names())
        metadata = MetaData(naming_convention=Base.metadata.naming_convention)
        for table in Base.metadata.sorted_tables:
            table.to_metadata(metadata)
        with engine.connect() as conn:
            context = MigrationContext.configure(
                conn, opts={"include_name": lambda name, kind, _: kind != "table" or name in tables}
            )
            context.opts["include_object"] = lambda obj, name, kind, reflected, compare: (
                kind != "table" or name in tables
            )
            assert compare_metadata(context, metadata) == []
    finally:
        engine.dispose()
        drop_test_database(name)
