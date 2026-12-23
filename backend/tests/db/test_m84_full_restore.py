"""A backup and a tenant export of *every* demo row can be loaded again (NEX-737).

The shared test database has no sealed rows (it is seeded without a key service), so this one is seeded with one.
"""

import secrets
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

import psycopg
import pytest
from sqlalchemy.engine import make_url

from nexus.agent.backup import libpq_url, restore_backup, tables_and_revision, write_backup
from nexus.agent.jobs import ensure_import_key
from nexus.agent.load_rules import cross_table_checks
from nexus.agent.tenant_export import write_tenant_export
from nexus.agent.tenant_import import import_tenant
from nexus.core.vault import FakeVault
from nexus.seed.demo import seed
from nexus.settings import Settings
from tests.db.conftest import create_test_database, drop_test_database, migrate

TENANT = "ten-ls"


@contextmanager
def database() -> Iterator[tuple[str, str]]:
    name = f"nexus_full_{secrets.token_hex(4)}"
    owner, password = create_test_database(name)
    try:
        migrate(owner, password)
        yield owner, make_url(owner).set(username="nexus_app", password=password).render_as_string(hide_password=False)
    finally:
        drop_test_database(name)


@pytest.fixture(scope="module")
def full_db(postgres: None) -> Iterator[tuple[str, str, FakeVault]]:
    vault = FakeVault()
    with database() as (owner, app):
        seed(owner, vault=vault)
        yield owner, app, vault


def counts(owner: str, tenant: str | None = None) -> dict[str, int]:
    out: dict[str, int] = {}
    with psycopg.connect(libpq_url(owner)) as conn:
        scoped = {
            str(row[0])
            for row in conn.execute(
                "SELECT table_name FROM information_schema.columns "
                "WHERE table_schema = 'public' AND column_name = 'tenant_id'"
            )
        }
        for table in tables_and_revision(conn)[0]:
            if tenant is not None and table not in scoped:
                continue
            where = "" if tenant is None else " WHERE tenant_id = %s"
            row = conn.execute(f'SELECT count(*) FROM "{table}"{where}', (tenant,) if tenant else None).fetchone()  # type: ignore[arg-type]  # noqa: S608
            assert row is not None
            out[table] = int(row[0])
    return out


def rules(owner: str) -> list[tuple[str, str, str, bool]]:
    with psycopg.connect(libpq_url(owner)) as conn:
        return cross_table_checks(conn)


def next_wallet_number_follows(owner: str) -> bool:
    """The next wallet entry sorts after every loaded one."""
    with psycopg.connect(libpq_url(owner)) as conn:
        row = conn.execute(
            "SELECT max(seq), nextval(pg_get_serial_sequence('wallet_entries', 'seq')) FROM wallet_entries"
        ).fetchone()
        return row is not None and row[0] is not None and row[1] > row[0]


def test_every_demo_row_is_restored(full_db: tuple[str, str, FakeVault], tmp_path: Path) -> None:
    owner, _, _ = full_db
    key = secrets.token_bytes(32)
    done = write_backup(owner, tmp_path, key, "wrapped", "test")
    source = counts(owner)
    assert source["aid_applications"] > 0 and source["clinic_visits"] > 0
    with database() as (target, _):
        before = rules(target)
        assert before and all(row[3] for row in before)
        restore_backup(done.path, key, target)
        assert counts(target) == source
        # The rules hold again for every later write, and were checked against the restored rows.
        assert rules(target) == before
        assert next_wallet_number_follows(target)
        with psycopg.connect(libpq_url(target)) as conn, pytest.raises(psycopg.errors.CheckViolation):
            conn.execute(
                "UPDATE aid_applications SET decided_by_staff_profile_id = 'nobody' WHERE decided_at IS NOT NULL"
            )


def test_a_full_tenant_moves_to_another_install(full_db: tuple[str, str, FakeVault], tmp_path: Path) -> None:
    owner, _, source_vault = full_db
    vault = FakeVault()
    kw: dict[str, Any] = {"install_mode": "self_hosted", "install_dir": tmp_path}
    with database() as (target, target_app):
        settings = Settings(**kw, database_url=target_app, migrate_database_url=target)
        pem = ensure_import_key(settings, vault)
        made = write_tenant_export(owner, tmp_path, TENANT, pem, source_install_id="ins-src", vault=source_vault)
        before = rules(target)
        import_tenant(made.path, target, target_app, vault=vault)
        source, moved = counts(owner, TENANT), counts(target, TENANT)
        # Checkpoints are signed anew and the import itself is audited; people sign in again.
        for table in ("audit_checkpoints", "audit_events", "sessions", "idempotency_keys"):
            source.pop(table, None), moved.pop(table, None)
        assert moved == source
        assert next_wallet_number_follows(target)
        assert rules(target) == before
