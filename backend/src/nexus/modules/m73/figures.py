"""Group figures job (D286): totals per group, institution and campus, worked out from the real records.

Only totals leave this file. A cell built from fewer than five people has no value (D216 rule 1), and neither has
anything that would give it away: the smallest other cell beside it, and the cells under a hidden one. A figure that
nobody is part of has no value either, but is not marked as hidden.
"""

import logging
from collections import defaultdict
from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import datetime, timedelta

from sqlalchemy import delete, select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from nexus.core.errors import ApiError
from nexus.core.tenancy import TenantContext, tenant_transaction
from nexus.modules.m01.models import Campus, Institution
from nexus.modules.m17.latest import LATEST
from nexus.modules.m73.models import KpiValue
from nexus.settings import Settings

log = logging.getLogger("nexus.m73.figures")
MIN_PEOPLE = 5
PERIOD = timedelta(days=89)  # 90 days with the last one
Scope = tuple[str | None, str | None]  # institution, campus

_LEARNERS = """
    SELECT institution_id, campus_id, count(*) AS people, count(*) AS top, 1 AS bottom, NULL AS currency
    FROM learners WHERE status IN ('enrolled', 'on_leave') GROUP BY 1, 2"""
_STAFF = """
    SELECT r.institution_id, coalesce(p.campus_id, r.campus_id) AS campus_id, count(DISTINCT r.id) AS people,
           count(DISTINCT r.id) AS top, 1 AS bottom, NULL AS currency
    FROM staff_employments e JOIN role_profiles r ON r.id = e.staff_profile_id
    LEFT JOIN positions p ON p.id = e.position_id
    WHERE e.status IN ('active', 'on_notice') GROUP BY 1, 2"""
_ATTENDANCE = f"""
    SELECT l.institution_id, l.campus_id, count(DISTINCT m.learner_id) AS people,
           count(*) FILTER (WHERE m.status IN ('present', 'late', 'remote')) AS top, count(*) AS bottom,
           NULL AS currency
    FROM attendance_marks m JOIN attendance_sessions s ON s.id = m.session_id JOIN learners l ON l.id = m.learner_id
    WHERE s.status IN ('submitted', 'locked') AND s.date BETWEEN :from AND :to
      AND m.status IN ('present', 'late', 'remote', 'absent')
      AND {LATEST} GROUP BY 1, 2"""  # noqa: S608
_STAFF_ATTENDANCE = """
    SELECT r.institution_id, r.campus_id, count(DISTINCT d.staff_profile_id) AS people,
           count(*) FILTER (WHERE d.status IN ('present', 'late', 'half_day')) AS top, count(*) AS bottom,
           NULL AS currency
    FROM staff_attendance_days d JOIN role_profiles r ON r.id = d.staff_profile_id
    WHERE d.date BETWEEN :from AND :to AND d.status IN ('present', 'late', 'half_day', 'absent') GROUP BY 1, 2"""
_FEES = """
    SELECT l.institution_id, l.campus_id, count(DISTINCT i.learner_id) AS people, sum({top}) AS top,
           sum(i.total) AS bottom, i.currency
    FROM fee_invoices i JOIN learners l ON l.id = i.learner_id
    WHERE i.status IN ('issued', 'part_paid', 'paid') AND i.issued_on BETWEEN :from AND :to
    GROUP BY 1, 2, i.currency"""
_ADMISSIONS = """
    SELECT institution_id, NULL AS campus_id, count(*) AS people,
           count(*) FILTER (WHERE status IN ('accepted', 'enrolled')) AS top, count(*) AS bottom, NULL AS currency
    FROM applications
    WHERE status <> 'draft' AND (submitted_at AT TIME ZONE 'UTC')::date BETWEEN :from AND :to GROUP BY 1"""

RATES = {
    "attendance_rate": _ATTENDANCE,
    "fee_collection_rate": _FEES.format(top="i.paid"),
    "staff_attendance_rate": _STAFF_ATTENDANCE,
    "admissions_conversion": _ADMISSIONS,
}


@dataclass
class Cell:
    people: int = 0
    top: int = 0
    bottom: int = 0
    currencies: set[str] = field(default_factory=set)
    hidden: bool = False

    def add(self, other: "Cell") -> None:
        self.people += other.people
        self.top += other.top
        self.bottom += other.bottom
        self.currencies |= other.currencies


def _hide(parent: Cell, children: Iterable[Cell]) -> None:
    """Hides small cells; a hidden one is never alone, since the total less the others would give it away."""
    cells = sorted((cell for cell in children if cell.people > 0), key=lambda cell: cell.people)
    for index, cell in enumerate(cells):
        cell.hidden = parent.hidden or cell.people < MIN_PEOPLE or (index == 1 and cells[0].hidden)


def roll_up(facts: dict[Scope, Cell], campuses: dict[str, list[str]]) -> dict[Scope, Cell]:
    """Totals of the group, each of its institutions and their campuses, small cells hidden."""
    group = Cell()
    institutions: dict[str, Cell] = {}
    # People without a campus are a cell too; it is not shown, but it can give another one away.
    parts: dict[str, dict[str | None, Cell]] = {}
    for institution, known in campuses.items():
        total = Cell()
        cells: dict[str | None, Cell] = {campus: Cell() for campus in known}
        for (owner, campus), fact in facts.items():
            if owner == institution:
                cells.setdefault(campus if campus in known else None, Cell()).add(fact)
                total.add(fact)
        institutions[institution], parts[institution] = total, cells
        group.add(total)
    group.hidden = 0 < group.people < MIN_PEOPLE
    _hide(group, institutions.values())
    result: dict[Scope, Cell] = {(None, None): group}
    for institution, total in institutions.items():
        _hide(total, parts[institution].values())
        result[(institution, None)] = total
        result.update({(institution, campus): cell for campus, cell in parts[institution].items() if campus})
    return result


async def _facts(session: AsyncSession, sql: str, params: dict[str, object]) -> dict[Scope, Cell]:
    facts: dict[Scope, Cell] = defaultdict(Cell)
    for row in (await session.execute(text(sql), params)).mappings():
        currencies = {row["currency"]} if row["currency"] else set()
        cell = Cell(int(row["people"]), int(row["top"]), int(row["bottom"]), currencies)
        # The same learner can have invoices in two currencies: at most the larger count is certain.
        known = facts[(row["institution_id"], row["campus_id"])]
        people = max(known.people, cell.people) if known.currencies else known.people + cell.people
        known.add(cell)
        known.people = people
    return facts


async def compute(session: AsyncSession, ctx: TenantContext, now: datetime) -> int:
    """Replaces the figures of every group of the tenant; returns the number of rows."""
    end = now.date()
    params: dict[str, object] = {"from": end - PERIOD, "to": end}
    groups: dict[str, dict[str, list[str]]] = defaultdict(dict)
    money: dict[str, str] = {}
    for institution in await session.scalars(select(Institution).order_by(Institution.id)):
        if institution.group_id is not None:
            groups[institution.group_id][institution.id] = []
            money.setdefault(institution.group_id, institution.currency)
            money[institution.id] = institution.currency
    for campus in await session.scalars(select(Campus).order_by(Campus.id)):
        for owned in groups.values():
            if campus.institution_id in owned:
                owned[campus.institution_id].append(campus.id)
    learners = await _facts(session, _LEARNERS, params)
    staff = await _facts(session, _STAFF, params)
    owed = await _facts(session, _FEES.format(top="i.total - i.paid"), params)
    rates = {code: await _facts(session, sql, params) for code, sql in RATES.items()}
    await session.execute(delete(KpiValue))
    count = 0
    for group_id, campuses in groups.items():
        enrolled, employed = roll_up(learners, campuses), roll_up(staff, campuses)
        figures: list[tuple[str, str, Scope, int | None, str | None, bool]] = []
        for code, unit, cells in (("enrolment", "count", enrolled), ("staff_count", "count", employed)):
            figures += [
                (code, unit, s, None if c.hidden or not c.people else c.top, None, c.hidden) for s, c in cells.items()
            ]
        for scope, cell in roll_up(owed, campuses).items():
            unit_of = next(iter(cell.currencies)) if len(cell.currencies) == 1 else money[scope[0] or group_id]
            shown = not cell.hidden and len(cell.currencies) == 1  # amounts of two currencies are never added up
            figures.append(
                ("fees_outstanding", "minor_units", scope, cell.top if shown else None, unit_of, cell.hidden)
            )
        for code, facts in rates.items():
            for scope, cell in roll_up(facts, campuses).items():
                if code == "admissions_conversion" and scope[1] is not None:
                    continue  # an application is made to an institution, not to a campus
                known = not cell.hidden and cell.bottom > 0 and len(cell.currencies) <= 1
                rate = min(cell.top * 10_000 // cell.bottom, 10_000) if known else None
                figures.append((code, "bps", scope, rate, None, cell.hidden))
        for scope, cell in enrolled.items():
            other = employed[scope]
            hidden = cell.hidden or other.hidden
            ratio = None if hidden or not cell.people or not other.people else round(cell.people / other.people)
            figures.append(("learner_staff_ratio", "count", scope, ratio, None, hidden))
        for code, unit, (institution_id, campus_id), value, currency, hidden in figures:
            session.add(
                KpiValue(
                    tenant_id=ctx.tenant_id,
                    group_id=group_id,
                    institution_id=institution_id,
                    campus_id=campus_id,
                    code=code,
                    period_from=params["from"],
                    period_to=end,
                    unit=unit,
                    value=value,
                    currency=currency,
                    suppressed=hidden,
                    computed_at=now,
                )
            )
        count += len(figures)
    await session.flush()
    return count


async def compute_all(sessions: async_sessionmaker[AsyncSession], settings: Settings, now: datetime) -> int:
    async with sessions() as session:
        tenants = list((await session.execute(text("SELECT * FROM nexus_audit_tenants()"))).scalars())
    total = 0
    for tenant_id in tenants:
        try:
            ctx = TenantContext(tenant_id)
            async with tenant_transaction(sessions, ctx, settings, write=True) as session:
                total += await compute(session, ctx, now)
        except ApiError:
            log.info("group figures skipped tenant")
        except Exception:
            log.warning("group figures failed for tenant")
    return total
