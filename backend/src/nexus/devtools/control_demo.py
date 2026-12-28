"""`uv run --project backend nexus-control-demo [--reset] [--prepare]`: Nexus Control with the ten institutions of the
demo as its customers (NEX-925, D364).

It needs the development stack (`nexus-compose-up`). It creates and migrates `nexus_control_demo`, fills it when it is
empty or with `--reset`, and serves the API on port 8110. `--prepare` stops before the API starts.
"""

import argparse
import os
import sys

import uvicorn
from alembic import command
from sqlalchemy import create_engine
from sqlalchemy.engine import make_url
from sqlalchemy.exc import OperationalError

from nexus.control.settings import ControlSettings, get_control_settings
from nexus.core.timing import mark_boot_start, utf8_console
from nexus.demo.calendar import india_today
from nexus.demo.control.load import DATABASE, fill, is_empty
from nexus.devtools.control_db import alembic_config, ensure_database
from nexus.devtools.demo_stack import LOCAL_HOSTS, LOOP, DemoRefused
from nexus.settings import get_settings

API_PORT = 8110
APP_URL = "http://127.0.0.1:3210"


def guard(settings: ControlSettings) -> None:
    """Before anything is written: only `nexus_control_demo`, on this machine, in the dev environment."""
    if settings.environment != "dev" or get_settings().environment != "dev":
        raise DemoRefused("The demo runs only in the dev environment.")
    for address in (settings.owner_url(), settings.app_url()):
        url = make_url(address)
        if url.database != DATABASE or url.host not in LOCAL_HOSTS:
            raise DemoRefused(f"The demo of Nexus Control writes only to {DATABASE} on this machine.")


def demo_environment(base: ControlSettings) -> dict[str, str]:
    """What differs from the development backend. Billing engine, payments and signing keys are off: nothing leaves."""

    def named(address: str) -> str:
        return make_url(address).set(database=DATABASE).render_as_string(hide_password=False)

    return {
        "NEXUS_CONTROL_DATABASE_URL": named(base.app_url()),
        "NEXUS_CONTROL_MIGRATE_DATABASE_URL": named(base.owner_url()),
        "NEXUS_CONTROL_API_PUBLIC_URL": f"http://127.0.0.1:{API_PORT}",
        "NEXUS_CONTROL_APP_PUBLIC_URL": APP_URL,
        "NEXUS_CONTROL_OIDC_CLIENT_SECRET": "",
        "NEXUS_CONTROL_LAGO_API_KEY": "",
        "NEXUS_CONTROL_LAGO_WEBHOOK_KEY": "",
        "NEXUS_CONTROL_RAZORPAY_KEY_ID": "",
        "NEXUS_CONTROL_RAZORPAY_KEY_SECRET": "",
        "NEXUS_CONTROL_RAZORPAY_WEBHOOK_SECRET": "",
        "NEXUS_VAULT_TOKEN": "",
        "NEXUS_TELEMETRY_ENABLED": "false",
    }


def use_demo() -> ControlSettings:
    base = get_control_settings()
    if base.environment != "dev":
        raise DemoRefused("The demo runs only in the dev environment.")
    os.environ.update(demo_environment(base))
    get_settings.cache_clear()
    get_control_settings.cache_clear()
    settings = get_control_settings()
    guard(settings)
    return settings


def prepare(*, reset: bool) -> str:
    settings = use_demo()
    owner = settings.owner_url()
    ensure_database(owner)
    command.upgrade(alembic_config(owner, settings.app_password()), "head")
    engine = create_engine(owner)
    try:
        with engine.begin() as conn:
            if not reset and not is_empty(conn):
                return "ready, data kept"
            return f"filled with {fill(conn, india_today())} customers"
    finally:
        engine.dispose()


def main() -> None:
    utf8_console()
    parser = argparse.ArgumentParser(description="Start the local demo of Nexus Control.")
    parser.add_argument("--reset", action="store_true", help="replace the data, with all changes made in the demo")
    parser.add_argument("--prepare", action="store_true", help="set everything up, but do not start the API")
    args = parser.parse_args()
    try:
        state = prepare(reset=args.reset)
    except DemoRefused as exc:
        sys.exit(str(exc))
    except OperationalError:
        # The driver's message may hold the address of the database.
        sys.exit("The development stack does not answer. Start it first: uv run --project backend nexus-compose-up")
    print(f"{DATABASE}: {state}")
    print("App: pnpm --dir frontend dev:control:demo, then http://127.0.0.1:3210", flush=True)
    if not args.prepare:
        mark_boot_start()
        uvicorn.run("nexus.control.main:create_app", factory=True, host="127.0.0.1", port=API_PORT, loop=LOOP)


if __name__ == "__main__":
    main()
