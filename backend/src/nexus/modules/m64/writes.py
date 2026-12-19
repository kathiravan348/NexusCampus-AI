"""M64 catalogue writes."""

from datetime import UTC, datetime
from uuid import uuid4

from pydantic.alias_generators import to_camel
from sqlalchemy import delete, select

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.permissions import Authorized
from nexus.core.vault import KeyDestroyed, key_name
from nexus.modules.m01.models import Campus
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m13.models import Learner
from nexus.modules.m47.service import conflict, not_found
from nexus.modules.m56.models import Wallet, WalletEntry
from nexus.modules.m56.writes import Writer
from nexus.modules.m60.service import tenant_today
from nexus.modules.m60.writes import invalid_field
from nexus.modules.m64 import service
from nexus.modules.m64.models import (
    CampusEvent,
    Club,
    ClubLeader,
    ClubMembership,
    EventPlanDraft,
    EventRegistration,
    House,
    HousePoint,
)
from nexus.modules.m64.schemas import (
    CampusEventOut,
    ClubIn,
    ClubOut,
    ClubPatch,
    DecisionIn,
    EventIn,
    EventPatch,
    EventPlanDraftOut,
    HousePointOut,
    MembershipIn,
    PointIn,
)


async def own_row[
    Row: (
        Campus,
        RoleProfile,
        Learner,
        Wallet,
        WalletEntry,
        CampusEvent,
        Club,
        ClubMembership,
        EventPlanDraft,
        EventRegistration,
        House,
        HousePoint,
    )
](auth: Authorized, model: type[Row], row_id: str, *, lock: bool = False) -> Row:
    if "\x00" in row_id:
        raise not_found()
    stmt = select(model).where(model.id == row_id, model.tenant_id == auth.ctx.tenant.tenant_id)
    if lock:
        stmt = stmt.with_for_update().execution_options(populate_existing=True)
    row = await auth.ctx.db.scalar(stmt)
    if row is None:
        raise not_found()
    return row


async def event(writer: Writer, body: EventIn | EventPatch, row: CampusEvent | None = None) -> CampusEventOut:
    auth = writer.auth
    data = body.model_dump(exclude_unset=True)
    now = datetime.now(UTC)
    if row is None:
        if body.campus_id is not None:
            await own_row(auth, Campus, body.campus_id)
        row = CampusEvent(
            id=f"campus-event-{uuid4()}",
            tenant_id=auth.ctx.tenant.tenant_id,
            status="draft",
            created_by_staff_profile_id=writer.staff_id,
            created_at=now,
            updated_at=now,
            **data,
        )
        auth.ctx.db.add(row)
    else:
        previous_status, previous_price, previous_currency = row.status, row.ticket_price, row.currency
        for name, value in data.items():
            setattr(row, name, value)
        row.updated_at = now
        if row.ends_at <= row.starts_at:
            raise invalid_field("endsAt")
        if (row.ticket_price is None) != (row.currency is None):
            raise invalid_field("currency")
        if row.updated_at < row.created_at:
            raise invalid_field("updatedAt")
        if row.campus_id is not None:
            await own_row(auth, Campus, row.campus_id)
        if row.status != previous_status and row.status not in {
            "draft": ("published", "cancelled"),
            "published": ("completed", "cancelled"),
        }.get(previous_status, ()):
            raise conflict()
        if row.capacity is not None and row.capacity < await service.reserved(auth, row.id):
            raise conflict()
        if (row.ticket_price, row.currency) != (previous_price, previous_currency) and await auth.ctx.db.scalar(
            select(EventRegistration.id)
            .where(EventRegistration.event_id == row.id, EventRegistration.payment != "free")
            .limit(1)
        ) is not None:
            raise conflict()
    await writer.audit("campusEvent", row.id, *(to_camel(name) for name in data))
    return CampusEventOut.model_validate(row, from_attributes=True)


async def club(writer: Writer, body: ClubIn | ClubPatch, row: Club | None = None) -> ClubOut:
    auth = writer.auth
    data = body.model_dump(exclude_unset=True, exclude={"leader_staff_profile_ids"})
    leaders = body.leader_staff_profile_ids
    if leaders is None and row is not None:
        leaders = (await service.club_out(auth, row)).leader_staff_profile_ids
    assert leaders is not None
    today = await tenant_today(auth)
    for leader in leaders:
        profile = await own_row(auth, RoleProfile, leader)
        if (
            profile.kind != "staff"
            or profile.status != "active"
            or profile.effective_from > today
            or (profile.effective_to is not None and profile.effective_to < today)
        ):
            raise conflict()
    if row is None:
        row = Club(id=f"club-{uuid4()}", tenant_id=auth.ctx.tenant.tenant_id, **data)
        auth.ctx.db.add(row)
        await auth.ctx.db.flush()
    else:
        for name, value in data.items():
            setattr(row, name, value)
    if body.leader_staff_profile_ids is not None:
        await auth.ctx.db.execute(delete(ClubLeader).where(ClubLeader.club_id == row.id))
        auth.ctx.db.add_all(
            [
                ClubLeader(tenant_id=row.tenant_id, club_id=row.id, position=i, staff_profile_id=leader)
                for i, leader in enumerate(leaders)
            ]
        )
    await writer.audit("club", row.id, *(to_camel(name) for name in body.model_fields_set))
    return await service.club_out(auth, row)


async def member(writer: Writer, body: MembershipIn) -> ClubMembership:
    auth = writer.auth
    club = await own_row(auth, Club, body.club_id, lock=True)
    await service.scope_club(auth, club.id)
    await own_row(auth, Learner, body.learner_id)
    open_rows = list(
        await auth.ctx.db.scalars(
            select(ClubMembership).where(ClubMembership.club_id == club.id, ClubMembership.left_on.is_(None))
        )
    )
    if (
        not club.active
        or any(r.learner_id == body.learner_id for r in open_rows)
        or (club.max_members is not None and len(open_rows) >= club.max_members)
    ):
        raise conflict()
    row = ClubMembership(
        id=f"club-member-{uuid4()}",
        tenant_id=auth.ctx.tenant.tenant_id,
        joined_on=await tenant_today(auth),
        left_on=None,
        **body.model_dump(),
    )
    auth.ctx.db.add(row)
    await writer.audit("clubMembership", row.id, "id", "tenantId", "clubId", "learnerId", "role", "joinedOn", "leftOn")
    return row


async def leave(writer: Writer, row_id: str) -> ClubMembership:
    auth = writer.auth
    row = await own_row(auth, ClubMembership, row_id)
    await own_row(auth, Club, row.club_id, lock=True)
    await service.scope_club(auth, row.club_id)
    row = await own_row(auth, ClubMembership, row_id, lock=True)
    if row.left_on is not None:
        raise conflict()
    today = await tenant_today(auth)
    if today < row.joined_on:
        raise invalid_field("leftOn")
    row.left_on = today
    await writer.audit("clubMembership", row.id, "leftOn")
    return row


async def award(writer: Writer, body: PointIn, cipher: FieldCipher, row_id: str) -> HousePoint:
    auth = writer.auth
    if not (await own_row(auth, House, body.house_id)).active:
        raise conflict()
    if body.learner_id is not None:
        await own_row(auth, Learner, body.learner_id)
    if body.event_id is not None:
        await own_row(auth, CampusEvent, body.event_id)
    try:
        sealed = await cipher.encrypt(
            key_name(auth.ctx.tenant.tenant_id, "field_health"), "house_points.reason", body.reason
        )
    except KeyDestroyed:
        raise conflict() from None
    row = HousePoint(
        id=row_id,
        tenant_id=auth.ctx.tenant.tenant_id,
        reason=sealed,
        awarded_by_staff_profile_id=writer.staff_id,
        at=datetime.now(UTC),
        **body.model_dump(exclude={"reason"}),
    )
    auth.ctx.db.add(row)
    await writer.audit("housePoint", row.id, *(to_camel(name) for name in HousePointOut.model_fields))
    return row


async def decide(writer: Writer, row: EventPlanDraft, body: DecisionIn) -> EventPlanDraftOut:
    now = datetime.now(UTC)
    if now < row.created_at:
        raise invalid_field("decidedAt")
    if body.sections is not None:
        row.sections = [section.model_dump(by_alias=True) for section in body.sections]
    row.decision = body.decision
    row.decided_by_staff_profile_id = writer.staff_id
    row.decided_at = now
    await writer.audit(
        "eventPlanDraft",
        row.id,
        *(to_camel(name) for name in body.model_fields_set),
        "decidedByStaffProfileId",
        "decidedAt",
    )
    return EventPlanDraftOut.model_validate(row, from_attributes=True)
