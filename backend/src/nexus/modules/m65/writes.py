"""M65 team, squad and fixture writes."""

from datetime import UTC, datetime
from uuid import uuid4

from pydantic.alias_generators import to_camel
from sqlalchemy import delete, select

from nexus.core.permissions import Authorized
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m13.models import Learner
from nexus.modules.m47.service import conflict, not_found
from nexus.modules.m56.writes import Writer
from nexus.modules.m60.service import tenant_today
from nexus.modules.m60.writes import invalid_field
from nexus.modules.m64.models import CampusEvent, House
from nexus.modules.m65 import service
from nexus.modules.m65.models import (
    MatchContribution,
    SportFixture,
    SportTeam,
    SportTeamCoach,
    SportTeamSquad,
    TrainingSession,
)
from nexus.modules.m65.schemas import (
    ContributionIn,
    FixtureIn,
    FixturePatch,
    MatchContributionOut,
    ResultIn,
    SportFixtureOut,
    SportTeamOut,
    SquadIn,
    TeamIn,
    TeamPatch,
)


async def own_row[Row: (SportTeam, SportFixture, TrainingSession, RoleProfile, Learner, House, CampusEvent)](
    auth: Authorized, model: type[Row], row_id: str, *, lock: bool = False
) -> Row:
    if "\x00" in row_id:
        raise not_found()
    stmt = select(model).where(model.id == row_id, model.tenant_id == auth.ctx.tenant.tenant_id)
    if lock:
        stmt = stmt.with_for_update().execution_options(populate_existing=True)
    row = await auth.ctx.db.scalar(stmt)
    if row is None:
        raise not_found()
    return row


async def team(writer: Writer, body: TeamIn | TeamPatch, row: SportTeam | None = None) -> SportTeamOut:
    auth = writer.auth
    coaches = body.coach_staff_profile_ids
    if coaches is not None:
        today = await tenant_today(auth)
        for coach in coaches:
            profile = await own_row(auth, RoleProfile, coach)
            if profile.kind != "staff":
                raise not_found()
            if (
                profile.status != "active"
                or profile.effective_from > today
                or (profile.effective_to is not None and profile.effective_to < today)
            ):
                raise conflict()
    data = body.model_dump(exclude_unset=True, exclude={"coach_staff_profile_ids"})
    created = row is None
    if row is None:
        row = SportTeam(id=f"sport-team-{uuid4()}", tenant_id=auth.ctx.tenant.tenant_id, **data)
        auth.ctx.db.add(row)
        await auth.ctx.db.flush()
    else:
        for name, value in data.items():
            setattr(row, name, value)
    if coaches is not None:
        await auth.ctx.db.execute(delete(SportTeamCoach).where(SportTeamCoach.team_id == row.id))
        auth.ctx.db.add_all(
            [
                SportTeamCoach(team_id=row.id, tenant_id=row.tenant_id, position=i, staff_profile_id=coach)
                for i, coach in enumerate(coaches)
            ]
        )
    fields = SportTeamOut.model_fields if created else body.model_fields_set
    await writer.audit("sportTeam", row.id, *(to_camel(name) for name in fields))
    return await service.team_out(auth, row)


async def squad(writer: Writer, row: SportTeam, body: SquadIn) -> SportTeamOut:
    auth = writer.auth
    for member in body.squad:
        await own_row(auth, Learner, member.learner_id)
    await auth.ctx.db.execute(delete(SportTeamSquad).where(SportTeamSquad.team_id == row.id))
    auth.ctx.db.add_all(
        [
            SportTeamSquad(
                tenant_id=row.tenant_id,
                team_id=row.id,
                position=i,
                learner_id=member.learner_id,
                squad_position=member.position,
                captain=member.captain,
            )
            for i, member in enumerate(body.squad)
        ]
    )
    await writer.audit("sportTeam", row.id, "squad")
    return await service.team_out(auth, row)


async def fixture(writer: Writer, body: FixtureIn) -> SportFixtureOut:
    auth = writer.auth
    team = await own_row(auth, SportTeam, body.team_id, lock=True)
    if body.house_id is not None:
        await own_row(auth, House, body.house_id)
    if body.event_id is not None:
        await own_row(auth, CampusEvent, body.event_id)
    if not team.active:
        raise conflict()
    now = datetime.now(UTC)
    row = SportFixture(
        id=f"sport-fixture-{uuid4()}",
        tenant_id=team.tenant_id,
        status="scheduled",
        our_score=None,
        their_score=None,
        outcome=None,
        created_at=now,
        updated_at=now,
        **body.model_dump(),
    )
    auth.ctx.db.add(row)
    await writer.audit("sportFixture", row.id, *(to_camel(name) for name in SportFixtureOut.model_fields))
    return SportFixtureOut.model_validate(row, from_attributes=True)


async def update_fixture(writer: Writer, row: SportFixture, body: FixturePatch | ResultIn) -> SportFixtureOut:
    data = body.model_dump(exclude_unset=True)
    if isinstance(body, ResultIn):
        if row.status != "scheduled":
            raise conflict()
        data.update(
            status="played",
            outcome="win"
            if body.our_score > body.their_score
            else "loss"
            if body.our_score < body.their_score
            else "draw",
        )
    elif row.status not in ("scheduled", "postponed"):
        raise conflict()
    for name, value in data.items():
        setattr(row, name, value)
    row.updated_at = datetime.now(UTC)
    if row.updated_at < row.created_at:
        raise invalid_field("updatedAt")
    await writer.audit("sportFixture", row.id, *(to_camel(name) for name in data), "updatedAt")
    return SportFixtureOut.model_validate(row, from_attributes=True)


async def in_squad(auth: Authorized, team_id: str, learner_id: str) -> bool:
    return (
        await auth.ctx.db.scalar(
            select(SportTeamSquad.learner_id).where(
                SportTeamSquad.team_id == team_id, SportTeamSquad.learner_id == learner_id
            )
        )
        is not None
    )


async def contribution(writer: Writer, fixture: SportFixture, body: ContributionIn) -> MatchContributionOut:
    auth = writer.auth
    await own_row(auth, SportTeam, fixture.team_id, lock=True)
    await own_row(auth, Learner, body.learner_id)
    if fixture.status != "played" or not await in_squad(auth, fixture.team_id, body.learner_id):
        raise conflict()
    row = MatchContribution(
        id=f"match-contribution-{uuid4()}", tenant_id=fixture.tenant_id, fixture_id=fixture.id, **body.model_dump()
    )
    auth.ctx.db.add(row)
    await writer.audit("matchContribution", row.id, *(to_camel(name) for name in MatchContributionOut.model_fields))
    return MatchContributionOut.model_validate(row, from_attributes=True)
