"""Financial years and their opening balances (NEX-808), as `m19Years.ts`.

Everything that writes in the books of one institution takes the same lock, so a year cannot close under an entry.
"""

from collections.abc import Sequence
from datetime import UTC, date, datetime

from sqlalchemy import exists, func, literal_column, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from nexus.core.ids import new_id
from nexus.core.pagination import Page, PageQuery
from nexus.core.permissions import Authorized
from nexus.modules.m01.places import allowed_at, in_places
from nexus.modules.m02.service import audit
from nexus.modules.m15.service import invalid
from nexus.modules.m15.writes import conflict
from nexus.modules.m18.service import active_staff_id, not_found
from nexus.modules.m19.models import FinancialYear, JournalEntry, LedgerAccount
from nexus.modules.m19.schemas import FinancialYearIn, FinancialYearOut, JournalEntryOut, OpeningBalancesIn

MANAGE, READ = "m19.accounts.manage", "m19.accounts.read"
BALANCE_KINDS = ("asset", "liability", "equity")


async def lock_books(db: AsyncSession, institution_id: str) -> None:
    await db.execute(text("SELECT pg_advisory_xact_lock(hashtext('m19.books:' || :id))"), {"id": institution_id})


async def may_book(db: AsyncSession, institution_id: str, day: date) -> bool:
    """An entry needs a date in an open year, once the institution has years. Holds the books until the commit."""
    await lock_books(db, institution_id)
    mine = FinancialYear.institution_id == institution_id
    if not await db.scalar(select(exists().where(mine))):
        return True
    open_then = exists().where(
        mine, FinancialYear.status == "open", FinancialYear.starts_on <= day, FinancialYear.ends_on >= day
    )
    return bool(await db.scalar(select(open_then)))


async def enter(auth: Authorized, institution_id: str) -> None:
    await active_staff_id(auth)
    if not await allowed_at(auth, MANAGE, institution_id, None):
        raise invalid("institutionId", "Institution does not belong to your place")
    await lock_books(auth.ctx.db, institution_id)


async def own[Row: (LedgerAccount, FinancialYear)](auth: Authorized, model: type[Row], row_id: str) -> Row:
    """A row of a place where the caller keeps the books, locked against other writers."""
    await active_staff_id(auth)
    row = await auth.ctx.db.get(model, row_id)
    if row is None or not await allowed_at(auth, MANAGE, row.institution_id, None):
        raise not_found()
    await lock_books(auth.ctx.db, row.institution_id)
    await auth.ctx.db.refresh(row)
    return row


async def shown(auth: Authorized, rows: Sequence[FinancialYear]) -> list[FinancialYearOut]:
    openings: dict[str, list[str]] = {row.id: [] for row in rows}
    for year_id, currency in await auth.ctx.db.execute(
        select(JournalEntry.opening_year_id, JournalEntry.currency)
        .where(JournalEntry.opening_year_id.in_(openings))
        .order_by(JournalEntry.currency)
    ):
        openings[str(year_id)].append(currency)
    names = [name for name in FinancialYearOut.model_fields if name != "opening_currencies"]
    return [
        FinancialYearOut.model_validate(
            {**{name: getattr(row, name) for name in names}, "opening_currencies": openings[row.id]}
        )
        for row in rows
    ]


async def year_page(auth: Authorized, page: PageQuery) -> Page[FinancialYearOut]:
    """Newest first, of the places where the caller reads the books. A financial year has no campus."""
    db = auth.ctx.db
    mine = in_places(auth, READ, FinancialYear.institution_id, literal_column("NULL::text"))
    total = await db.scalar(select(func.count()).select_from(FinancialYear).where(mine))
    query = select(FinancialYear).where(mine).order_by(FinancialYear.starts_on.desc(), FinancialYear.id)
    rows = (await db.scalars(query.offset((page.page - 1) * page.page_size).limit(page.page_size))).all()
    return Page(items=await shown(auth, rows), page=page.page, page_size=page.page_size, total=int(total or 0))


async def save_year(auth: Authorized, data: FinancialYearIn, year_id: str | None = None) -> FinancialYearOut:
    db, now = auth.ctx.db, datetime.now(UTC)
    row = None if year_id is None else await own(auth, FinancialYear, year_id)
    if row is None:
        await enter(auth, data.institution_id)
    elif row.institution_id != data.institution_id:
        raise invalid("institutionId", "It stays in its institution")
    others = (
        await db.scalars(
            select(FinancialYear).where(
                FinancialYear.institution_id == data.institution_id, FinancialYear.id != (year_id or "")
            )
        )
    ).all()
    if row is not None and (row.starts_on, row.ends_on) != (data.starts_on, data.ends_on):
        if row.status != "open":
            raise conflict("status", "The year is closed")
        if (await shown(auth, [row]))[0].opening_currencies:
            raise conflict("startsOn", "The dates stay once the year has opening balances")
    if any(data.starts_on <= other.ends_on and data.ends_on >= other.starts_on for other in others):
        raise conflict("startsOn", "The dates overlap another year")
    if (row is None or row.status == "open") and any(
        other.status == "closed" and other.starts_on > data.starts_on for other in others
    ):
        raise conflict("startsOn", "A later year is closed already")
    fields = data.model_dump(exclude={"institution_id"})
    if row is None:
        row = FinancialYear(
            id=new_id("fyr"),
            tenant_id=auth.ctx.tenant.tenant_id,
            institution_id=data.institution_id,
            status="open",
            created_at=now,
            updated_at=now,
            **fields,
        )
        db.add(row)
    else:
        for name, value in fields.items():
            setattr(row, name, value)
        row.updated_at = max(now, row.updated_at)
    await db.flush()
    action = "m19.financialYear.created" if year_id is None else "m19.financialYear.updated"
    await audit(auth, action, "financialYear", row.id, list(data.model_dump(by_alias=True)))
    return (await shown(auth, [row]))[0]


async def add_opening(
    auth: Authorized, year: FinancialYear, currency: str, lines: list[dict[str, object]]
) -> JournalEntry:
    entry = JournalEntry(
        id=new_id("je").replace("_", "-", 1),
        tenant_id=year.tenant_id,
        institution_id=year.institution_id,
        posted_on=year.starts_on,
        reference=f"OPENING {year.name}",
        currency=currency,
        lines=lines,
        source="manual",
        created_at=datetime.now(UTC),
        opening_year_id=year.id,
    )
    auth.ctx.db.add(entry)
    await auth.ctx.db.flush()
    await audit(auth, "m19.openingBalances.created", "journalEntry", entry.id, ["currency", "lines"])
    return entry


async def open_balances(auth: Authorized, year_id: str, data: OpeningBalancesIn) -> JournalEntryOut:
    db = auth.ctx.db
    year = await own(auth, FinancialYear, year_id)
    if year.status != "open":
        raise conflict("status", "The year is closed")
    if data.currency in (await shown(auth, [year]))[0].opening_currencies:
        raise conflict("currency", "This year has opening balances in this currency")
    known = set(
        await db.scalars(
            select(LedgerAccount.id).where(
                LedgerAccount.institution_id == year.institution_id,
                LedgerAccount.active.is_(True),
                LedgerAccount.kind.in_(BALANCE_KINDS),
            )
        )
    )
    for at, line in enumerate(data.lines):
        if line.account_id not in known:
            raise invalid(f"lines.{at}.accountId", "Choose an active asset, liability or equity account")
    entry = await add_opening(auth, year, data.currency, [line.model_dump(by_alias=True) for line in data.lines])
    return JournalEntryOut.model_validate(entry, from_attributes=True)
