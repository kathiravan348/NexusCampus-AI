"""The release step and the command that start an installation without demo data (NEX-818, D327)."""

import logging

import pytest
from pydantic import SecretStr
from sqlalchemy import Engine, create_engine, text

from nexus.core.vault import FakeVault
from nexus.modules.m02.keycloak_admin import FakeKeycloakAdmin
from nexus.provisioning.first import main
from nexus.provisioning.plans import ALWAYS_ON, PLANS
from nexus.provisioning.roles import sync_system_roles
from nexus.settings import Settings
from tests.db.conftest import DbUrls

ARGV = ["--id", "ten-start", "--name", "Quiet Hill", "--type", "voc"]
ARGV += ["--admin-name", "Asha Verma", "--admin-email", "asha@quiet.example.edu"]


def settings(db: DbUrls, mode: str = "self_hosted") -> Settings:
    urls = {"database_url": SecretStr(db.app_url), "migrate_database_url": SecretStr(db.owner_url)}
    return Settings.model_validate({"install_mode": mode, "region": "in", **urls})


def modules(engine: Engine) -> dict[str, tuple[bool, str]]:
    query = text("SELECT module_id, enabled, source FROM entitlements WHERE tenant_id = 'ten-start'")
    with engine.connect() as conn:
        return {row.module_id: (row.enabled, row.source) for row in conn.execute(query)}


@pytest.mark.anyio
async def test_command_and_upgrade(
    test_db: DbUrls, capsys: pytest.CaptureFixture[str], caplog: pytest.LogCaptureFixture
) -> None:
    vault, keycloak = FakeVault(), FakeKeycloakAdmin()
    with pytest.raises(SystemExit, match="Nexus Control"):
        main(ARGV, settings=settings(test_db, "saas"), vault=vault, keycloak=keycloak)
    with pytest.raises(SystemExit, match="institutionType"):
        main([*ARGV, "--type", "college"], settings=settings(test_db), vault=vault, keycloak=keycloak)
    with pytest.raises(SystemExit, match="unknown_plan"):
        main([*ARGV, "--plan", "gold"], settings=settings(test_db), vault=vault, keycloak=keycloak)
    engine = create_engine(test_db.owner_url)
    try:
        assert modules(engine) == {}
        with caplog.at_level(logging.INFO):
            for _ in range(2):  # safe to run again
                main(ARGV, settings=settings(test_db), vault=vault, keycloak=keycloak)
        assert keycloak.invited == [("ten-start", "asha@quiet.example.edu")]
        said = capsys.readouterr().out + caplog.text
        assert "ten-start: ready" in said
        assert not any(word in said for word in ("Asha", "asha@", "Quiet Hill"))
        first = modules(engine)
        assert {code for code, row in first.items() if row == (True, "core")} == set(ALWAYS_ON)
        assert first["M10"] == (True, "plan") and first["M29"] == (False, "plan")  # profile on, the rest off

        # An institution from an older release: the everyday modules are added, its own switches stay.
        with engine.begin() as conn:
            conn.execute(text("DELETE FROM entitlements WHERE tenant_id = 'ten-start' AND module_id IN ('M17','M86')"))
            conn.execute(text("UPDATE entitlements SET enabled = false WHERE module_id = 'M10'"))
            conn.execute(text("UPDATE plans SET modules = ARRAY['M10'] WHERE code = 'starter'"))
        await sync_system_roles(test_db.owner_url)
        assert modules(engine) == {**first, "M10": (False, "plan")}
        with engine.connect() as conn:
            assert conn.scalar(text("SELECT modules FROM plans WHERE code = 'starter'")) == ["M10"]
            assert conn.scalar(text("SELECT count(*) FROM plans")) == len(PLANS)
    finally:
        engine.dispose()
