"""Real PostgreSQL tests for M87 awards, renewals, disbursements, sponsor reports and AI matches."""

import asyncio
import json
import secrets
from base64 import b64decode, b64encode
from collections.abc import Iterator, Mapping
from typing import cast

import pytest
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from fastapi import FastAPI
from fastapi.testclient import TestClient
from psycopg.errors import CheckViolation, ForeignKeyViolation
from sqlalchemy import Engine, MetaData, Table, create_engine, inspect, select, text
from sqlalchemy.exc import IntegrityError

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.models import Base
from nexus.core.vault import Vault, key_name
from tests.db import m87 as fx
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls, create_test_database, downgrade, drop_test_database, migrate
from tests.fake_keycloak import FakeKeycloak

AWARD_ROUTE = "/api/v1/aid-awards"
RENEWAL_ROUTE = "/api/v1/aid-renewal-checks"
DISBURSEMENT_ROUTE = "/api/v1/aid-disbursements"
REPORT_ROUTE = "/api/v1/aid-sponsor-reports"
MATCH_ROUTE = "/api/v1/aid-eligibility-matches"
ROUTES = (AWARD_ROUTE, RENEWAL_ROUTE, DISBURSEMENT_ROUTE, REPORT_ROUTE, MATCH_ROUTE)


def _vault(client: TestClient) -> Vault:
    return cast(Vault, cast(FastAPI, client.app).state.vault)


@pytest.fixture
def awards_db(test_db: DbUrls, client: TestClient) -> Iterator[Engine]:
    cipher = FieldCipher(_vault(client))
    engine = create_engine(test_db.owner_url)
    try:
        with engine.begin() as conn:
            conn.execute(text("UPDATE tenants SET region = 'in' WHERE id = 'ten-rv'"))
            for suffix in ("rv", "nb"):
                fx.seed(conn, suffix, asyncio.run(fx.seal(cipher, f"ten-{suffix}")))
                tenant = f"ten-{suffix}"
                note = asyncio.run(fx.seal_renewal_note(cipher, tenant))
                fx.seed_awards(conn, suffix, asyncio.run(fx.seal_reasons(cipher, tenant)), note)
        yield engine
    finally:
        with engine.begin() as conn:
            for table in reversed(fx.AWARD_TABLES):
                conn.execute(table.delete().where(table.c.id.like("m87-%")))
            conn.execute(fx.INVOICES.delete().where(fx.INVOICES.c.id.like("m87-%")))
            for table in reversed(fx.TABLES):
                conn.execute(table.delete().where(table.c.id.like("m87-%")))
            conn.execute(text("DELETE FROM learners WHERE id LIKE 'm87-%'"))
            conn.execute(text("UPDATE tenants SET region = 'eu' WHERE id = 'ten-rv'"))
        engine.dispose()


def _sign_in(client: TestClient, kc: FakeKeycloak, email: str, sub: str) -> None:
    sign_in(client, kc, organization=["ten-rv"], email=email, sub=sub)


def _ids(client: TestClient, route: str, params: dict[str, str] | None = None) -> list[str]:
    response = client.get(route, params=params)
    assert response.status_code == 200, response.text
    return [row["id"] for row in response.json()["items"]]


@pytest.mark.usefixtures("awards_db")
def test_manager_reads_all_five_award_routes_and_filters(client: TestClient, kc: FakeKeycloak) -> None:
    _sign_in(client, kc, "helen.carter@riverside.example.edu", "kc-helen")
    cases = (
        (AWARD_ROUTE, "programmeId", "m87-rv-programme", "m87-nb-programme", "m87-rv-award"),
        (RENEWAL_ROUTE, "awardId", "m87-rv-award", "m87-nb-award", "m87-rv-renewal"),
        (DISBURSEMENT_ROUTE, "awardId", "m87-rv-award", "m87-nb-award", "m87-rv-disbursement"),
        (REPORT_ROUTE, "sponsorId", "m87-rv-sponsor", "m87-nb-sponsor", "m87-rv-report"),
        (MATCH_ROUTE, "applicationId", "m87-rv-application-1", "m87-nb-application-1", "m87-rv-match"),
    )
    for route, param_name, own_id, other_id, expected_id in cases:
        assert _ids(client, route) == [expected_id]
        assert _ids(client, route, {param_name: f"\ufeff{own_id} "}) == [expected_id]
        for bad_id in ("missing", other_id):
            assert client.get(route, params={param_name: bad_id}).status_code == 404

    assert client.get(MATCH_ROUTE, params={"applicationId": "m87-rv-application-2"}).json()["items"] == []
    renewal = client.get(RENEWAL_ROUTE).json()["items"][0]
    assert renewal["gpa"] == 3.75 and renewal["attendancePercent"] == 92
    disbursement = client.get(DISBURSEMENT_ROUTE).json()["items"][0]
    assert disbursement["feeInvoiceId"] == "m87-rv-invoice" and disbursement["method"] == "fee_credit"
    report = client.get(REPORT_ROUTE).json()["items"][0]
    assert report["fileId"] == "fixture-opaque-report-file" and report["awardCount"] == 1
    match = client.get(MATCH_ROUTE).json()["items"][0]
    assert match["aiGenerated"] is True and match["reasons"] == fx.REASONS and "updatedAt" not in match


def test_manage_permission_and_module_required(client: TestClient, kc: FakeKeycloak, awards_db: Engine) -> None:
    assert all(client.get(route).status_code == 401 for route in ROUTES)
    _sign_in(client, kc, "oliver.bennett@riverside.example.edu", "kc-oliver")
    assert all(client.get(route).status_code == 403 for route in ROUTES)

    _sign_in(client, kc, "helen.carter@riverside.example.edu", "kc-helen")
    revoke = text(
        "DELETE FROM role_permissions WHERE tenant_id = 'ten-rv' "
        "AND permission_code = 'm87.aid.manage' RETURNING role_id"
    )
    restore = text(
        "INSERT INTO role_permissions (tenant_id, role_id, permission_code) VALUES ('ten-rv', :r, 'm87.aid.manage')"
    )
    with awards_db.begin() as conn:
        saved = conn.execute(revoke).scalars().all()
    try:
        assert client.get("/api/v1/aid-sponsors").status_code == 200
        assert all(client.get(route).status_code == 403 for route in ROUTES)
    finally:
        with awards_db.begin() as conn:
            for role_id in saved:
                conn.execute(restore, {"r": role_id})

    switch = text("UPDATE entitlements SET enabled = :enabled WHERE tenant_id = 'ten-rv' AND module_id = 'M87'")
    with awards_db.begin() as conn:
        conn.execute(switch, {"enabled": False})
    try:
        for route in ROUTES:
            response = client.get(route)
            assert response.status_code == 403 and response.json()["error"]["code"] == "module_disabled"
    finally:
        with awards_db.begin() as conn:
            conn.execute(switch, {"enabled": True})


def _tamper(stored: str) -> str:
    envelope, payload = stored.rsplit(":", 1)
    content = bytearray(b64decode(payload))
    content[-1] ^= 1
    return f"{envelope}:{b64encode(content).decode()}"


@pytest.mark.parametrize(
    "bad_payload",
    [None, "not-json", "[]", json.dumps(["a"] * 6), json.dumps([123]), json.dumps(["  "]), json.dumps(["x" * 301])],
)
def test_reasons_sealed_and_fail_closed(
    client: TestClient, kc: FakeKeycloak, awards_db: Engine, bad_payload: str | None
) -> None:
    cipher = FieldCipher(_vault(client))
    with awards_db.begin() as conn:
        stored = conn.scalar(select(fx.MATCHES.c.reasons).where(fx.MATCHES.c.id == "m87-rv-match"))
        assert isinstance(stored, str) and stored.startswith("v1:") and fx.REASONS[0] not in stored
        replacement = _tamper(stored)
        if bad_payload is not None:
            replacement = asyncio.run(
                cipher.encrypt(key_name("ten-rv", "tenant_data"), "aid_eligibility_matches.reasons", bad_payload)
            )
        conn.execute(fx.MATCHES.update().where(fx.MATCHES.c.id == "m87-rv-match").values(reasons=replacement))
    _sign_in(client, kc, "helen.carter@riverside.example.edu", "kc-helen")
    assert client.get(MATCH_ROUTE).json()["items"][0]["reasons"] is None


def test_renewal_note_sealed_and_fails_closed(client: TestClient, kc: FakeKeycloak, awards_db: Engine) -> None:
    """D190: the note is stored only as ciphertext, read as plain text, and a value that cannot be unsealed is null."""
    with awards_db.begin() as conn:
        stored = conn.scalar(select(fx.RENEWALS.c.note).where(fx.RENEWALS.c.id == "m87-rv-renewal"))
    assert isinstance(stored, str) and stored.startswith("v1:") and fx.RENEWAL_NOTE not in stored
    _sign_in(client, kc, "helen.carter@riverside.example.edu", "kc-helen")
    assert client.get(RENEWAL_ROUTE).json()["items"][0]["note"] == fx.RENEWAL_NOTE
    with awards_db.begin() as conn:  # sealed for another field: cannot be unsealed
        reasons = conn.scalar(select(fx.MATCHES.c.reasons).where(fx.MATCHES.c.id == "m87-rv-match"))
        conn.execute(fx.RENEWALS.update().where(fx.RENEWALS.c.id == "m87-rv-renewal").values(note=reasons))
    assert client.get(RENEWAL_ROUTE).json()["items"][0]["note"] is None


def test_cross_tenant_fee_invoice_refused_by_fk(awards_db: Engine) -> None:
    with pytest.raises(IntegrityError) as failure, awards_db.begin() as conn:
        conn.execute(
            fx.DISBURSEMENTS.update()
            .where(fx.DISBURSEMENTS.c.id == "m87-rv-disbursement")
            .values(fee_invoice_id="m87-nb-invoice")
        )
    assert isinstance(failure.value.orig, ForeignKeyViolation)
    assert failure.value.orig.diag.constraint_name == "fk_aid_disbursements_fee_invoice_id_tenant_id_fee_invoices"


def _assert_checks(engine: Engine, table: Table, row_id: str, cases: Mapping[str, Mapping[str, object]]) -> None:
    for suffix, data in cases.items():
        constraint = f"ck_{table.name}_{suffix}"
        with pytest.raises(IntegrityError) as failure, engine.begin() as conn:
            conn.execute(table.update().where(table.c.id == row_id).values(data))
        assert isinstance(failure.value.orig, CheckViolation), constraint
        assert failure.value.orig.diag.constraint_name == constraint


def test_database_constraints(awards_db: Engine) -> None:
    for table, row_id in (
        (fx.AWARDS, "m87-rv-award"),
        (fx.RENEWALS, "m87-rv-renewal"),
        (fx.DISBURSEMENTS, "m87-rv-disbursement"),
        (fx.REPORTS, "m87-rv-report"),
    ):
        _assert_checks(awards_db, table, row_id, {"updated_at_valid": {"updated_at": "2025-01-01T00:00:00Z"}})
    for table, row_id in (
        (fx.AWARDS, "m87-rv-award"),
        (fx.DISBURSEMENTS, "m87-rv-disbursement"),
        (fx.REPORTS, "m87-rv-report"),
    ):
        _assert_checks(awards_db, table, row_id, {"currency_valid": {"currency": "inr"}})

    dec: dict[str, object] = {
        "decision": "accepted",
        "decided_by_staff_profile_id": "rp-rv-helen-staff",
        "decided_at": "2026-12-12T07:00:00Z",
    }
    draft_clear: dict[str, object] = {
        "status": "closed",
        "file_id": None,
        "shared_by_staff_profile_id": None,
        "shared_at": None,
    }
    _assert_checks(
        awards_db,
        fx.AWARDS,
        "m87-rv-award",
        {
            "amount_valid": {"amount": 0},
            "status_valid": {"status": "unknown"},
            "offerer_staff": {"offered_by_staff_profile_id": "rp-rv-oliver-learner"},
            "responded_at_present": {"status": "offered"},
            "responded_at_valid": {"responded_at": "2026-12-12T05:00:00Z"},
            "award_letter_file_valid": {"award_letter_file_id": "https://bad/path"},
            "end_reason_present": {"status": "ended"},
            "end_reason_sealed": {"status": "ended", "end_reason": "Plain end reason"},
        },
    )
    _assert_checks(
        awards_db,
        fx.RENEWALS,
        "m87-rv-renewal",
        {
            "gpa_valid": {"gpa": 10.5},
            "attendance_valid": {"attendance_percent": 101},
            "result_valid": {"result": "unknown"},
            "decider_present": {"decided_by_staff_profile_id": None},
            "decider_staff": {"decided_by_staff_profile_id": "rp-rv-oliver-learner"},
            "decided_at_present": {"decided_at": None},
            "note_present": {"result": "not_met", "note": None},
            "note_sealed": {"note": "Plain renewal note"},
        },
    )
    _assert_checks(
        awards_db,
        fx.DISBURSEMENTS,
        "m87-rv-disbursement",
        {
            "amount_valid": {"amount": 0},
            "method_valid": {"method": "cash", "fee_invoice_id": None},
            "fee_invoice_present": {"fee_invoice_id": None},
            "status_valid": {"status": "unknown", "posted_at": None},
            "posted_at_present": {"posted_at": None},
            "reversal_reason_present": {"status": "reversed"},
            "reversal_reason_sealed": {"status": "reversed", "reversal_reason": "Plain reason"},
        },
    )
    _assert_checks(awards_db, fx.DISBURSEMENTS, "m87-rv-disbursement", {"fee_invoice_present": {"method": "cheque"}})
    _assert_checks(
        awards_db,
        fx.REPORTS,
        "m87-rv-report",
        {
            "period_valid": {"period_end": "2025-12-31"},
            "award_count_valid": {"award_count": -1},
            "disbursed_amount_valid": {"disbursed_amount": -1},
            "status_valid": draft_clear,
            "file_id_present": {"file_id": None},
            "file_id_valid": {"file_id": "t/ten-rv/report.pdf"},
            "sharer_present": {"shared_by_staff_profile_id": None},
            "sharer_staff": {"shared_by_staff_profile_id": "rp-rv-oliver-learner"},
            "shared_at_present": {"shared_at": None},
        },
    )
    _assert_checks(
        awards_db,
        fx.MATCHES,
        "m87-rv-match",
        {
            "ai_generated_true": {"ai_generated": False},
            "programmes_valid": {"suggested_programme_ids": []},
            "reasons_sealed": {"reasons": "plaintext"},
            "decision_valid": {**dec, "decision": "unknown"},
            "decider_present": {**dec, "decided_by_staff_profile_id": None},
            "decider_staff": {**dec, "decided_by_staff_profile_id": "rp-rv-oliver-learner"},
            "decided_at_present": {**dec, "decided_at": None},
            "decided_at_valid": {**dec, "decided_at": "2026-12-12T05:00:00Z"},
        },
    )
    _assert_checks(awards_db, fx.MATCHES, "m87-rv-match", {"programmes_valid": {"suggested_programme_ids": ["a", "a"]}})


@pytest.mark.usefixtures("awards_db")
def test_rls_and_grants(test_db: DbUrls) -> None:
    engine = create_engine(test_db.app_url)
    try:
        with engine.begin() as conn:
            for tenant_id in ("", "ten-rv", "ten-nb"):
                conn.execute(text("SELECT set_config('app.tenant_id', :tenant, true)"), {"tenant": tenant_id})
                for table in fx.AWARD_TABLES:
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
                    assert tuple(flags) == (True, True, True, False, table is fx.MATCHES, False)
    finally:
        engine.dispose()


def test_migration_round_trip(postgres: None) -> None:
    name = f"nexus_test_{secrets.token_hex(4)}"
    url, password = create_test_database(name)
    engine = create_engine(url)
    tables = {table.name for table in fx.AWARD_TABLES}
    try:
        migrate(url, password)
        downgrade(url, password, "0088_aid")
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
