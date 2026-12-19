"""M65 response scope and fitness decryption."""

import json
import math

from sqlalchemy import Select, or_, select

from nexus.core.errors import ApiError
from nexus.core.fieldcrypto import FieldCipher, FieldUnreadable
from nexus.core.permissions import Authorized
from nexus.core.vault import KeyDestroyed, key_name
from nexus.modules.m47.service import not_found
from nexus.modules.m52.service import own_learners
from nexus.modules.m60.service import JS_WHITESPACE
from nexus.modules.m64.service import staff_id as staff_id
from nexus.modules.m65.models import FitnessRecord, SportTeam, SportTeamCoach, SportTeamSquad
from nexus.modules.m65.schemas import FitnessRecordOut, SportTeamOut, SquadMember

READ = "m65.sports.read"
MANAGE = "m65.sports.manage"
FITNESS = "m65.fitness.record"


async def coached(auth: Authorized) -> Select[str]:
    return select(SportTeamCoach.team_id).where(SportTeamCoach.staff_profile_id == await staff_id(auth))


async def session_teams(auth: Authorized) -> Select[str]:
    stmt = select(SportTeam.id)
    if not auth.grants.has(MANAGE):
        stmt = stmt.where(
            or_(
                SportTeam.id.in_(await coached(auth)),
                SportTeam.id.in_(
                    select(SportTeamSquad.team_id).where(SportTeamSquad.learner_id.in_(own_learners(auth)))
                ),
            )
        )
    return stmt


async def scope_team(auth: Authorized, team_id: str) -> None:
    if (
        not auth.grants.has(MANAGE)
        and await auth.ctx.db.scalar((await coached(auth)).where(SportTeamCoach.team_id == team_id)) is None
    ):
        raise not_found()


async def team_out(auth: Authorized, row: SportTeam) -> SportTeamOut:
    coaches = list(
        await auth.ctx.db.scalars(
            select(SportTeamCoach.staff_profile_id)
            .where(SportTeamCoach.team_id == row.id)
            .order_by(SportTeamCoach.position)
        )
    )
    stmt = select(SportTeamSquad).where(SportTeamSquad.team_id == row.id).order_by(SportTeamSquad.position)
    if not auth.grants.has(MANAGE) and await staff_id(auth) not in coaches:
        stmt = stmt.where(SportTeamSquad.learner_id.in_(own_learners(auth)))
    squad = [
        SquadMember.model_validate(
            {"learnerId": member.learner_id, "position": member.squad_position, "captain": member.captain}
        )
        for member in await auth.ctx.db.scalars(stmt)
    ]
    return SportTeamOut(
        id=row.id,
        tenant_id=row.tenant_id,
        sport=row.sport,
        name=row.name,
        age_group=row.age_group,
        gender=row.gender,
        active=row.active,
        coach_staff_profile_ids=coaches,
        squad=squad,
    )


async def reveal(row: FitnessRecord, cipher: FieldCipher) -> FitnessRecordOut:
    key = key_name(row.tenant_id, "field_health")
    try:
        name = await cipher.decrypt(key, "fitness_records.test_name", row.test_name)
        value = json.loads(await cipher.decrypt(key, "fitness_records.value", row.value))
        notes = await cipher.decrypt(key, "fitness_records.notes", row.notes) if row.notes is not None else None
        for label, limit in ((name, 60), (notes, 500)):
            if label is not None and (
                not label or label.strip(JS_WHITESPACE) != label or len(label.encode("utf-16-le")) > limit * 2
            ):
                raise ValueError
        if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or value < 0:
            raise ValueError
        return FitnessRecordOut(
            id=row.id,
            tenant_id=row.tenant_id,
            learner_id=row.learner_id,
            test_name=name,
            value=value,
            unit=row.unit,
            tested_on=row.tested_on,
            notes=notes,
            recorded_by_staff_profile_id=row.recorded_by_staff_profile_id,
            created_at=row.created_at,
        )
    except (FieldUnreadable, KeyDestroyed, ValueError, OverflowError):
        raise ApiError(500, "internal", "Could not read the fitness record.") from None
