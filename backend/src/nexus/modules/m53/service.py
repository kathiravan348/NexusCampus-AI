"""M53 scope and response assembly."""

from sqlalchemy import Select, or_, select

from nexus.core.errors import ApiError
from nexus.core.fieldcrypto import FieldCipher, FieldUnreadable
from nexus.core.permissions import Authorized
from nexus.core.vault import KeyDestroyed, key_name
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m47.service import not_found
from nexus.modules.m52.service import own_learners as own_learners
from nexus.modules.m53.models import BedAllocation, HostelBlock, HostelBlockWarden, HostelRoom, OutPass, RollCall
from nexus.modules.m53.schemas import BedAllocationOut, HostelBlockOut, OutPassOut
from nexus.modules.m54.service import values
from nexus.modules.m56.service import filter_value as base_filter
from nexus.modules.m60.service import JS_WHITESPACE, invalid_query, tenant_today

READ = "m53.hostel.read"
MANAGE = "m53.hostel.manage"
RECORD = "m53.rollcall.record"
REQUEST = "m53.outpass.request"
APPROVE = "m53.outpass.approve"


def filter_value(value: str | None, key: str, allowed: tuple[str, ...] | None = None) -> str | None:
    result = base_filter(value, key, allowed)
    if result is not None and len(result.encode("utf-16-le")) > 256:
        raise invalid_query(key, "Invalid filter value")
    return result


async def active_profiles(auth: Authorized) -> Select[RoleProfile]:
    today = await tenant_today(auth)
    return select(RoleProfile).where(
        RoleProfile.status == "active",
        RoleProfile.effective_from <= today,
        or_(RoleProfile.effective_to.is_(None), RoleProfile.effective_to >= today),
    )


async def profiles(auth: Authorized) -> list[RoleProfile]:
    return list(
        await auth.ctx.db.scalars(
            (await active_profiles(auth)).where(RoleProfile.person_id == auth.ctx.person_id).order_by(RoleProfile.id)
        )
    )


async def warden_blocks(auth: Authorized) -> list[str]:
    if not auth.grants.has(RECORD):
        return []
    staff = next((p.id for p in await profiles(auth) if p.kind == "staff"), None)
    if staff is None:
        return []
    return list(
        await auth.ctx.db.scalars(select(HostelBlockWarden.block_id).where(HostelBlockWarden.staff_profile_id == staff))
    )


def rooms(blocks: list[str]) -> Select[str]:
    return select(HostelRoom.id).where(HostelRoom.block_id.in_(blocks))


def boarders(blocks: list[str]) -> Select[str]:
    return select(BedAllocation.learner_id).where(
        BedAllocation.status == "active", BedAllocation.room_id.in_(rooms(blocks))
    )


async def scope_block(auth: Authorized, block_id: str) -> None:
    if "\x00" in block_id or await auth.ctx.db.scalar(select(HostelBlock.id).where(HostelBlock.id == block_id)) is None:
        raise not_found()
    if not auth.grants.has(MANAGE) and block_id not in await warden_blocks(auth):
        raise not_found()


async def scoped_call(auth: Authorized, row_id: str) -> RollCall:
    if "\x00" in row_id:
        raise not_found()
    row = await auth.ctx.db.scalar(select(RollCall).where(RollCall.id == row_id))
    if row is None:
        raise not_found()
    await scope_block(auth, row.block_id)
    return row


async def block_out(auth: Authorized, row: HostelBlock) -> HostelBlockOut:
    ids = list(
        await auth.ctx.db.scalars(
            select(HostelBlockWarden.staff_profile_id)
            .where(HostelBlockWarden.block_id == row.id)
            .order_by(HostelBlockWarden.position)
        )
    )
    return HostelBlockOut.model_validate(
        {**values(row, HostelBlockOut, "warden_staff_profile_ids"), "warden_staff_profile_ids": ids}
    )


async def reveal(row: OutPass, cipher: FieldCipher) -> OutPassOut:
    try:
        plain = await cipher.decrypt(key_name(row.tenant_id, "field_health"), "out_passes.reason", row.reason)
        if not plain or plain.strip(JS_WHITESPACE) != plain or len(plain.encode("utf-16-le")) > 600:
            raise ValueError("Invalid sealed field")
        return OutPassOut.model_validate({**values(row, OutPassOut, "reason"), "reason": plain})
    except (FieldUnreadable, KeyDestroyed, ValueError):
        raise ApiError(500, "internal", "Could not read the out-pass.") from None


async def reveal_allocation(row: BedAllocation, cipher: FieldCipher) -> BedAllocationOut:
    reason = None
    if row.ended_reason is not None:
        try:
            plain = await cipher.decrypt(
                key_name(row.tenant_id, "tenant_data"), "bed_allocations.ended_reason", row.ended_reason
            )
            if plain and plain.strip(JS_WHITESPACE) == plain and len(plain.encode("utf-16-le")) <= 400:
                reason = plain
        except (FieldUnreadable, KeyDestroyed, ValueError):
            pass
    return BedAllocationOut.model_validate({**values(row, BedAllocationOut, "ended_reason"), "ended_reason": reason})
