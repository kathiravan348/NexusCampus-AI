"""Exercise the M89 read API and its PostgreSQL constraints."""

import secrets
from collections.abc import Iterator
from datetime import timedelta
from uuid import UUID

import pytest
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy import Engine, Table, create_engine, inspect, select, text
from sqlalchemy.exc import IntegrityError

from nexus.core.models import Base
from nexus.modules.m89.schemas import LabRiskCheckOut
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls, create_test_database, downgrade, drop_test_database, migrate
from tests.db.m89 import CALIBRATIONS, ITEM, LOGS, NOW, RISKS, TABLES, seed
from tests.fake_keycloak import FakeKeycloak

LOG_URL = "/api/v1/lab-safety-log-entries"
RISK_URL = "/api/v1/lab-risk-checks"
CAL_URL = "/api/v1/equipment-calibrations"
ROUTES = (LOG_URL, RISK_URL, CAL_URL)


@pytest.fixture
def lab(test_db: DbUrls) -> Iterator[Engine]:
    engine = create_engine(test_db.owner_url)
    with engine.begin() as conn:
        conn.execute(
            text("""
            INSERT INTO entitlements (tenant_id, module_id, enabled, source)
            VALUES ('ten-ls', 'M89', true, 'addon')
            """)
        )
    try:
        with engine.begin() as conn:
            seed(conn, "ls", "rp-ls-arjun-staff")
            seed(conn, "rv", "rp-rv-helen-staff")
        yield engine
    finally:
        with engine.begin() as conn:
            for table in TABLES:
                conn.execute(table.delete().where(table.c.id.like("m89-%")))
            conn.execute(text("DELETE FROM stock_items WHERE id IN ('m89-ls-stock', 'm89-rv-stock')"))
            conn.execute(text("DELETE FROM assets WHERE id LIKE 'm89-%'"))
            conn.execute(text("DELETE FROM rooms WHERE id LIKE 'm89-%'"))
            conn.execute(text("DELETE FROM entitlements WHERE tenant_id = 'ten-ls' AND module_id = 'M89'"))
        engine.dispose()


@pytest.mark.usefixtures("lab")
def test_lab_reads(client: TestClient, kc: FakeKeycloak) -> None:
    sign_in(client, kc)
    response = client.get(LOG_URL, params={"page": 2, "pageSize": 1})
    assert response.status_code == 200, response.text
    assert response.json() == {
        "page": 2,
        "pageSize": 1,
        "total": 2,
        "items": [
            {
                "id": "m89-ls-log-b",
                "clientId": str(UUID(int=1, version=4)),
                "tenantId": "ten-ls",
                "institutionId": "ins-ls",
                "roomId": "m89-ls-room-a",
                "kind": "inspection",
                "stockItemId": None,
                "quantity": None,
                "unit": None,
                "note": None,
                "loggedByStaffProfileId": "rp-ls-arjun-staff",
                "occurredAt": "2026-12-11T09:00:00.000001Z",
                "createdAt": "2026-12-11T09:00:00.000001Z",
            }
        ],
    }
    for url, query, reference, row_id in (
        (RISK_URL, "roomId", "room", "m89-ls-risk"),
        (CAL_URL, "assetId", "asset", "m89-ls-cal"),
    ):
        response = client.get(url)
        assert response.status_code == 200
        [row] = response.json()["items"]
        assert row["id"] == row_id and row["tenantId"] == "ten-ls"
        assert client.get(url, params={query: " "}).json() == response.json()
        assert client.get(url, params={query: f" m89-ls-{reference}-a "}).json() == response.json()
        empty = client.get(url, params={query: f"m89-ls-{reference}-b"})
        assert empty.status_code == 200 and empty.json()["total"] == 0
        for rejected in ("missing", f"m89-rv-{reference}-a"):
            missing = client.get(url, params={query: rejected})
            assert missing.status_code == 404 and missing.json()["error"]["code"] == "not_found"
    [risk] = client.get(RISK_URL).json()["items"]
    assert risk["items"] == [ITEM] and risk["blockNote"] is None
    [cal] = client.get(CAL_URL).json()["items"]
    assert cal["certificateFileId"] == "file-m89-calibration"
    assert cal["performedOn"] == "2026-12-11" and cal["validUntil"] is None

    for items in ([ITEM, ITEM], [{**ITEM, "key": "Invalid"}], [{**ITEM, "extra": "unexpected"}]):
        with pytest.raises(ValidationError):
            LabRiskCheckOut.model_validate({**risk, "items": items})


def test_signoff_alone_is_forbidden(client: TestClient, kc: FakeKeycloak, lab: Engine) -> None:
    sign_in(client, kc)
    with lab.begin() as conn:
        assert conn.scalar(
            text("""
            SELECT EXISTS (
                SELECT 1 FROM role_assignments AS a JOIN role_permissions AS p USING (role_id, tenant_id)
                WHERE a.user_id = 'usr-ls-priya' AND p.permission_code = 'm89.signoff.record'
            )
            """)
        )
        removed = (
            conn.execute(
                text("""
                DELETE FROM role_permissions
                WHERE tenant_id = 'ten-ls' AND permission_code LIKE 'm89.%'
                  AND permission_code <> 'm89.signoff.record'
                RETURNING role_id, tenant_id, permission_code
                """)
            )
            .mappings()
            .all()
        )
    try:
        assert any(row["permission_code"] == "m89.lab.read" for row in removed)
        for url in ROUTES:
            response = client.get(url)
            assert response.status_code == 403 and response.json()["error"]["code"] == "forbidden"
    finally:
        with lab.begin() as conn:
            conn.execute(
                text(
                    "INSERT INTO role_permissions (role_id, tenant_id, permission_code) VALUES "
                    "(:role_id, :tenant_id, :permission_code)"
                ),
                [dict(row) for row in removed],
            )


def test_module_disabled(client: TestClient, kc: FakeKeycloak, lab: Engine) -> None:
    sign_in(client, kc)
    switch = text("UPDATE entitlements SET enabled = :enabled WHERE tenant_id = 'ten-ls' AND module_id = 'M89'")
    with lab.begin() as conn:
        assert conn.execute(switch, {"enabled": False}).rowcount == 1
    try:
        for url in ROUTES:
            response = client.get(url)
            assert response.status_code == 403 and response.json()["error"]["code"] == "module_disabled"
    finally:
        with lab.begin() as conn:
            conn.execute(switch, {"enabled": True})


@pytest.mark.usefixtures("lab")
def test_forced_rls_and_read_only_grants(test_db: DbUrls) -> None:
    engine = create_engine(test_db.app_url)
    try:
        with engine.connect() as conn:
            for tenant in ("", "ten-ls", "ten-rv"):
                conn.execute(text("SELECT set_config('app.tenant_id', :tenant, true)"), {"tenant": tenant})
                for table in TABLES:
                    assert conn.scalars(select(table.c.tenant_id).distinct()).all() == ([tenant] if tenant else [])
            for table in TABLES:
                flags = conn.execute(
                    text("""
                        SELECT relrowsecurity, relforcerowsecurity, has_table_privilege(oid, 'SELECT'),
                          has_table_privilege(oid, 'INSERT'), has_table_privilege(oid, 'UPDATE'),
                          has_table_privilege(oid, 'DELETE') FROM pg_class WHERE oid = to_regclass(:name)
                        """),
                    {"name": table.name},
                ).one()
                assert tuple(flags) == (True, True, True, False, False, False)
    finally:
        engine.dispose()


def test_constraints(lab: Engine) -> None:
    early = NOW - timedelta(microseconds=1)
    stock = {"stock_item_id": "m89-ls-stock", "quantity": 10.5, "unit": "ml"}
    failed_items = [{**ITEM, "result": "fail"}]
    cases: tuple[tuple[Table, str, list[dict[str, object]]], ...] = (
        (
            LOGS,
            "log-a",
            [
                {"kind": "unknown"},
                {"kind": "chemical_use"},
                {"kind": "chemical_disposal"},
                {"stock_item_id": "m89-ls-stock"},
                {"quantity": 10},
                {"unit": "ml"},
                {**stock, "unit": None},
                {**stock, "unit": "oz"},
                {**stock, "quantity": 0},
                {**stock, "quantity": 100001},
                {"kind": "incident"},
                {"kind": "spill"},
                {"kind": "spill", "note": "\t "},
                {"created_at": early},
                {"room_id": "m89-rv-room-a"},
                {**stock, "stock_item_id": "m89-rv-stock"},
                {"logged_by_staff_profile_id": "rp-rv-helen-staff"},
                {"institution_id": "ins-rv"},
                {"client_id": UUID(int=1, version=4)},
            ],
        ),
        (
            RISKS,
            "risk",
            [
                {"items": []},
                {"items": [ITEM] * 31},
                {"items": ITEM},
                {"items": None},
                {"outcome": "unknown"},
                {"outcome": "blocked", "items": failed_items},
                {"block_note": "Unexpected"},
                {"items": failed_items},
                {"outcome": "blocked", "block_note": "Missing"},
                {"outcome": "blocked", "items": failed_items, "block_note": " "},
                {"session_label": " "},
                {"created_at": early},
                {"room_id": "m89-rv-room-a"},
                {"checked_by_staff_profile_id": "rp-rv-helen-staff"},
            ],
        ),
        (
            CALIBRATIONS,
            "cal",
            [
                {"kind": "unknown"},
                {"result": "unknown"},
                {"valid_until": NOW.date()},
                {"updated_at": early},
                {"result": "fail"},
                {"result": "fail", "note": " "},
                {"performed_by": "\t"},
                {"certificate_file_id": ""},
                {"certificate_file_id": "https://example.test"},
                {"certificate_file_id": r"private\certificate"},
                {"asset_id": "m89-rv-asset-a"},
                {"recorded_by_staff_profile_id": "rp-rv-helen-staff"},
            ],
        ),
    )
    for table, record, invalid in cases:
        for values in invalid:
            with pytest.raises(IntegrityError), lab.begin() as conn:
                conn.execute(table.update().where(table.c.id == f"m89-ls-{record}").values(values))
    with lab.begin() as conn:
        conn.execute(LOGS.update().where(LOGS.c.id == "m89-ls-log-a").values(kind="chemical_use", **stock))
        conn.execute(
            RISKS.update()
            .where(RISKS.c.id == "m89-ls-risk")
            .values(outcome="blocked", items=failed_items, block_note="Protective equipment missing")
        )
        conn.execute(
            CALIBRATIONS.update()
            .where(CALIBRATIONS.c.id == "m89-ls-cal")
            .values(
                kind="maintenance_certificate",
                result="fail",
                note="Calibration failed",
                valid_until=NOW.date() + timedelta(days=1),
            )
        )


def test_migration_round_trip(postgres: None) -> None:
    name = f"nexus_test_{secrets.token_hex(4)}"
    url, password = create_test_database(name)
    engine = create_engine(url)
    try:
        tables = {table.name for table in TABLES}
        migrate(url, password)
        downgrade(url, password, "0084_facilities")
        assert tables.isdisjoint(inspect(engine).get_table_names())
        migrate(url, password)
        assert tables <= set(inspect(engine).get_table_names())
        with engine.connect() as conn:
            assert compare_metadata(MigrationContext.configure(conn), Base.metadata) == []
    finally:
        engine.dispose()
        drop_test_database(name)
