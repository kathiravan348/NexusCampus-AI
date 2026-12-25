"""Closing a financial year and carrying its balances forward (NEX-808), as `m19Years.ts`."""

from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import exists, func, select, text

from nexus.core.permissions import Authorized
from nexus.modules.m01.models import Institution
from nexus.modules.m02.service import audit
from nexus.modules.m13.models import Learner
from nexus.modules.m15.service import invalid
from nexus.modules.m15.writes import conflict
from nexus.modules.m18.models import FeeInvoice, FeePayment, FeeRefund
from nexus.modules.m19.models import FinancialYear, JournalEntry, LedgerAccount
from nexus.modules.m19.schemas import (
    AccountBalance,
    CloseYearIn,
    ClosingCurrency,
    FinancialYearClosingOut,
    FinancialYearOut,
    Unsettled,
)
from nexus.modules.m19.years import BALANCE_KINDS, add_opening, own, shown

Balances = dict[str, int]

SUMS = text(
    """
    SELECT e.currency, line ->> 'accountId' AS account_id, a.kind, min(a.code) AS code,
           sum((line ->> 'debit')::numeric)::bigint AS debit, sum((line ->> 'credit')::numeric)::bigint AS credit
    FROM journal_entries e
    CROSS JOIN LATERAL jsonb_array_elements(e.lines) AS line
    JOIN ledger_accounts a ON a.id = line ->> 'accountId'
    WHERE e.institution_id = :institution AND e.posted_on BETWEEN :first AND :last
    GROUP BY e.currency, line ->> 'accountId', a.kind
    ORDER BY e.currency, code
    """
)


async def _next_year(auth: Authorized, year: FinancialYear) -> FinancialYear | None:
    found: FinancialYear | None = await auth.ctx.db.scalar(
        select(FinancialYear).where(
            FinancialYear.institution_id == year.institution_id,
            FinancialYear.starts_on == year.ends_on + timedelta(days=1),
        )
    )
    return found


async def _unsettled(auth: Authorized, year: FinancialYear) -> Unsettled:
    """Fee work of the year that still waits. It is shown, and does not stop the closing."""
    db, place = auth.ctx.db, year.institution_id
    invoices = await db.scalar(
        select(func.count())
        .select_from(FeeInvoice)
        .join(Learner, Learner.id == FeeInvoice.learner_id)
        .where(
            Learner.institution_id == place,
            FeeInvoice.status.in_(("issued", "part_paid")),
            FeeInvoice.issued_on <= year.ends_on,
        )
    )
    of_place = exists().where(
        FeeInvoice.id == func.any(FeePayment.invoice_ids),
        Learner.id == FeeInvoice.learner_id,
        Learner.institution_id == place,
    )
    refunds = await db.scalar(
        select(func.count())
        .select_from(FeeRefund)
        .join(FeePayment, FeePayment.id == FeeRefund.payment_id)
        .where(
            FeeRefund.status.in_(("requested", "approved")),
            func.date(FeeRefund.created_at) <= year.ends_on,
            of_place,
        )
    )
    return Unsettled(invoices=int(invoices or 0), refunds=int(refunds or 0))


async def _closing(auth: Authorized, year: FinancialYear) -> tuple[FinancialYearClosingOut, FinancialYear | None]:
    db = auth.ctx.db
    window = {"institution": year.institution_id, "first": year.starts_on, "last": year.ends_on}
    grouped: dict[str, list[tuple[str, str, int, int]]] = {}
    for row in await db.execute(SUMS, window):
        grouped.setdefault(row.currency, []).append((row.account_id, row.kind, row.debit, row.credit))
    following = await _next_year(auth, year)
    opened = [] if following is None else (await shown(auth, [following]))[0].opening_currencies
    currencies = []
    for currency, rows in grouped.items():
        income = sum(credit - debit for _, kind, debit, credit in rows if kind == "income")
        expense = sum(debit - credit for _, kind, debit, credit in rows if kind == "expense")
        currencies.append(
            ClosingCurrency(
                currency=currency,
                debit=sum(row[2] for row in rows),
                credit=sum(row[3] for row in rows),
                income=income,
                expense=expense,
                result=income - expense,
                accounts=[
                    AccountBalance(account_id=account, balance=debit - credit)
                    for account, kind, debit, credit in rows
                    if kind in BALANCE_KINDS and debit != credit
                ],
                next_year_has_opening=currency in opened,
            )
        )
    count = await db.scalar(
        select(func.count())
        .select_from(JournalEntry)
        .where(
            JournalEntry.institution_id == year.institution_id,
            JournalEntry.posted_on.between(year.starts_on, year.ends_on),
        )
    )
    earlier = exists().where(
        FinancialYear.institution_id == year.institution_id,
        FinancialYear.status == "open",
        FinancialYear.starts_on < year.starts_on,
    )
    zone = await db.scalar(select(Institution.time_zone).where(Institution.id == year.institution_id))
    closing = FinancialYearClosingOut(
        entry_count=int(count or 0),
        ended=year.ends_on < datetime.now(ZoneInfo(zone or "UTC")).date(),
        earlier_year_open=bool(await db.scalar(select(earlier))),
        next_year_id=None if following is None else following.id,
        unsettled=await _unsettled(auth, year),
        currencies=currencies,
    )
    return closing, following


async def preview(auth: Authorized, year_id: str) -> FinancialYearClosingOut:
    year = await own(auth, FinancialYear, year_id)
    if year.status != "open":
        raise conflict("status", "The year is closed")
    return (await _closing(auth, year))[0]


def carried(row: ClosingCurrency, result_account_id: str | None) -> Balances:
    """What the next year starts with; the result is on the credit side of the chosen equity account."""
    balances = {line.account_id: line.balance for line in row.accounts}
    if row.result != 0 and result_account_id is not None:
        balances[result_account_id] = balances.get(result_account_id, 0) - row.result
    return {account: balance for account, balance in balances.items() if balance != 0}


async def close(auth: Authorized, year_id: str, data: CloseYearIn) -> FinancialYearOut:
    db, now = auth.ctx.db, datetime.now(UTC)
    year = await own(auth, FinancialYear, year_id)
    if year.status != "open":
        raise conflict("status", "The year is closed")
    closing, following = await _closing(auth, year)
    if closing.earlier_year_open:
        raise conflict("earlierYearOpen", "Close the earlier year first")
    if not closing.ended:
        raise conflict("ended", "The year has not ended yet")
    if following is None:
        raise conflict("nextYearId", "Add the next year first")
    if closing.entry_count != data.entry_count:
        raise conflict("entryCount", "There are new entries in this year")
    if data.result_account_id is None:
        if any(row.result != 0 for row in closing.currencies):
            raise invalid("resultAccountId", "Choose the equity account for the result")
    else:
        account = await db.get(LedgerAccount, data.result_account_id)
        if account is None or (account.institution_id, account.kind, account.active) != (
            year.institution_id,
            "equity",
            True,
        ):
            raise invalid("resultAccountId", "Choose an active equity account")
    wanted = {row.currency: carried(row, data.result_account_id) for row in closing.currencies}
    existing: dict[str, Balances] = {}
    for entry in await db.scalars(select(JournalEntry).where(JournalEntry.opening_year_id == following.id)):
        existing[entry.currency] = {line["accountId"]: line["debit"] - line["credit"] for line in entry.lines}
    for currency, balances in existing.items():
        if balances != wanted.get(currency, {}):
            raise conflict("currencies", "The opening balances of the next year differ from this closing")
    if any(len(balances) > 500 for balances in wanted.values()):
        raise conflict("currencies", "Too many accounts have a balance")
    year.status, year.closed_at, year.updated_at = "closed", now, max(now, year.updated_at)
    await db.flush()
    for currency, balances in wanted.items():
        if balances and currency not in existing:
            lines: list[dict[str, object]] = [
                {"accountId": account, "debit": max(balance, 0), "credit": max(-balance, 0)}
                for account, balance in balances.items()
            ]
            await add_opening(auth, following, currency, lines)
    await audit(auth, "m19.financialYear.closed", "financialYear", year.id, ["status", "resultAccountId"])
    return (await shown(auth, [year]))[0]
