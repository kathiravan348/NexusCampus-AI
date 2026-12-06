"""M45 database checks."""

import asyncio
from datetime import datetime

from sqlalchemy import Connection, text

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.vault import FakeVault, key_name


def _seal_reflection(tenant_id: str, plain: str) -> str:
    async def seal() -> str:
        vault = FakeVault()
        name = key_name(tenant_id, "tenant_data")
        await vault.create_key(name)
        return await FieldCipher(vault).encrypt(name, "portfolio_entries.reflection", plain)

    return asyncio.run(seal())


def seed_evidence(db: Connection, refs: dict[str, str], at: datetime) -> None:
    db.execute(
        text(
            "INSERT INTO portfolios (id, tenant_id, learner_id, title, visibility, status, created_at, updated_at) "
            "VALUES ('m45-test-portfolio', :tenant, 'm45-test-learner', 'M45', 'staff_only', 'open', :at, :at)"
        ),
        {**refs, "at": at},
    )
    reflection = _seal_reflection(refs["tenant"], "Evidence")
    entries = [
        {**refs, "position": position, "entry": f"m45-test-entry-{position}", "reflection": reflection, "at": at}
        for position in (2, 1)
    ]
    db.execute(
        text(
            "INSERT INTO portfolio_entries (id, tenant_id, portfolio_id, kind, reflection, outcome_ids, "
            "added_by_profile_id, added_by_role, added_at) "
            "VALUES (:entry, :tenant, 'm45-test-portfolio', 'reflection', :reflection, '{}', "
            ":learner_profile, 'learner', :at)"
        ),
        entries,
    )
    db.execute(
        text(
            "INSERT INTO issued_credential_evidence (tenant_id, credential_id, position, portfolio_entry_id) "
            "VALUES (:tenant, 'm45-test-1', :position, :entry)"
        ),
        entries,
    )
