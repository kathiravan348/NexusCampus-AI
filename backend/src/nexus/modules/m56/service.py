"""M56 holder scope and computed balances."""

from sqlalchemy import Select, and_, or_, select

from nexus.core.permissions import Authorized
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m13.models import Learner
from nexus.modules.m14.models import GuardianRelationship
from nexus.modules.m47.service import not_found
from nexus.modules.m56.models import CampusCard, Wallet, WalletEntry
from nexus.modules.m56.schemas import WalletOut
from nexus.modules.m60.service import JS_WHITESPACE, invalid_query

READ = "m56.wallet.read"
MANAGE = "m56.wallet.manage"
TOPUP = "m56.wallet.topup"
LIMIT = "m56.limit.set"


def visible[Row: (CampusCard, Wallet)](auth: Authorized, model: type[Row]) -> Select[Row]:
    stmt = select(model).where(model.tenant_id == auth.ctx.tenant.tenant_id)
    if auth.grants.has(MANAGE):
        return stmt
    person = auth.ctx.person_id
    linked = select(GuardianRelationship.learner_person_id).where(GuardianRelationship.guardian_person_id == person)
    people = select(Learner.person_id).where(or_(Learner.person_id == person, Learner.person_id.in_(linked)))
    profiles = (
        select(RoleProfile.id)
        .where(
            RoleProfile.kind == model.holder_kind,
            or_(
                and_(RoleProfile.kind == "learner", RoleProfile.person_id.in_(people)),
                and_(RoleProfile.kind == "staff", RoleProfile.person_id == person),
            ),
        )
        .correlate(model)
    )
    return stmt.where(model.holder_ref_id.in_(profiles))


async def held[Row: (CampusCard, Wallet)](
    auth: Authorized, model: type[Row], row_id: str, *, lock: bool = False
) -> Row:
    if "\x00" in row_id:
        raise not_found()
    stmt = visible(auth, model).where(model.id == row_id)
    if lock:
        stmt = stmt.with_for_update()
    row = await auth.ctx.db.scalar(stmt)
    if row is None:
        raise not_found()
    return row


async def balance(auth: Authorized, wallet: Wallet) -> int:
    return (
        await auth.ctx.db.scalar(
            select(WalletEntry.balance_after)
            .where(WalletEntry.wallet_id == wallet.id)
            .order_by(WalletEntry.seq.desc())
            .limit(1)
        )
        or 0
    )


async def wallet_out(auth: Authorized, wallet: Wallet) -> WalletOut:
    values = {name: getattr(wallet, name) for name in WalletOut.model_fields if name != "balance"}
    return WalletOut.model_validate({**values, "balance": await balance(auth, wallet)})


def filter_value(value: str | None, key: str, allowed: tuple[str, ...] | None = None) -> str | None:
    if value is None:
        return None
    value = value.strip(JS_WHITESPACE)
    if (
        (allowed is not None and value not in allowed)
        or not value
        or len(value.encode("utf-16-le")) > 256
        or "\x00" in value
    ):
        raise invalid_query(key, "Invalid filter value")
    return value
