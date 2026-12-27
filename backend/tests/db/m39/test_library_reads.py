"""Catalogue and reading history on the real M39 backend."""

import logging
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, UniqueConstraint, create_engine, inspect, text
from sqlalchemy.exc import IntegrityError

from nexus.core.models import Base
from tests.db.conftest import DbUrls
from tests.db.m39 import (
    API,
    ARJUN,
    CHILD,
    DESK,
    DIGITAL,
    FOREIGN,
    FOREIGN_RECORD,
    HISTORY,
    MODELS,
    REASON,
    STAFF,
    SUNITA,
    TITLE,
    as_user,
)
from tests.db.m39 import m39 as m39
from tests.fake_keycloak import FakeKeycloak

PRIVATE_PATHS = ("/loans", "/holds", "/library-fines", "/reading-recommendations")
PATHS = ("/catalogue-records", f"/catalogue-records/{HISTORY}", "/library-copies", *PRIVATE_PATHS)
WIRE_FIELDS = {
    "/catalogue-records": {
        "id",
        "tenantId",
        "institutionId",
        "kind",
        "title",
        "authors",
        "isbn",
        "publisher",
        "year",
        "language",
        "subjects",
        "classification",
        "summary",
        "digitalAccess",
        "source",
        "confirmedByStaffProfileId",
        "createdAt",
        "updatedAt",
    },
    "/library-copies": {
        "id",
        "tenantId",
        "recordId",
        "barcode",
        "campusId",
        "shelf",
        "status",
        "acquiredOn",
        "price",
        "currency",
    },
    "/loans": {
        "id",
        "tenantId",
        "copyId",
        "borrowerProfileId",
        "borrowerKind",
        "issuedAt",
        "dueOn",
        "renewals",
        "status",
        "returnedAt",
        "issuedByStaffProfileId",
        "clientId",
        "deviceId",
    },
    "/holds": {"id", "tenantId", "recordId", "borrowerProfileId", "placedAt", "position", "status", "readyUntil"},
    "/library-fines": {
        "id",
        "tenantId",
        "loanId",
        "borrowerProfileId",
        "reason",
        "amount",
        "currency",
        "status",
        "feeInvoiceId",
        "deskReceiptNumber",
        "waivedByStaffProfileId",
        "waiveReason",
    },
    "/reading-recommendations": {
        "tenantId",
        "borrowerProfileId",
        "recordId",
        "reason",
        "aiGenerated",
        "tier",
        "createdAt",
    },
}


def rows(response: Any) -> list[dict[str, Any]]:
    assert response.status_code == 200, response.text
    return list(response.json()["items"])


@pytest.mark.usefixtures("m39")
def test_manager_reads_wire_shapes_filters_and_paging(
    client: TestClient, kc: FakeKeycloak, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    as_user(client, kc)
    for path, keys in WIRE_FIELDS.items():
        data = rows(client.get(API + path))
        assert data and all(set(row) == keys and row["tenantId"] == "ten-ls" for row in data), path
        if "id" in keys:
            ids = [row["id"] for row in data]
            if path == "/loans":  # what is out comes first, overdue on top
                states = [row["status"] for row in data]
                place = {"overdue": 0, "active": 1}
                assert states == sorted(states, key=lambda state: place.get(state, 2)), states
            else:
                assert ids == sorted(ids), path
        assert client.get(API + path, params={"page": "0"}).status_code == 400, path

    page = client.get(API + "/catalogue-records", params={"page": "2", "pageSize": "1"}).json()
    assert (page["page"], page["pageSize"], page["total"], [row["id"] for row in page["items"]]) == (2, 1, 3, [DESK])
    digital = client.get(f"{API}/catalogue-records/{DIGITAL}")
    assert digital.status_code == 200 and set(digital.json()) == WIRE_FIELDS["/catalogue-records"]
    assert digital.json()["digitalAccess"] == {"provider": "m39", "externalId": "book"}
    assert digital.json()["createdAt"].endswith("Z")
    assert rows(client.get(API + "/library-copies", params={"recordId": DIGITAL})) == []
    assert [row["id"] for row in rows(client.get(API + "/library-copies", params={"recordId": DESK}))] == [
        "m39-copy-desk"
    ]
    named = rows(client.get(API + "/library-copies", params={"ids": "m39-copy-desk,missing"}))
    assert [row["id"] for row in named] == ["m39-copy-desk"]
    out = rows(client.get(API + "/loans", params={"open": "true"}))
    assert out and {row["status"] for row in out} <= {"active", "overdue"}
    assert {row["status"] for row in rows(client.get(API + "/library-fines", params={"open": "true"}))} <= {"open"}
    for path in ("/loans", "/library-fines"):
        assert client.get(API + path, params={"open": "yes"}).status_code == 422, path
    for record in (FOREIGN_RECORD, "missing"):
        assert client.get(f"{API}/catalogue-records/{record}").status_code == 404
        assert client.get(API + "/library-copies", params={"recordId": record}).status_code == 404

    for path in PRIVATE_PATHS:
        assert {row["borrowerProfileId"] for row in rows(client.get(API + path))} == {CHILD, STAFF}
        result = rows(client.get(API + path, params={"borrowerProfileId": CHILD}))
        assert result and all(row["borrowerProfileId"] == CHILD for row in result)
        for borrower in (FOREIGN, "missing"):
            assert client.get(API + path, params={"borrowerProfileId": borrower}).status_code == 404, path
    assert TITLE not in caplog.text and REASON not in caplog.text


@pytest.mark.usefixtures("m39")
def test_staff_reads_only_their_own_history(client: TestClient, kc: FakeKeycloak) -> None:
    as_user(client, kc, ARJUN)
    for path in PRIVATE_PATHS:
        assert [row["borrowerProfileId"] for row in rows(client.get(API + path))] == [STAFF], path
        assert client.get(API + path, params={"borrowerProfileId": CHILD}).status_code == 404, path


def test_guardian_has_current_minor_loans_and_fines_only(client: TestClient, kc: FakeKeycloak, m39: Engine) -> None:
    as_user(client, kc, SUNITA)
    query = {"borrowerProfileId": CHILD}
    assert [row["status"] for row in rows(client.get(API + "/loans", params=query))] == ["overdue", "active"]
    assert [row["id"] for row in rows(client.get(API + "/library-fines", params=query))] == [
        "m39-fine-child",
        "m39-fine-overdue",
        "m39-fine-returned",
    ]
    for path in ("/holds", "/reading-recommendations"):
        assert rows(client.get(API + path)) == []
        assert client.get(API + path, params=query).status_code == 404

    minor = text("""
        UPDATE people SET is_minor = :value
        WHERE id = (SELECT person_id FROM role_profiles WHERE id = :profile)
    """)
    with m39.begin() as conn:
        conn.execute(minor, {"profile": CHILD, "value": False})
    try:
        for path in PRIVATE_PATHS:
            assert rows(client.get(API + path)) == []
            assert client.get(API + path, params=query).status_code == 404, path
    finally:
        with m39.begin() as conn:
            conn.execute(minor, {"profile": CHILD, "value": True})


def test_reads_authenticate_then_check_entitlement(client: TestClient, kc: FakeKeycloak, m39: Engine) -> None:
    for path in PATHS:
        assert client.get(API + path).status_code == 401, path
    as_user(client, kc)
    switch = text("UPDATE entitlements SET enabled = :on WHERE tenant_id = 'ten-ls' AND module_id = 'M39'")
    with m39.begin() as conn:
        conn.execute(switch, {"on": False})
    try:
        for path in PATHS:
            response = client.get(API + path)
            assert response.status_code == 403 and response.json()["error"]["code"] == "module_disabled", path
    finally:
        with m39.begin() as conn:
            conn.execute(switch, {"on": True})


def test_database_checks_and_tenant_isolation(m39: Engine, test_db: DbUrls) -> None:
    for sql in (
        "UPDATE loans SET due_on = '2026-11-19' WHERE id = 'm39-loan-child'",
        "UPDATE loans SET renewals = 4 WHERE id = 'm39-loan-child'",
        "UPDATE loans SET status = 'returned' WHERE id = 'm39-loan-child'",
        "UPDATE loans SET borrower_profile_id = 'rp-rv-oliver-learner' WHERE id = 'm39-loan-child'",
        "UPDATE holds SET status = 'ready' WHERE id = 'm39-hold-1'",
        "UPDATE holds SET position = 0 WHERE id = 'm39-hold-1'",
        "UPDATE catalogue_records SET source = 'ai_photo' WHERE id = 'm39-a-history'",
        "UPDATE library_fines SET status = 'waived' WHERE id = 'm39-fine-child'",
        "UPDATE library_copies SET price = 0 WHERE id = 'm39-copy-child'",
        "UPDATE library_copies SET barcode = 'M39-DESK' WHERE id = 'm39-copy-child'",
    ):
        with pytest.raises(IntegrityError), m39.begin() as conn:
            conn.execute(text(sql))
    app = create_engine(test_db.app_url)
    try:
        with app.begin() as conn:
            conn.execute(text("SELECT set_config('app.tenant_id', 'ten-ls', true)"))
            for model in MODELS:
                name = model.__tablename__
                assert conn.scalar(text(f"SELECT count(*) FROM {name} WHERE tenant_id = 'ten-rv'")) == 0  # noqa: S608
                assert conn.scalar(text(f"SELECT count(*) FROM {name} WHERE tenant_id = 'ten-ls'"))  # noqa: S608
    finally:
        app.dispose()


def test_models_match_migration_and_privileges(test_db: DbUrls) -> None:
    engine = create_engine(test_db.owner_url)
    try:
        with engine.connect() as conn:
            inspector = inspect(conn)
            for model in MODELS:
                name = model.__tablename__
                table = Base.metadata.tables[name]
                cols = {
                    col["name"]: (col["type"].compile(dialect=conn.dialect), col["nullable"])
                    for col in inspector.get_columns(name)
                }
                assert cols == {c.name: (c.type.compile(dialect=conn.dialect), c.nullable) for c in table.columns}
                assert {tuple(u["column_names"]) for u in inspector.get_unique_constraints(name)} == {
                    tuple(c.name for c in u.columns) for u in table.constraints if isinstance(u, UniqueConstraint)
                }
                assert {check["name"] for check in inspector.get_check_constraints(name)} == {
                    c.name for c in table.constraints if c.__class__.__name__ == "CheckConstraint"
                }
                assert {tuple(fk["constrained_columns"]) for fk in inspector.get_foreign_keys(name)} == {
                    tuple(fk.column_keys) for fk in table.foreign_key_constraints
                }
                assert inspector.get_pk_constraint(name)["constrained_columns"] == ["id"]
                assert conn.execute(
                    text("SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE oid = to_regclass(:name)"),
                    {"name": name},
                ).one() == (True, True)
                policy = conn.scalar(text("SELECT policyname FROM pg_policies WHERE tablename = :name"), {"name": name})
                assert policy == "tenant_isolation"
                privileges = conn.execute(
                    text("""
                        SELECT has_table_privilege('nexus_app', :name, 'SELECT'),
                               has_table_privilege('nexus_app', :name, 'INSERT'),
                               has_table_privilege('nexus_app', :name, 'UPDATE'),
                               has_table_privilege('nexus_app', :name, 'DELETE')
                    """),
                    {"name": name},
                ).one()
                writable = name in ("loans", "holds", "library_copies")
                assert privileges == (True, writable, writable, False), name
    finally:
        engine.dispose()
