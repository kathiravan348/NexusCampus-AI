"""`uv run --project backend nexus-demo create|reset <institution>|accounts|save|restore` (NEX-888, D356).

`create` stops when the institution is there already; `reset` replaces it, with all changes a visitor made. Both need
the demo stack: `nexus-demo-up --prepare`.
"""

import argparse
import sys
import time

from sqlalchemy import create_engine, text
from sqlalchemy.exc import OperationalError

from nexus.core.timing import utf8_console
from nexus.demo import accounts, sign_in
from nexus.demo.academy import ACADEMY
from nexus.demo.arts import ARTS
from nexus.demo.calendar import SUNDAY, academic_years, india_today
from nexus.demo.cbse import CBSE
from nexus.demo.engineering import ENGINEERING
from nexus.demo.institutions import Institution
from nexus.demo.load import DemoFailed, create
from nexus.demo.matric import MATRIC
from nexus.demo.nursery import NURSERY
from nexus.demo.nursing import NURSING
from nexus.demo.people import build
from nexus.demo.polytechnic import POLYTECHNIC
from nexus.demo.snapshot import fits, restore, save, saved
from nexus.demo.university import UNIVERSITY
from nexus.demo.wings import WINGS
from nexus.devtools.demo_keys import DemoKeysError
from nexus.devtools.demo_stack import DemoRefused, use_demo
from nexus.settings import Settings

INSTITUTIONS = {
    one.key: one for one in (MATRIC, CBSE, WINGS, NURSERY, ENGINEERING, ARTS, POLYTECHNIC, NURSING, ACADEMY, UNIVERSITY)
}


def _exists(settings: Settings, school: Institution) -> bool:
    engine = create_engine(settings.migrate_database_url.get_secret_value())
    try:
        with engine.connect() as conn:
            return conn.scalar(text("SELECT 1 FROM tenants WHERE id = :t"), {"t": school.tenant_id}) is not None
    finally:
        engine.dispose()


def _agreed(question: str, yes: bool) -> bool:
    return yes or input(f"{question} Type yes to go on: ").strip().lower() == "yes"


def _accounts(settings: Settings, school: Institution) -> None:
    years = academic_years(india_today())
    chosen = accounts.choose(school, years, build(school, years))
    sign_in.put(settings, school, chosen)
    print(f"{school.key}: sign in with NEXUS_DEMO_USER_PASSWORD of backend/.env")
    for one in chosen:
        print(f"  {one.email}  ({one.label})")


def _run(args: argparse.Namespace) -> None:
    settings = use_demo()
    start = time.perf_counter()
    if args.command == "save":
        if saved() and not _agreed("This replaces the saved copy.", args.yes):
            sys.exit("Nothing was changed.")
        print(f"saved: {save(settings) / 1e6:.1f} MB in {time.perf_counter() - start:.0f} s")
        return
    if args.command == "restore":
        fits(settings)
        if not _agreed("This replaces the whole demo with the saved copy.", args.yes):
            sys.exit("Nothing was changed.")
        restore(settings)
        print(f"restored in {time.perf_counter() - start:.0f} s")
        return
    if args.command == "accounts":
        for school in INSTITUTIONS.values():
            if _exists(settings, school):
                _accounts(settings, school)
        return
    today = india_today()
    if today.weekday() == SUNDAY:
        print("Today is a Sunday: the demo shows a closed day until tomorrow.")
    if args.command == "reset" and args.all == bool(args.institution):
        sys.exit("Name one institution, or use --all.")
    schools = list(INSTITUTIONS.values()) if getattr(args, "all", False) else [INSTITUTIONS[args.institution]]
    if args.command == "create" and _exists(settings, schools[0]):
        sys.exit(f"{schools[0].key} is there already; reset replaces it.")
    for school in schools:
        start = time.perf_counter()
        counts = create(settings, school, today)
        print(f"{school.key}: {sum(counts.values())} rows in {time.perf_counter() - start:.0f} s")
        print("  " + ", ".join(f"{count} {table}" for table, count in counts.items()))
        _accounts(settings, school)


def main() -> None:
    utf8_console()
    parser = argparse.ArgumentParser(prog="nexus-demo", description="Fill, reset and save the local demo.")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("create").add_argument("institution", choices=sorted(INSTITUTIONS))
    reset = commands.add_parser("reset", help="replaces the data, with all changes made in the demo")
    reset.add_argument("institution", nargs="?", choices=sorted(INSTITUTIONS))
    reset.add_argument("--all", action="store_true")
    commands.add_parser("accounts", help="puts the demo accounts into Keycloak again and lists them")
    for name in ("save", "restore"):
        commands.add_parser(name).add_argument("--yes", action="store_true", help="do not ask")
    try:
        _run(parser.parse_args())
    except (DemoRefused, DemoKeysError, DemoFailed) as exc:
        sys.exit(str(exc))
    except OperationalError:
        sys.exit("The demo database does not answer. Run nexus-demo-up --prepare first.")


if __name__ == "__main__":
    main()
