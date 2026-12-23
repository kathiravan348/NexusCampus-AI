"""Built-in roles of existing institutions follow the release (NEX-784, D285)."""

from collections.abc import Iterator

import pytest
from sqlalchemy import Engine, create_engine, text
from sqlalchemy.exc import DBAPIError

from nexus.core.permissions import CODES
from nexus.provisioning.roles import OWNER_ONLY, sync_system_roles, system_roles
from tests.db.conftest import DbUrls

TENANT = "ten-ax"
STAGE_1_TEACHER = ("m01.institution.read", "m07.preference.manage")


def rights(engine: Engine, tenant: str = TENANT) -> dict[str, set[str]]:
    with engine.connect() as conn:
        rows = conn.execute(
            text(
                "SELECT r.id, rp.permission_code FROM roles r LEFT JOIN role_permissions rp ON rp.role_id = r.id "
                "WHERE r.tenant_id = :t AND (r.system OR r.id = 'rol-custom')"  # not what another test file left
            ),
            {"t": tenant},
        ).all()
    out: dict[str, set[str]] = {}
    for role_id, code in rows:
        out.setdefault(str(role_id), set()).update({code} if code else ())
    return out


def scalar(engine: Engine, sql: str) -> int:
    with engine.connect() as conn:
        return int(conn.execute(text(sql), {"t": TENANT}).scalar_one())


@pytest.fixture
async def others_current(test_db: DbUrls) -> None:
    """Another test file may have changed the roles of a tenant."""
    await sync_system_roles(test_db.owner_url)


@pytest.fixture
def old_install(test_db: DbUrls) -> Iterator[Engine]:
    """`ten-ax` as an old release left it: Stage 1 teacher, an extra right, no guardian role, one custom role."""
    engine = create_engine(test_db.owner_url)
    try:
        with engine.begin() as conn:
            conn.execute(text("DELETE FROM role_permissions WHERE role_id IN ('role-ax-teacher', 'role-ax-guardian')"))
            conn.execute(text("DELETE FROM role_assignments WHERE role_id = 'role-ax-guardian'"))
            conn.execute(text("DELETE FROM roles WHERE id = 'role-ax-guardian'"))
            conn.execute(
                text(
                    "INSERT INTO roles (id, tenant_id, name, system, allowed_scope_kinds) "
                    "VALUES ('rol-custom', :t, 'Front desk', false, ARRAY['campus'])"
                ),
                {"t": TENANT},
            )
            for role, code in (
                *(("role-ax-teacher", c) for c in STAGE_1_TEACHER),
                ("role-ax-learner", "m06.audit.read"),
                ("rol-custom", "m01.institution.read"),
            ):
                conn.execute(
                    text("INSERT INTO role_permissions (role_id, permission_code, tenant_id) VALUES (:r, :c, :t)"),
                    {"r": role, "c": code, "t": TENANT},
                )
        yield engine
    finally:
        with engine.begin() as conn:
            conn.execute(text("DELETE FROM role_permissions WHERE role_id = 'rol-custom'"))
            conn.execute(text("DELETE FROM roles WHERE id = 'rol-custom'"))
        engine.dispose()


@pytest.mark.anyio
async def test_an_upgrade_brings_built_in_roles_up_to_date(
    others_current: None, old_install: Engine, test_db: DbUrls
) -> None:
    others = {t: rights(old_install, t) for t in ("ten-ls", "ten-rv")}
    assignments = scalar(old_install, "SELECT count(*) FROM role_assignments WHERE tenant_id = :t")
    events = "SELECT count(*) FROM audit_events WHERE tenant_id = :t AND action = 'm02.roles.synced'"
    before = scalar(old_install, events)

    total, changed = await sync_system_roles(test_db.owner_url)
    assert (total, changed) == (5, 1)

    now = rights(old_install)
    assert now == {f"role-ax-{r.key}": set(r.permissions) for r in system_roles()} | {
        "rol-custom": {"m01.institution.read"}
    }
    assert scalar(old_install, "SELECT count(*) FROM role_assignments WHERE tenant_id = :t") == assignments
    assert {t: rights(old_install, t) for t in others} == others
    assert scalar(old_install, events) == before + 1

    assert await sync_system_roles(test_db.owner_url) == (5, 0)
    assert scalar(old_install, events) == before + 1


def test_the_list_holds_known_rights_and_one_provider_approver() -> None:
    roles = {role.key: role for role in system_roles()}
    assert list(roles) == ["owner", "admin", "teacher", "guardian", "learner"]
    assert roles["owner"].permissions == CODES
    assert [key for key, role in roles.items() if OWNER_ONLY in role.permissions] == ["owner"]
    for key in ("guardian", "learner"):
        assert roles[key].scopes == ("own",)


def test_the_app_still_cannot_change_a_built_in_role(test_db: DbUrls) -> None:
    engine = create_engine(test_db.app_url)
    try:
        with engine.begin() as conn, pytest.raises(DBAPIError, match="read-only"):
            conn.execute(text("SELECT set_config('app.tenant_id', :t, true)"), {"t": TENANT})
            conn.execute(
                text(
                    "INSERT INTO role_permissions (role_id, permission_code, tenant_id) "
                    "VALUES ('role-ax-learner', 'm06.audit.read', :t)"
                ),
                {"t": TENANT},
            )
    finally:
        engine.dispose()
