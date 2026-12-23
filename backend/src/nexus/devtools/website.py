"""`nexus-website add|names`: makes a website for an institution, and checks who owns the names schools chose (D297).

A school proves its name with a DNS record: `_nexus-site.<name>` of type TXT that holds the id of its website. Only the
owner of the name can write that, so the id needs no secret. The app itself cannot mark a name as proved.
"""

import argparse
import asyncio
import sys
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Literal

import dns.exception
import dns.resolver
from sqlalchemy import Engine, create_engine, select, text, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.ids import new_id
from nexus.core.tenancy import TENANT_SETTING, TenantContext
from nexus.core.timing import utf8_console
from nexus.core.validation import is_locale
from nexus.modules.m01.models import Institution
from nexus.modules.m03.models import Theme
from nexus.modules.m78.models import Site
from nexus.settings import get_settings

Answer = Literal["proved", "missing", "unknown"]
RECORD = "_nexus-site"
LOOP = asyncio.SelectorEventLoop  # what the database driver needs on Windows


def look_up(domain: str, site_id: str) -> Answer:
    """`unknown` when DNS did not answer: a proof is never taken away because of a fault."""
    try:
        records = dns.resolver.resolve(f"{RECORD}.{domain}.", "TXT", lifetime=10)
    except (dns.resolver.NXDOMAIN, dns.resolver.NoAnswer):
        return "missing"
    except dns.exception.DNSException:
        return "unknown"
    found = {b"".join(getattr(record, "strings", ())) for record in records}
    return "proved" if site_id.encode() in found else "missing"


def check_names(engine: Engine, ask: Callable[[str, str], Answer] = look_up) -> list[tuple[str, str, Answer]]:
    """Asks for every chosen name again; a name whose record is gone stops working."""
    with engine.connect() as conn:
        claims = conn.execute(
            select(Site.id, Site.custom_domain, Site.domain_verified_at)
            .where(Site.custom_domain.is_not(None))
            .order_by(Site.domain_verified_at.nulls_last(), Site.id)
        ).all()
    results: list[tuple[str, str, Answer]] = []
    for site_id, domain, proved_at in claims:
        assert domain is not None
        answer = ask(domain, site_id)
        if answer != "unknown" and (answer == "proved") != (proved_at is not None):
            value = datetime.now(UTC) if answer == "proved" else None
            same = update(Site).where(Site.id == site_id, Site.custom_domain == domain)  # not changed in the meantime
            with engine.begin() as conn:
                conn.execute(same.values(domain_verified_at=value))
        results.append((site_id, domain, answer))
    return results


async def _add(db: AsyncSession, tenant: str, institution_id: str, name: str, locales: list[str]) -> str:
    await db.execute(text("SELECT set_config(:n, :t, true)"), {"n": TENANT_SETTING, "t": tenant})
    institution = await db.get(Institution, institution_id)
    if institution is None or institution.tenant_id != tenant:
        raise ValueError("this tenant has no such institution")
    if await db.scalar(select(Site.id).where(Site.institution_id == institution_id)):
        raise ValueError("this institution has a website already")
    layers = {"institution": institution_id, "group": institution.group_id, "platform": None}
    themes = (await db.scalars(select(Theme).where(Theme.tenant_id == tenant))).all()
    fits = [
        t.id for kind, target in layers.items() for t in themes if (t.scope_kind, t.scope_target_id) == (kind, target)
    ]
    if not fits:
        raise ValueError("this tenant has no theme")
    site = Site(
        id=new_id("wst"),
        tenant_id=tenant,
        institution_id=institution_id,
        name=name,
        default_locale=locales[0],
        locales=locales,
        theme_id=fits[0],
        status="draft",
        created_at=datetime.now(UTC),
    )
    db.add(site)
    await db.flush()
    event = AuditInput(
        action="m78.website.created",
        actor_kind="system",
        target_type="website",
        target_id=site.id,
        changes=changes("institutionId", "name", "locales"),
    )
    await record_audit(db, TenantContext(tenant), event)
    return site.id


async def add(owner_url: str, tenant: str, institution_id: str, name: str, locales: list[str]) -> str:
    """A draft website without pages. The first language is the main one."""
    if not 1 <= len(locales) <= 10 or len(set(locales)) != len(locales) or not all(map(is_locale, locales)):
        raise ValueError("name 1 to 10 different languages, such as en-IN")
    engine = create_async_engine(owner_url)
    try:
        async with async_sessionmaker(engine)() as db, db.begin():
            return await _add(db, tenant, institution_id, name.strip(), locales)
    finally:
        await engine.dispose()


def main() -> None:
    utf8_console()
    parser = argparse.ArgumentParser(description="Websites of institutions.")
    steps = parser.add_subparsers(dest="step", required=True)
    new = steps.add_parser("add")
    new.add_argument("tenant")
    new.add_argument("institution")
    new.add_argument("--name", required=True)
    new.add_argument("--language", action="append", required=True)
    steps.add_parser("names")
    args = parser.parse_args()
    url = get_settings().migrate_database_url.get_secret_value()
    try:
        if args.step == "add":
            print(asyncio.run(add(url, args.tenant, args.institution, args.name, args.language), loop_factory=LOOP))
            return
        engine = create_engine(url)
        try:
            for site_id, domain, answer in check_names(engine):
                hint = "" if answer == "proved" else f'  needs: {RECORD}.{domain} TXT "{site_id}"'
                print(f"{domain}  {answer}{hint}")
        finally:
            engine.dispose()
    except ValueError as exc:
        sys.exit(str(exc))


if __name__ == "__main__":
    main()
