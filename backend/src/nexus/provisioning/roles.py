"""The built-in roles every institution has (D22, D285): one list per release, for new and existing institutions.

`system_roles.json` is exported from the frozen mocks (`pnpm --filter @nexus/mocks export:fixtures`); never edit it.
`nexus-sync-roles` runs after the migrations of an install or upgrade: a permission that a release adds would otherwise
belong to nobody, because the app itself cannot change a built-in role (trigger in `0004`).
"""

import asyncio
import json
import logging
import sys
from collections.abc import Mapping
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.permissions import CODES
from nexus.core.tenancy import TenantContext, bind_tenant
from nexus.core.timing import utf8_console
from nexus.provisioning.plans import apply_always_on, ensure_plans
from nexus.settings import Settings, get_settings

log = logging.getLogger("nexus.provisioning.roles")
SYSTEM_ROLES_FILE = Path(__file__).with_name("system_roles.json")
OWNER_ONLY = "m83.grant.approve"


@dataclass(frozen=True)
class SystemRole:
    key: str
    name: str
    scopes: tuple[str, ...]
    permissions: frozenset[str]


@lru_cache
def system_roles() -> tuple[SystemRole, ...]:
    rows: list[Mapping[str, Any]] = json.loads(SYSTEM_ROLES_FILE.read_text(encoding="utf-8"))
    roles = tuple(
        SystemRole(row["key"], row["name"], tuple(row["allowedScopeKinds"]), frozenset(row["permissions"]))
        for row in rows
    )
    for role in roles:
        if unknown := role.permissions - CODES:
            raise RuntimeError(f"system role {role.key} has unknown permissions: {sorted(unknown)}")
        if OWNER_ONLY in role.permissions and role.key != "owner":
            raise RuntimeError(f"only the owner may hold {OWNER_ONLY}")
    return roles


async def apply_system_roles(session: AsyncSession, tenant_id: str) -> bool:
    """Makes the bound tenant's built-in roles equal to the release's list; `True` when anything changed.

    Needs the owner connection. Role assignments, custom roles and names already given stay as they are.
    """
    found = await session.execute(
        text("SELECT id, allowed_scope_kinds FROM roles WHERE tenant_id = :t AND system"), {"t": tenant_id}
    )
    # Ids end in the role's key: `rol-<tenant>-owner`, and `role-ls-owner` in the demo.
    existing = {str(row.id).rsplit("-", 1)[-1]: (str(row.id), list(row.allowed_scope_kinds)) for row in found}
    prefix = existing["owner"][0].removesuffix("owner") if "owner" in existing else f"rol-{tenant_id}-"
    changed = False
    for role in system_roles():
        role_id, scopes = existing.get(role.key, (f"{prefix}{role.key}", None))
        values: dict[str, Any] = {"id": role_id, "t": tenant_id, "name": role.name, "scopes": list(role.scopes)}
        if scopes is None:
            changed = True
            await session.execute(
                text(
                    "INSERT INTO roles (id, tenant_id, name, system, allowed_scope_kinds, created_at, updated_at) "
                    "VALUES (:id, :t, :name, true, :scopes, now(), now())"
                ),
                values,
            )
        elif scopes != list(role.scopes):
            changed = True
            await session.execute(
                text("UPDATE roles SET allowed_scope_kinds = :scopes, updated_at = now() WHERE id = :id"), values
            )
        held = set(
            await session.scalars(
                text("SELECT permission_code FROM role_permissions WHERE role_id = :id AND tenant_id = :t"), values
            )
        )
        if extra := sorted(held - role.permissions):
            changed = True
            await session.execute(
                text("DELETE FROM role_permissions WHERE role_id = :id AND permission_code = ANY(:codes)"),
                {"id": role_id, "codes": extra},
            )
        if missing := sorted(role.permissions - held):
            changed = True
            await session.execute(
                text(
                    "INSERT INTO role_permissions (role_id, permission_code, tenant_id) "
                    "SELECT :id, code, :t FROM unnest(CAST(:codes AS varchar[])) AS code"
                ),
                {"id": role_id, "t": tenant_id, "codes": missing},
            )
    return changed


async def sync_system_roles(owner_url: str) -> tuple[int, int]:
    """Every tenant that has built-in roles, one transaction each; returns `(tenants, changed)`."""
    engine = create_async_engine(owner_url)
    maker = async_sessionmaker(engine, expire_on_commit=False)
    try:
        async with maker() as session, session.begin():
            await ensure_plans(session)
            tenants = list(await session.scalars(text("SELECT DISTINCT tenant_id FROM roles WHERE system ORDER BY 1")))
        changed = 0
        for tenant_id in tenants:
            ctx = TenantContext(tenant_id)
            async with maker() as session, session.begin():
                await bind_tenant(session, ctx)
                if await apply_always_on(session, tenant_id):
                    modules = AuditInput(
                        action="m05.plan.applied",
                        actor_kind="system",
                        target_type="tenant",
                        target_id=tenant_id,
                        changes=changes("entitlements"),
                    )
                    await record_audit(session, ctx, modules)
                if not await apply_system_roles(session, tenant_id):
                    continue
                changed += 1
                event = AuditInput(
                    action="m02.roles.synced",
                    actor_kind="system",
                    target_type="tenant",
                    target_id=tenant_id,
                    changes=changes("roles", "permissions"),
                )
                await record_audit(session, ctx, event)
        return len(tenants), changed
    finally:
        await engine.dispose()


def main(settings: Settings | None = None) -> None:
    utf8_console()
    url = (settings or get_settings()).migrate_database_url.get_secret_value()
    factory = asyncio.SelectorEventLoop if sys.platform == "win32" else None
    total, changed = asyncio.run(sync_system_roles(url), loop_factory=factory)
    print(f"built-in roles: {total} institutions checked, {changed} brought up to date")
