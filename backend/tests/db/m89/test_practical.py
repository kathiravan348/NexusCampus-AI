"""Exercise M89 practical reads and migration 0086 on PostgreSQL."""

import secrets
from collections.abc import Iterator
from datetime import timedelta
from uuid import UUID

import pytest
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, inspect, select, text
from sqlalchemy.exc import IntegrityError

from nexus.core.models import Base
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls, create_test_database, downgrade, drop_test_database, migrate
from tests.db.m89 import COMPETENCIES, NOW, PRACTICAL_ENTRIES, practical_competency, practical_entry, practical_learners
from tests.fake_keycloak import FakeKeycloak

COMPETENCY_URL = "/api/v1/practical-competencies"
ENTRY_URL = "/api/v1/practical-log-entries"
PROGRESS_URL = "/api/v1/practical-progress"
TABLES = (PRACTICAL_ENTRIES, COMPETENCIES)


@pytest.fixture
def practical(test_db: DbUrls) -> Iterator[tuple[Engine, str, str, str, str]]:
    engine = create_engine(test_db.owner_url)
    try:
        with engine.begin() as conn:
            conn.execute(
                text("""
                INSERT INTO entitlements (tenant_id, module_id, enabled, source)
                VALUES ('ten-ls', 'M89', true, 'addon')
                """)
            )
            first, second, empty = sorted(practical_learners(conn, "ls", 3))
            [other] = practical_learners(conn, "rv", 1)
            conn.execute(
                COMPETENCIES.insert(),
                [
                    practical_competency("ls", "flight"),
                    practical_competency("ls", "practical"),
                    practical_competency("rv", "flight"),
                ],
            )
            staff = "rp-ls-arjun-staff"
            conn.execute(
                PRACTICAL_ENTRIES.insert(),
                [
                    practical_entry("ls", first, staff, 1, status="signed_off"),
                    practical_entry("ls", first, staff, 2, status="signed_off"),
                    practical_entry("ls", first, staff, 3, status="rejected"),
                    practical_entry("ls", first, staff, 4, competency="practical"),
                    practical_entry("ls", second, staff, 5, status="signed_off", seconds=180),
                    practical_entry("ls", second, staff, 6, status="signed_off", seconds=180),
                    practical_entry("rv", other, "rp-rv-helen-staff", 1, status="signed_off"),
                ],
            )
        yield engine, first, second, empty, other
    finally:
        with engine.begin() as conn:
            for table in TABLES:
                conn.execute(table.delete().where(table.c.id.like("practical-%")))
            conn.execute(text("DELETE FROM learners WHERE id LIKE 'practical-ten-%'"))
            conn.execute(text("DELETE FROM entitlements WHERE tenant_id = 'ten-ls' AND module_id = 'M89'"))
        engine.dispose()


def test_practical_reads(client: TestClient, kc: FakeKeycloak, practical: tuple[Engine, str, str, str, str]) -> None:
    _, first, second, empty, other = practical
    for url in (COMPETENCY_URL, ENTRY_URL, PROGRESS_URL):
        assert client.get(url).status_code == 401
    sign_in(client, kc)

    competency = client.get(COMPETENCY_URL, params={"pageSize": 1})
    assert competency.status_code == 200, competency.text
    assert competency.json()["total"] == 2
    [row] = competency.json()["items"]
    assert row["id"] == "practical-ls-flight" and row["tenantId"] == "ten-ls"
    assert row["kind"] == "flight" and row["requiredSignoffs"] == 2 and row["requiredHours"] == 1.1
    assert row["createdAt"] == row["updatedAt"] == "2026-12-11T09:00:00.000001Z"
    entries = client.get(ENTRY_URL, params={"learnerId": f" {first} ", "pageSize": 1, "page": 4})
    assert entries.status_code == 200, entries.text
    assert entries.json() == {
        "items": [
            {
                "id": "practical-ls-entry-4",
                "tenantId": "ten-ls",
                "clientId": str(UUID(int=4, version=4)),
                "competencyId": "practical-ls-practical",
                "learnerId": first,
                "assetId": None,
                "supervisorStaffProfileId": "rp-ls-arjun-staff",
                "note": None,
                "evidenceFileIds": ["file-practical"],
                "status": "submitted",
                "startedAt": "2026-12-11T08:28:30.000001Z",
                "endedAt": "2026-12-11T09:00:00.000001Z",
                "decidedAt": None,
                "rejectionNote": None,
                "createdAt": "2026-12-11T09:00:00.000001Z",
                "updatedAt": "2026-12-11T09:00:00.000001Z",
            }
        ],
        "page": 4,
        "pageSize": 1,
        "total": 4,
    }
    assert client.get(ENTRY_URL).json()["total"] == 6
    response = client.get(PROGRESS_URL)
    assert response.status_code == 200, response.text
    assert response.json() == {
        "items": [
            {
                "competencyId": "practical-ls-flight",
                "learnerId": first,
                "requiredSignoffs": 2,
                "requiredHours": 1.1,
                "signedOffCount": 2,
                "signedOffHours": 1.1,
                "complete": True,
            },
            {
                "competencyId": "practical-ls-flight",
                "learnerId": second,
                "requiredSignoffs": 2,
                "requiredHours": 1.1,
                "signedOffCount": 2,
                "signedOffHours": 0.1,
                "complete": False,
            },
            {
                "competencyId": "practical-ls-practical",
                "learnerId": first,
                "requiredSignoffs": 2,
                "requiredHours": None,
                "signedOffCount": 0,
                "signedOffHours": 0,
                "complete": False,
            },
        ],
        "page": 1,
        "pageSize": 50,
        "total": 3,
    }
    filtered = client.get(PROGRESS_URL, params={"learnerId": first, "pageSize": 1, "page": 2}).json()
    assert filtered["total"] == 2 and filtered["items"] == response.json()["items"][2:]
    beyond = client.get(PROGRESS_URL, params={"learnerId": first, "pageSize": 1, "page": 3}).json()
    assert beyond["total"] == 2 and beyond["items"] == []
    for url in (ENTRY_URL, PROGRESS_URL):
        assert client.get(url, params={"learnerId": empty}).json()["total"] == 0
        for learner in ("missing-learner", other):
            missing = client.get(url, params={"learnerId": learner})
            assert missing.status_code == 404 and missing.json()["error"]["code"] == "not_found"


@pytest.mark.parametrize("permission", ["m89.lab.read", "m89.signoff.record", "m89.lab.manage"])
def test_practical_permissions(
    client: TestClient,
    kc: FakeKeycloak,
    practical: tuple[Engine, str, str, str, str],
    permission: str,
) -> None:
    engine, *_ = practical
    sign_in(client, kc)
    with engine.begin() as conn:
        removed = (
            conn.execute(
                text("""
            DELETE FROM role_permissions WHERE tenant_id = 'ten-ls' AND permission_code LIKE 'm89.%'
            RETURNING role_id, tenant_id, permission_code
            """)
            )
            .mappings()
            .all()
        )
        conn.execute(
            text("""
            INSERT INTO role_permissions (role_id, tenant_id, permission_code)
            SELECT DISTINCT role_id, tenant_id, :permission FROM role_assignments
            WHERE user_id = 'usr-ls-priya' AND tenant_id = 'ten-ls'
            """),
            {"permission": permission},
        )
    try:
        read = permission == "m89.lab.read"
        assert client.get(COMPETENCY_URL).status_code == (200 if read else 403)
        for url in (ENTRY_URL, PROGRESS_URL):
            assert client.get(url).status_code == (403 if read else 200)
    finally:
        with engine.begin() as conn:
            conn.execute(
                text("DELETE FROM role_permissions WHERE tenant_id = 'ten-ls' AND permission_code LIKE 'm89.%'")
            )
            conn.execute(
                text("""
                INSERT INTO role_permissions (role_id, tenant_id, permission_code)
                VALUES (:role_id, :tenant_id, :permission_code)
                """),
                [dict(row) for row in removed],
            )


@pytest.mark.usefixtures("practical")
def test_practical_rls_and_grants(test_db: DbUrls) -> None:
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
                writable = table is PRACTICAL_ENTRIES
                assert tuple(flags) == (True, True, True, writable, writable, False)
    finally:
        engine.dispose()


def test_practical_constraints(practical: tuple[Engine, str, str, str, str]) -> None:
    engine, _, _, _, other = practical
    early = NOW - timedelta(microseconds=1)
    competency_cases: list[dict[str, object]] = [
        {"code": "lower"},
        {"title": " "},
        {"kind": "unknown"},
        {"required_signoffs": 51},
        {"required_hours": 5000.1},
        {"required_hours": None},
        {"updated_at": early},
        {"institution_id": "ins-rv"},
    ]
    entry_cases: list[dict[str, object]] = [
        {"status": "unknown"},
        {"started_at": NOW},
        {"started_at": NOW - timedelta(days=1, microseconds=1)},
        {"decided_at": NOW},
        {"status": "signed_off", "decided_at": early},
        {"rejection_note": "Unexpected"},
        {"status": "rejected", "decided_at": NOW},
        {"created_at": early},
        {"updated_at": early},
        {"note": " "},
        {"status": "rejected", "decided_at": NOW, "rejection_note": " "},
        {"evidence_file_ids": ["same", "same"]},
        {"evidence_file_ids": [str(i) for i in range(6)]},
        {"evidence_file_ids": [""]},
        {"evidence_file_ids": ["https://example.test"]},
        {"evidence_file_ids": [r"private\file"]},
        {"evidence_file_ids": [None]},
        {"competency_id": "practical-rv-flight"},
        {"learner_id": other},
        {"supervisor_staff_profile_id": "rp-rv-helen-staff"},
        {"client_id": UUID(int=1, version=4)},
    ]
    cases = (
        (COMPETENCIES, "practical-ls-flight", competency_cases),
        (PRACTICAL_ENTRIES, "practical-ls-entry-4", entry_cases),
    )
    for table, row_id, invalid in cases:
        for values in invalid:
            with pytest.raises(IntegrityError), engine.begin() as conn:
                conn.execute(table.update().where(table.c.id == row_id).values(values))


def test_practical_migration_round_trip(postgres: None) -> None:
    name = f"nexus_test_{secrets.token_hex(4)}"
    url, password = create_test_database(name)
    engine = create_engine(url)
    try:
        tables = {table.name for table in TABLES}
        migrate(url, password)
        downgrade(url, password, "0085_lab_safety")
        assert tables.isdisjoint(inspect(engine).get_table_names())
        migrate(url, password)
        assert tables <= set(inspect(engine).get_table_names())
        with engine.connect() as conn:
            assert compare_metadata(MigrationContext.configure(conn), Base.metadata) == []
    finally:
        engine.dispose()
        drop_test_database(name)
