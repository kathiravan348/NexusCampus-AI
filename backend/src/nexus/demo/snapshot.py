"""A saved copy of the demo database (NEX-888), so a demo is back in seconds instead of generated again.

The copy sits in `backend/.demo-dumps/` (git-ignored) beside a note of the key store that sealed it: with other keys its
sealed fields could not be read, so `restore` refuses it. The dump runs inside the database container;
no password is passed."""

import json
import subprocess
from pathlib import Path

import httpx2
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url

from nexus.demo.load import DemoFailed
from nexus.devtools.demo_stack import DATABASE
from nexus.settings import BACKEND_ROOT, Settings

FOLDER = BACKEND_ROOT / ".demo-dumps"
FRESH = f"{DATABASE}_restoring"
_DB = ["docker", "compose", "-f", str(BACKEND_ROOT / "compose.yaml"), "exec", "-T", "db"]


def key_store_id(settings: Settings) -> str:
    try:
        with httpx2.Client(timeout=10, trust_env=False) as http:
            return str(http.get(f"{settings.vault_url}/v1/sys/health").json()["cluster_id"])
    except (httpx2.HTTPError, KeyError, ValueError):
        raise DemoFailed("The demo key store does not answer. Start it with nexus-demo-up --prepare.") from None


def saved(folder: Path = FOLDER) -> bool:
    return (folder / "demo.dump").exists()


def save(settings: Settings, folder: Path = FOLDER) -> int:
    """Writes beside the old copy first. Returns the size in bytes."""
    folder.mkdir(exist_ok=True)
    fresh, note = folder / "demo.new", {"keyStore": key_store_id(settings)}
    with fresh.open("wb") as file:
        done = subprocess.run([*_DB, "pg_dump", "-U", "nexus", "-Fc", DATABASE], stdout=file, check=False)  # noqa: S603
    if done.returncode:
        raise DemoFailed("The copy was not made; the earlier one is still there.")
    fresh.replace(folder / "demo.dump")
    (folder / "demo.json").write_text(json.dumps(note), encoding="utf-8")
    return (folder / "demo.dump").stat().st_size


def fits(settings: Settings, folder: Path = FOLDER) -> None:
    if not saved(folder) or not (folder / "demo.json").exists():
        raise DemoFailed("There is no saved copy yet: run nexus-demo save first.")
    note = json.loads((folder / "demo.json").read_text(encoding="utf-8"))
    if note.get("keyStore") != key_store_id(settings):
        raise DemoFailed("The saved copy belongs to another key store; its protected fields could not be read.")


def restore(settings: Settings, folder: Path = FOLDER) -> None:
    """Fills a new database and only then swaps it in, so a broken copy never costs the running demo."""
    fits(settings, folder)
    admin = make_url(settings.migrate_database_url.get_secret_value()).set(database="postgres")
    engine = create_engine(admin, isolation_level="AUTOCOMMIT")
    try:
        with engine.connect() as conn:
            conn.execute(text(f"DROP DATABASE IF EXISTS {FRESH} WITH (FORCE)"))
            conn.execute(text(f"CREATE DATABASE {FRESH}"))
            with (folder / "demo.dump").open("rb") as file:
                done = subprocess.run(  # noqa: S603
                    [*_DB, "pg_restore", "-U", "nexus", "--exit-on-error", "-d", FRESH], stdin=file, check=False
                )
            if done.returncode:
                conn.execute(text(f"DROP DATABASE {FRESH} WITH (FORCE)"))
                raise DemoFailed("The saved copy could not be read; the demo is unchanged.")
            conn.execute(text(f"DROP DATABASE IF EXISTS {DATABASE} WITH (FORCE)"))
            conn.execute(text(f"ALTER DATABASE {FRESH} RENAME TO {DATABASE}"))
    finally:
        engine.dispose()
