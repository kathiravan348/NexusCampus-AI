"""Every sealed column is known to the tenant export: it moves readable or on purpose not at all (NEX-710, D307)."""

import asyncio
import re

from sqlalchemy import create_engine, text

from nexus.agent.tenant_export import (
    ENCRYPTED_COLUMNS,
    NOT_EXPORTED,
    NOT_EXPORTED_COLUMNS,
    _FieldDecryptor,
)
from nexus.core.fieldcrypto import FieldCipher
from nexus.core.vault import FakeVault, key_name
from tests.db.conftest import DbUrls


def test_every_sealed_column_is_in_the_registry(test_db: DbUrls) -> None:
    engine = create_engine(test_db.owner_url)
    with engine.connect() as conn:
        rules = conn.execute(
            text(
                "SELECT conrelid::regclass::text, pg_get_constraintdef(oid) FROM pg_constraint "
                "WHERE contype = 'c' AND pg_get_constraintdef(oid) LIKE '%valid_ciphertext(%'"
            )
        ).all()
    engine.dispose()
    sealed = {(table, name) for table, rule in rules for name in re.findall(r"valid_ciphertext\((\w+)", rule)}
    assert len(sealed) > 40
    assert {("edge_sync_conflicts", "held_write"), ("iot_device_identities", "private_key")} <= sealed
    known = {*ENCRYPTED_COLUMNS, *NOT_EXPORTED_COLUMNS}
    assert {row for row in sealed if row not in known and row[0] not in NOT_EXPORTED} == set()


def test_a_waiting_device_key_stays_and_a_refused_change_moves() -> None:
    vault = FakeVault()

    async def seal(field: str) -> str:
        await vault.create_key(key_name("ten-rv", "tenant_data"))
        return await FieldCipher(vault).encrypt(key_name("ten-rv", "tenant_data"), field, "content")

    export = _FieldDecryptor("ten-rv", ENCRYPTED_COLUMNS, vault, None)
    try:
        held = {"held_write": asyncio.run(seal("m79.syncConflict.heldWrite"))}
        assert export.apply("edge_sync_conflicts", held)["held_write"] == "content"
        key = {"id": "ioc-1", "private_key": asyncio.run(seal("m80.device.key"))}
        assert export.apply("iot_device_identities", key) == {"id": "ioc-1", "private_key": None}
        recorder = {"id": "crc-1", "access": asyncio.run(seal("m92.recorder.access"))}
        assert export.apply("camera_recorders", recorder) == {"id": "crc-1", "access": None}
    finally:
        export.close()
