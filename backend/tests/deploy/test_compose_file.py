"""The Compose install runs the install agent its README describes (NEX-785, M84, D60)."""

import inspect
import re

from tests.deploy.test_helm_chart import COMPOSE, REPO

from nexus.core import vault
from nexus.devtools.demo_keys import POLICY_RULES

FILE = COMPOSE.read_text(encoding="utf-8")
DOCKERFILE = (REPO / "backend" / "Dockerfile").read_text(encoding="utf-8")


def service(name: str) -> str:
    found = re.search(rf"^  {name}:\n(.*?)(?=^  \w|^\w|\Z)", FILE, re.M | re.S)
    assert found is not None, name
    return found.group(1)


def test_the_agent_shares_its_folder_with_the_api() -> None:
    assert '["nexus-agent", "loop"]' in service("agent")
    for name in ("agent", "api"):
        assert "environment: *app-env" in service(name)
        assert "- install-data:/install" in service(name)
    assert re.search(r"^  install-data:\s*$", FILE, re.M)
    assert "install -d -o nexus -g nexus /install" in DOCKERFILE


def test_an_unpaired_install_stays_silent() -> None:
    assert "NEXUS_INSTALL_MODE: ${NEXUS_INSTALL_MODE:-self_hosted}" in FILE
    assert "NEXUS_CONTROL_AGENT_TOKEN: ${NEXUS_CONTROL_AGENT_TOKEN:-}\n" in FILE
    assert "NEXUS_AGENT_COMMANDS: ${NEXUS_AGENT_COMMANDS:-off}" in FILE


def test_built_in_roles_follow_the_migrations() -> None:
    assert "alembic upgrade head && nexus-sync-roles && nexus-storage-init" in service("migrate")


def test_both_install_scripts_start_the_agent() -> None:
    for name in ("install.sh", "install.ps1"):
        script = (COMPOSE.parent / "scripts" / name).read_text(encoding="utf-8")
        assert re.search(r"up -d --wait .*\bagent\b", script), name


def test_both_install_scripts_give_the_app_the_same_key_rights() -> None:
    """Every key call of the app has its right, and no key can be exported (NEX-913, V-2)."""
    rules = set(POLICY_RULES.splitlines())
    for name in ("install.sh", "install.ps1"):
        script = (COMPOSE.parent / "scripts" / name).read_text(encoding="utf-8")
        assert set(re.findall(r"""'(path "[^']+)'""", script)) == rules, name
    calls = set(re.findall(r"\{self\._base\}/([a-z]+)/", inspect.getsource(vault.HttpVault)))
    assert {"hmac", "keys", "datakey", "decrypt", "sign", "verify"} <= calls
    for call in calls:
        assert any(rule.startswith(f'path "transit/{call}/') and '"update"' in rule for rule in rules), call
    assert 'path "transit/export/*" { capabilities = ["deny"] }' in rules


def test_the_api_knows_how_many_proxies_stand_in_front() -> None:
    assert "NEXUS_TRUSTED_PROXIES: ${NEXUS_TRUSTED_PROXIES:-2}" in FILE


def test_the_map_folder_is_read_only_and_outside_git() -> None:
    assert "- ${NEXUS_MAPS_DIR:-./maps}:/usr/share/nginx/maps:ro\n" in service("web")
    assert "*.pmtiles" in (REPO / ".gitignore").read_text(encoding="utf-8").splitlines()
    conf = (REPO / "frontend" / "apps" / "campus" / "nginx.conf").read_text(encoding="utf-8")
    assert "alias /usr/share/nginx/maps/region.pmtiles;" in conf
