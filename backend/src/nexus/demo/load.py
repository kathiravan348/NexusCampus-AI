"""Writes one demo institution (NEX-888): the product's own provisioning, then its people in large batches.

Rows are written inside the tenant's context and sealed like the app does. Callers check `demo_stack.guard` first.
"""

import json
from datetime import date
from functools import cache
from importlib import import_module
from importlib.util import find_spec
from itertools import product
from typing import Any

import httpx2
from sqlalchemy import Connection, create_engine, text
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

from nexus.agent.tenant_export import ENCRYPTED_COLUMNS
from nexus.core.tenancy import TENANT_SETTING
from nexus.core.vault import HttpVault, Vault
from nexus.demo import (
    accounts,
    appraisal,
    attendance,
    cover,
    exam_rows,
    exams,
    fees,
    hiring,
    homework,
    news,
    report_cards,
    timetable,
    transport,
)
from nexus.demo.calendar import academic_years
from nexus.demo.campus import Campus
from nexus.demo.house import House
from nexus.demo.institutions import Institution
from nexus.demo.like import retold
from nexus.demo.payroll import Payroll
from nexus.demo.people import build
from nexus.demo.rows import tables
from nexus.demo.school_life import SchoolLife, together
from nexus.demo.shared import SHARED
from nexus.demo.staff_clock import StaffClock
from nexus.demo.staff_leave import StaffLeave
from nexus.demo.structure import Row, Tables
from nexus.modules.m02.keycloak_admin import HttpKeycloakAdmin
from nexus.provisioning.plans import ensure_plans
from nexus.provisioning.tenant import ProvisionOwner, ProvisionTenantArgs, _run_async, provision_tenant
from nexus.seed.stage3 import Sealer
from nexus.settings import Settings

BATCH = 5_000


class DemoFailed(Exception):
    """A demo institution could not be written; the message holds no personal data."""


def _scope(conn: Connection, tenant_id: str) -> None:
    conn.execute(text("SELECT set_config(:n, :t, true)"), {"n": TENANT_SETTING, "t": tenant_id})


def write(conn: Connection, sealer: Sealer, table: str, rows: list[Row]) -> int:
    """Inserts rows of one table; all must have the same columns. The database reads each batch as one JSON value."""
    if not rows:
        return 0
    columns = ", ".join(f'"{name}"' for name in rows[0])
    statement = text(
        f"INSERT INTO {table} ({columns}) SELECT {columns} "  # noqa: S608  (names come from this package)
        f"FROM jsonb_populate_recordset(NULL::{table}, CAST(:rows AS jsonb))"
    )
    secret = [name for name in rows[0] if (table, name) in ENCRYPTED_COLUMNS]
    # The same few sentences come back often; each is sealed once.
    known: dict[tuple[str, str], Any] = {}
    for start in range(0, len(rows), BATCH):
        batch = rows[start : start + BATCH]
        if secret:
            batch = [dict(row) for row in batch]
            for row, name in product(batch, secret):
                key = (name, json.dumps(row[name]))
                if key not in known:
                    known[key] = sealer.seal(row["tenant_id"], table, name, row[name])
                row[name] = known[key]
        conn.execute(statement, {"rows": json.dumps(batch, default=str, ensure_ascii=False)})
    return len(rows)


def remove(conn: Connection, tenant_id: str) -> None:
    """Deletes everything of one tenant. Triggers and references are off for this transaction only: some tables are
    append-only by trigger, and checking millions of rows one by one would take minutes. Every table that has a
    tenant is emptied for it, so nothing is left that points nowhere."""
    _scope(conn, tenant_id)
    conn.execute(text("SET LOCAL session_replication_role = replica"))
    names = conn.scalars(
        text(
            "SELECT c.table_name FROM information_schema.columns c JOIN information_schema.tables t "
            "USING (table_schema, table_name) WHERE c.table_schema = 'public' AND c.column_name = 'tenant_id' "
            "AND t.table_type = 'BASE TABLE' ORDER BY 1"
        )
    ).all()
    for name in names:
        conn.execute(text(f'DELETE FROM "{name}" WHERE tenant_id = :t'), {"t": tenant_id})  # noqa: S608
    conn.execute(text("DELETE FROM tenants WHERE id = :t"), {"t": tenant_id})


async def _provision(settings: Settings, url: str, vault: Vault | None, school: Institution) -> None:
    engine = create_async_engine(url)
    try:
        async with AsyncSession(engine) as session, session.begin():
            await ensure_plans(session)
    finally:
        await engine.dispose()
    args = ProvisionTenantArgs(
        tenant_id=school.tenant_id,
        name=school.name,
        institution_type=school.type,  # type: ignore[arg-type]
        region="in",
        plan_code="enterprise",
        owner=ProvisionOwner(legal_name="Demo", work_email=f"demo@{school.domain}"),
    )
    async with httpx2.AsyncClient(timeout=20, trust_env=False) as http:
        report = await provision_tenant(
            settings,
            vault or HttpVault(settings, http),
            HttpKeycloakAdmin(settings, http),
            args,
            owner_url=url,
            invite_owner=False,
        )
    if report.reason:
        raise DemoFailed(f"{school.key}: stopped at {report.failed_step or 'the start'} ({report.reason}).")


def _finish_institution(conn: Connection, school: Institution, opened: date) -> None:
    """Live since years, one campus, and every module that fits switched on."""
    conn.execute(
        text("UPDATE institutions SET live_at = :d, created_at = :d WHERE id = :i"),
        {"d": opened, "i": school.institution_id},
    )
    address = {
        "line1": "1, Example Campus Road",
        "city": school.city,
        "region": "Tamil Nadu",
        "postalCode": school.postal_code,
        "countryCode": "IN",
    }
    conn.execute(
        text(
            "INSERT INTO campuses (id, tenant_id, institution_id, code, name, address) "
            "VALUES (:id, :t, :i, 'MAIN', :name, CAST(:address AS jsonb))"
        ),
        {
            "id": school.campus_id,
            "t": school.tenant_id,
            "i": school.institution_id,
            "name": f"{school.city} campus",
            "address": json.dumps(address),
        },
    )
    conn.execute(
        text("UPDATE entitlements SET enabled = NOT (module_id = ANY(:off)) WHERE tenant_id = :t AND source <> 'core'"),
        {"t": school.tenant_id, "off": sorted(school.without)},
    )


def _shared(conn: Connection, sealer: Sealer) -> None:
    """Rules of the country and lists for all, which belong to no institution: written once and kept."""
    for table, rows in SHARED:
        known = set(conn.scalars(text(f"SELECT id FROM {table}")))  # noqa: S608  (own names)
        write(conn, sealer, table, [row for row in rows if row["id"] not in known])


def fitting(school: Institution, rows: Tables) -> Tables:
    """Without the tables of modules that are switched off here, and in the words of the place."""
    off = {table for module in school.without for table in tables_of(module)}
    return [(table, retold(content, school.words)) for table, content in rows if table not in off]


@cache
def tables_of(module: str) -> frozenset[str]:
    name = f"nexus.modules.{module.lower()}.models"
    if not find_spec(f"nexus.modules.{module.lower()}") or not find_spec(name):
        return frozenset()
    found = import_module(name)
    own = (one for one in vars(found).values() if isinstance(one, type) and one.__module__ == name)
    return frozenset(one.__tablename__ for one in own if hasattr(one, "__tablename__"))


def plan_rows(school: Institution, today: date) -> tuple[list[tuple[str, list[Row]]], attendance.Rolls, House]:
    """All tables of an institution in the order to write them, without a database."""
    years = academic_years(today)
    community = build(school, years)
    chosen = accounts.choose(school, years, community)
    plan = timetable.slots(school, years, community.teaching)
    child = accounts.parent_of_two(community)[1]
    place = child.places[-1]
    rolls = attendance.plan(school, years, community, today, place)
    teacher = community.teaching.leaders[years[-1].index, place.level.code, place.section]
    office = StaffLeave(school, years, community.staff, plan, today, teacher, community.former)
    clock = StaffClock(school, years, community, office, today, frozenset(one.person_id for one in chosen))
    riders = transport.rides(school, community)
    tests = exams.plan(school, years, community, rolls, today, teacher, place)
    money = fees.plan(school, years, community, riders, today, child.home)
    payroll = Payroll(school, years, community, clock, today)
    signs_in = [one for one in community.learners if one.email == chosen[-1].email]
    campus = Campus(
        school,
        years,
        community,
        today,
        (child, *(x for x in child.home.children if x is not child), *signs_in),
        tests.averages(),
    )
    life = SchoolLife(campus.kit, money, rolls)
    house = House(school, years, community, money, payroll, today, together(campus.takings(), life.takings()))
    taught_and_tested: Tables = (
        []
        if not tests.held
        else [
            *exam_rows.tables(school, community, tests, today),
            *report_cards.tables(school, years, community, tests, today),
            *homework.tables(school, years[-1], community, today),
        ]
    )
    rows = [
        *tables(school, years, community, today),
        *accounts.tables(school, years, community, chosen, today),
        *timetable.tables(school, years, plan),
        *attendance.tables(rolls),
        *office.tables(),
        *cover.tables(school, years, community, plan, office, today),
        *money.tables(),
        *(transport.tables(school, years, community, riders, rolls, office, today) if school.buses.lines else []),
        *taught_and_tested,
        *news.tables(school, years, community, tests.held, today),
        *hiring.tables(school, community, today),
        *clock.tables(),
        *payroll.tables(),
        *appraisal.tables(school, years, community, today),
        *house.tables(),
        *campus.tables(),
        *life.tables(),
    ]
    return fitting(school, rows), rolls, house


def create(
    settings: Settings, school: Institution, today: date, *, url: str | None = None, vault: Vault | None = None
) -> dict[str, int]:
    """Removes what the institution has and writes it anew. Returns rows by table."""
    owner_url = url or settings.migrate_database_url.get_secret_value()
    rows, rolls, house = plan_rows(school, today)
    opened = academic_years(today)[0].starts_on
    engine = create_engine(owner_url)
    counts: dict[str, int] = {}
    try:
        with engine.begin() as conn:
            remove(conn, school.tenant_id)
        _run_async(_provision(settings, owner_url, vault, school))
        sealer = Sealer(vault or HttpVault(settings, httpx2.AsyncClient(timeout=20, trust_env=False)))
        try:
            with engine.begin() as conn:
                _scope(conn, school.tenant_id)
                _finish_institution(conn, school, opened)
                _shared(conn, sealer)
                for table, content in rows:
                    counts[table] = counts.get(table, 0) + write(conn, sealer, table, content)
                house.close_years(conn)
                counts["attendance_marks"] = attendance.fill(conn, school.tenant_id, rolls)
        finally:
            sealer.close()
        with engine.connect().execution_options(isolation_level="AUTOCOMMIT") as conn:
            conn.execute(text("ANALYZE"))
    finally:
        engine.dispose()
    return counts
