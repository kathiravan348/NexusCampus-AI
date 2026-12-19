"""M64 tenant scope and response assembly."""

from sqlalchemy import Select, func, or_, select

from nexus.core.errors import ApiError
from nexus.core.fieldcrypto import FieldCipher, FieldUnreadable
from nexus.core.permissions import Authorized
from nexus.core.vault import KeyDestroyed, key_name
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m13.models import Learner
from nexus.modules.m47.service import not_found
from nexus.modules.m52.service import own_learners
from nexus.modules.m53.service import filter_value as filter_value
from nexus.modules.m53.service import profiles
from nexus.modules.m54.service import values
from nexus.modules.m60.service import JS_WHITESPACE
from nexus.modules.m64.models import Club, ClubLeader, EventRegistration, HousePoint
from nexus.modules.m64.schemas import ClubOut, EventRegistrationOut, HousePointOut

READ = "m64.events.read"
MANAGE = "m64.events.manage"
REGISTER = "m64.registration.create"
AWARD = "m64.housepoints.award"


async def staff_id(auth: Authorized) -> str | None:
    return next((p.id for p in await profiles(auth) if p.kind == "staff"), None)


async def led_clubs(auth: Authorized) -> Select[str]:
    return select(ClubLeader.club_id).where(ClubLeader.staff_profile_id == await staff_id(auth))


async def scope_club(auth: Authorized, club_id: str) -> None:
    if (
        not auth.grants.has(MANAGE)
        and await auth.ctx.db.scalar((await led_clubs(auth)).where(ClubLeader.club_id == club_id)) is None
    ):
        raise not_found()


def learner_profiles(auth: Authorized) -> Select[str]:
    persons = select(Learner.person_id).where(Learner.id.in_(own_learners(auth)))
    return select(RoleProfile.id).where(RoleProfile.kind == "learner", RoleProfile.person_id.in_(persons))


async def registration_scope(auth: Authorized) -> Select[EventRegistration]:
    stmt = select(EventRegistration)
    if not auth.grants.has(MANAGE):
        stmt = stmt.where(
            or_(
                (EventRegistration.attendee_kind == "learner")
                & EventRegistration.attendee_ref_id.in_(learner_profiles(auth)),
                (EventRegistration.attendee_kind == "guardian")
                & (EventRegistration.attendee_ref_id == auth.ctx.person_id),
                (EventRegistration.attendee_kind == "staff")
                & (EventRegistration.attendee_ref_id == await staff_id(auth)),
            ),
            EventRegistration.attendee_ref_id.is_not(None),
        )
    return stmt


async def scoped_registration(auth: Authorized, row_id: str) -> EventRegistration:
    if "\x00" in row_id:
        raise not_found()
    row = await auth.ctx.db.scalar((await registration_scope(auth)).where(EventRegistration.id == row_id))
    if row is None:
        raise not_found()
    return row


async def reserved(auth: Authorized, event_id: str) -> int:
    return int(
        await auth.ctx.db.scalar(
            select(func.coalesce(func.sum(EventRegistration.ticket_count), 0)).where(
                EventRegistration.event_id == event_id, EventRegistration.status.in_(("registered", "attended"))
            )
        )
        or 0
    )


async def club_out(auth: Authorized, row: Club) -> ClubOut:
    ids = list(
        await auth.ctx.db.scalars(
            select(ClubLeader.staff_profile_id).where(ClubLeader.club_id == row.id).order_by(ClubLeader.position)
        )
    )
    return ClubOut.model_validate({**values(row, ClubOut, "leader_staff_profile_ids"), "leader_staff_profile_ids": ids})


async def registration_out(auth: Authorized, row: EventRegistration) -> EventRegistrationOut:
    return EventRegistrationOut.model_validate(
        {
            **values(row, EventRegistrationOut, "provider_reference"),
            "provider_reference": row.provider_reference if auth.grants.has(MANAGE) else None,
        }
    )


async def reveal(auth: Authorized, row: HousePoint, cipher: FieldCipher) -> HousePointOut:
    try:
        plain = await cipher.decrypt(key_name(row.tenant_id, "field_health"), "house_points.reason", row.reason)
        if not plain or plain.strip(JS_WHITESPACE) != plain or len(plain.encode("utf-16-le")) > 400:
            raise ValueError("Invalid sealed field")
        learner = row.learner_id
        if (
            learner is not None
            and not (auth.grants.has(MANAGE) or auth.grants.has(AWARD))
            and await auth.ctx.db.scalar(own_learners(auth).where(Learner.id == learner)) is None
        ):
            learner = None
        return HousePointOut.model_validate(
            {
                **values(row, HousePointOut, "reason", "learner_id"),
                "reason": plain,
                "learner_id": learner,
            }
        )
    except (FieldUnreadable, KeyDestroyed, ValueError):
        raise ApiError(500, "internal", "Could not read the house point.") from None
