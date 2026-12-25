"""The M19 journal entry of a refunded gift: posted once, by someone who may write in the books (D281)."""

from datetime import UTC, datetime
from zoneinfo import ZoneInfo

from sqlalchemy import select

from nexus.core.ids import new_id
from nexus.modules.m01.models import Institution
from nexus.modules.m19.models import JournalEntry, LedgerAccount
from nexus.modules.m19.years import may_book
from nexus.modules.m47.service import conflict, forbidden
from nexus.modules.m56.writes import Writer
from nexus.modules.m60.writes import invalid_field
from nexus.modules.m70.models import Donation
from nexus.modules.m70.schemas import DonationOut, RefundEntryIn

RIGHT = "m19.accounts.manage"
BOOKED_TO = ("income", "equity", "liability")


def may_post(writer: Writer) -> None:
    """A right to manage gifts is not a right to write in the ledger. M19 itself is core: always on."""
    if not writer.auth.grants.has(RIGHT):
        raise forbidden()


async def _account(writer: Writer, account_id: str, kinds: tuple[str, ...], field: str) -> LedgerAccount:
    account = await writer.auth.ctx.db.scalar(
        select(LedgerAccount).where(
            LedgerAccount.id == account_id, LedgerAccount.active.is_(True), LedgerAccount.kind.in_(kinds)
        )
    )
    if account is None:
        raise invalid_field(field)
    return account


async def post_refund(writer: Writer, row: Donation, body: RefundEntryIn) -> DonationOut:
    if row.refunded_at is None or row.refund_entry_id is not None:
        raise conflict()
    db = writer.auth.ctx.db
    booked = await _account(writer, body.income_account_id, BOOKED_TO, "incomeAccountId")
    paid = await _account(writer, body.paid_from_account_id, ("asset",), "paidFromAccountId")
    if paid.institution_id != booked.institution_id:
        raise invalid_field("paidFromAccountId")
    institution = (await db.scalars(select(Institution).where(Institution.id == booked.institution_id))).one()
    zone = ZoneInfo(institution.time_zone)
    posted_on = row.refunded_at.astimezone(zone).date()
    if not await may_book(db, institution.id, posted_on):
        # The books of that day are closed (NEX-808): the refund belongs to the year that is open now.
        posted_on = datetime.now(UTC).astimezone(zone).date()
        if not await may_book(db, institution.id, posted_on):
            raise conflict()
    entry = JournalEntry(
        id=new_id("je").replace("_", "-", 1),
        tenant_id=row.tenant_id,
        institution_id=institution.id,
        posted_on=posted_on,
        reference=f"REFUND-{row.receipt_number or row.id}"[:60],
        currency=row.currency,
        lines=[
            {"accountId": booked.id, "debit": row.amount, "credit": 0},
            {"accountId": paid.id, "debit": 0, "credit": row.amount},
        ],
        source="manual",
    )
    db.add(entry)
    await writer.audit("journalEntry", entry.id, "institutionId", "postedOn", "reference", "currency", "lines")
    row.refund_entry_id = entry.id
    await writer.audit("donation", row.id, "refundEntryId")
    return DonationOut.model_validate(row, from_attributes=True)
