"""`uv run --project backend nexus-demo-up [--prepare]`: the local demo of Stage 11 (NEX-887, D356).

Beside the development stack (`nexus-compose-up`, which must run) it opens the demo key store, creates and migrates the
database `nexus_demo`, and serves the API on port 8010. It shares the containers of the development stack but none of
its data. `--prepare` stops before the API starts.
"""

import argparse
import os
import subprocess
import sys

import httpx2
import uvicorn
from alembic import command
from alembic.config import Config
from pydantic import SecretStr
from sqlalchemy.engine import make_url
from sqlalchemy.exc import OperationalError

from nexus.core.errors import ApiError
from nexus.core.storage import S3Store
from nexus.core.timing import mark_boot_start, utf8_console
from nexus.devtools.control_db import ensure_database
from nexus.devtools.demo_keys import DemoKeys, DemoKeysError
from nexus.settings import BACKEND_ROOT, Settings, get_settings

DATABASE = "nexus_demo"
API_PORT = 8010
KEYS_PORT = "57421"
SECRETS = BACKEND_ROOT / ".secrets-demo" / "keys.json"
#: psycopg cannot run on the default event loop of Windows; `nexus-dev` gets this one through its reload mode.
LOOP = "asyncio:SelectorEventLoop"
LOCAL_HOSTS = ("127.0.0.1", "localhost", "::1")


class DemoRefused(Exception):
    """This is not the local demo; nothing was changed."""


def guard(settings: Settings) -> None:
    """Every demo command calls this before it writes: only `nexus_demo`, on this machine, in the dev environment."""
    if settings.environment != "dev":
        raise DemoRefused("The demo runs only with NEXUS_ENVIRONMENT=dev.")
    for secret in (settings.database_url, settings.migrate_database_url):
        url = make_url(secret.get_secret_value())
        if url.database != DATABASE or url.host not in LOCAL_HOSTS:
            raise DemoRefused(f"The demo writes only to the database {DATABASE} on this machine.")


def _with_name(secret: SecretStr, name: str) -> str:
    return make_url(secret.get_secret_value()).set(database=name).render_as_string(hide_password=False)


def keycloak_url(base: Settings) -> str:
    """Where Keycloak really is: Windows reserves other ports after each restart, so a dev stack may have moved."""
    if os.environ.get("NEXUS_KEYCLOAK_URL"):
        return base.keycloak_url
    file = str(BACKEND_ROOT / "compose.yaml")
    found = subprocess.run(
        ["docker", "compose", "-f", file, "port", "keycloak", "8080"],
        cwd=BACKEND_ROOT,
        check=False,
        capture_output=True,
        text=True,
    )
    address = found.stdout.strip()
    return f"http://{address}" if found.returncode == 0 and address.startswith("127.0.0.1:") else base.keycloak_url


def demo_environment(base: Settings, keys_url: str, token: str) -> dict[str, str]:
    """The settings that differ from the development stack; the rest comes from `backend/.env`."""
    api = f"http://127.0.0.1:{API_PORT}"
    return {
        "NEXUS_DATABASE_URL": _with_name(base.database_url, DATABASE),
        "NEXUS_MIGRATE_DATABASE_URL": _with_name(base.migrate_database_url, DATABASE),
        "NEXUS_REDIS_URL": _with_name(base.redis_url, "1"),
        "NEXUS_VAULT_URL": keys_url,
        "NEXUS_VAULT_TOKEN": token,
        "NEXUS_S3_BUCKET": "nexus-demo",
        "NEXUS_KEYCLOAK_REALM": "nexus-demo",
        "NEXUS_API_PUBLIC_URL": api,
        "NEXUS_AGENT_PROBE_URL": f"{api}/healthz",
        "NEXUS_PORT": str(API_PORT),
        # Nothing of the demo leaves this machine.
        "NEXUS_AI_PROVIDER": "fake",
        "NEXUS_ANTHROPIC_API_KEY": "",
        "NEXUS_TELEMETRY_ENABLED": "false",
        "NEXUS_AGENT_COMMANDS": "off",
        "NEXUS_CONTROL_AGENT_TOKEN": "",
        "NEXUS_CAMERA_NETWORKS": "[]",
        "NEXUS_VIDEO_API_URL": "",
        "NEXUS_VIDEO_WEBRTC_URL": "",
    }


def use_demo() -> Settings:
    """Opens the key store and points this process, and those it starts, at the demo."""
    base = get_settings()
    if base.environment != "dev":
        raise DemoRefused("The demo runs only with NEXUS_ENVIRONMENT=dev.")
    keys_url = f"http://127.0.0.1:{os.environ.get('NEXUS_DEMO_KEYS_PORT', KEYS_PORT)}"
    with httpx2.Client(timeout=10.0, trust_env=False) as http:
        token = DemoKeys(keys_url, http, SECRETS).open()
    os.environ.update({"NEXUS_KEYCLOAK_URL": keycloak_url(base), **demo_environment(base, keys_url, token)})
    get_settings.cache_clear()
    settings = get_settings()
    guard(settings)
    return settings


def start_keys() -> None:
    file = str(BACKEND_ROOT / "compose.demo.yaml")
    if subprocess.run(
        ["docker", "compose", "-f", file, "up", "-d", "--wait"], cwd=BACKEND_ROOT, check=False
    ).returncode:
        raise DemoKeysError("The container of the demo key store did not start.")


def prepare() -> bool:
    """Key store, database and file bucket; True when the database is new. Repeating it changes nothing."""
    start_keys()
    settings = use_demo()
    owner = settings.migrate_database_url.get_secret_value()
    created = ensure_database(owner)
    config = Config(str(BACKEND_ROOT / "alembic.ini"))
    config.attributes["url"] = owner
    config.attributes["app_db_password"] = settings.app_db_password.get_secret_value()
    command.upgrade(config, "head")
    S3Store(settings).ensure_bucket()
    return created


def main() -> None:
    utf8_console()
    parser = argparse.ArgumentParser(description="Start the local NexusCampus demo.")
    parser.add_argument("--prepare", action="store_true", help="set everything up, but do not start the API")
    args = parser.parse_args()
    try:
        created = prepare()
    except (DemoRefused, DemoKeysError) as exc:
        sys.exit(str(exc))
    except (OperationalError, ApiError):
        # The driver's message may hold the address of the database; the cause is nearly always this one.
        sys.exit("The development stack does not answer. Start it first: uv run --project backend nexus-compose-up")
    print(f"{DATABASE}: {'created and migrated' if created else 'ready'}")
    print(f"Campus on the demo: set NEXUS_API_URL=http://127.0.0.1:{API_PORT}, then pnpm --dir frontend dev:real")
    print("Stop: Ctrl+C here, then docker compose -f backend/compose.demo.yaml stop (this keeps all data)", flush=True)
    if not args.prepare:
        mark_boot_start()
        uvicorn.run("nexus.main:create_app", factory=True, host="127.0.0.1", port=API_PORT, loop=LOOP)


if __name__ == "__main__":
    main()
