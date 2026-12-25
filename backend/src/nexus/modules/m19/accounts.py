"""Ledger account setup (NEX-808), as `m19Years.ts`."""

from sqlalchemy import cast, select
from sqlalchemy.dialects.postgresql import JSONB

from nexus.core.ids import new_id
from nexus.core.permissions import Authorized
from nexus.modules.m02.service import audit
from nexus.modules.m15.service import invalid
from nexus.modules.m15.writes import conflict
from nexus.modules.m19.models import JournalEntry, LedgerAccount
from nexus.modules.m19.schemas import LedgerAccountIn, LedgerAccountOut
from nexus.modules.m19.years import enter, own


async def _check_parent(auth: Authorized, data: LedgerAccountIn, account_id: str | None) -> None:
    """The parent is of the same institution and kind, and the way up never comes back to this account."""
    seen, above = {account_id}, data.parent_id
    while above is not None:
        parent = await auth.ctx.db.get(LedgerAccount, above)
        if (
            parent is None
            or parent.id in seen
            or (parent.institution_id, parent.kind) != (data.institution_id, data.kind)
        ):
            raise invalid("parentId", "Choose another account of the same type")
        seen.add(parent.id)
        above = parent.parent_id


async def save_account(auth: Authorized, data: LedgerAccountIn, account_id: str | None = None) -> LedgerAccountOut:
    db = auth.ctx.db
    row = None if account_id is None else await own(auth, LedgerAccount, account_id)
    if row is None:
        await enter(auth, data.institution_id)
    elif row.institution_id != data.institution_id:
        raise invalid("institutionId", "It stays in its institution")
    if await db.scalar(
        select(LedgerAccount.id).where(
            LedgerAccount.institution_id == data.institution_id,
            LedgerAccount.id != (account_id or ""),
            LedgerAccount.code == data.code,
        )
    ):
        raise conflict("code", "This code already exists in the institution")
    await _check_parent(auth, data, account_id)
    if row is not None and row.kind != data.kind:
        used = select(JournalEntry.id).where(
            JournalEntry.institution_id == row.institution_id,
            JournalEntry.lines.op("@>")(cast([{"accountId": row.id}], JSONB)),
        )
        below = select(LedgerAccount.id).where(LedgerAccount.parent_id == row.id)
        if await db.scalar(used.limit(1)) or await db.scalar(below.limit(1)):
            raise conflict("kind", "The type stays once the account is used")
    fields = data.model_dump(exclude={"institution_id"})
    if row is None:
        row = LedgerAccount(
            id=new_id("acc"), tenant_id=auth.ctx.tenant.tenant_id, institution_id=data.institution_id, **fields
        )
        db.add(row)
    else:
        for name, value in fields.items():
            setattr(row, name, value)
    await db.flush()
    action = "m19.ledgerAccount.created" if account_id is None else "m19.ledgerAccount.updated"
    await audit(auth, action, "ledgerAccount", row.id, list(data.model_dump(by_alias=True)))
    return LedgerAccountOut.model_validate(row, from_attributes=True)
