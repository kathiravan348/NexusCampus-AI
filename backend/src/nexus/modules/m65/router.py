"""M65 scoped reads."""

from typing import Annotated
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import Select, func, or_, select

from nexus.core.ordering import next_first
from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m01.models import Institution
from nexus.modules.m47.service import forbidden, not_found, read_page
from nexus.modules.m52.service import active_filter, own_learners
from nexus.modules.m53.service import filter_value
from nexus.modules.m54.service import mapped_page
from nexus.modules.m60.service import invalid_query
from nexus.modules.m64.router import day_filter
from nexus.modules.m65 import service
from nexus.modules.m65.models import (
    FitnessRecord,
    MatchContribution,
    SportFixture,
    SportTeam,
    SportTeamCoach,
    TrainingAttendance,
    TrainingSession,
)
from nexus.modules.m65.schemas import (
    FitnessRecordOut,
    MatchContributionOut,
    SportFixtureOut,
    SportTeamOut,
    TrainingAttendanceOut,
    TrainingSessionOut,
)

router = APIRouter(prefix="/api/v1", tags=["m65"])
Read = Annotated[Authorized, Depends(require(service.READ, "M65"), scope="function")]
Fitness = Annotated[Authorized, Depends(require(service.FITNESS, "M65"), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]
TeamId = Annotated[str | None, Query(alias="teamId")]
From = Annotated[str | None, Query(alias="from")]
To = Annotated[str | None, Query(alias="to")]


async def timed[Row: (SportFixture, TrainingSession)](
    auth: Authorized, model: type[Row], team_id: str | None, from_date: str | None, to_date: str | None
) -> Select[Row]:
    team_id = filter_value(team_id, "teamId")
    start, end = day_filter(from_date, "from"), day_filter(to_date, "to")
    stmt = select(model).order_by(*next_first(model.starts_at), model.id)
    if team_id is not None:
        stmt = stmt.where(model.team_id == team_id)
    if start is not None or end is not None:
        zone = await auth.ctx.db.scalar(select(Institution.time_zone).order_by(Institution.id).limit(1))
        if zone is None:
            raise forbidden()
        day = func.date(func.timezone(str(ZoneInfo(zone)), model.starts_at))
        if start is not None:
            stmt = stmt.where(day >= start)
        if end is not None:
            stmt = stmt.where(day <= end)
    return stmt


@router.get("/sport-teams")
async def teams(auth: Read, page: Paging, active: str | None = None) -> Page[SportTeamOut]:
    enabled = active_filter(active)
    stmt = select(SportTeam).order_by(SportTeam.name, SportTeam.id)
    if not auth.grants.has(service.MANAGE):
        stmt = stmt.where(SportTeam.active.is_(True))
    if enabled is not None:
        stmt = stmt.where(SportTeam.active == enabled)
    return await mapped_page(auth, stmt, page, service.team_out)


@router.get("/sport-fixtures")
async def fixtures(
    auth: Read,
    page: Paging,
    team_id: TeamId = None,
    status: str | None = None,
    from_date: From = None,
    to_date: To = None,
) -> Page[SportFixtureOut]:
    status = filter_value(status, "status", ("scheduled", "played", "cancelled", "postponed"))
    stmt = await timed(auth, SportFixture, team_id, from_date, to_date)
    if status is not None:
        stmt = stmt.where(SportFixture.status == status)
    return await read_page(auth, stmt, SportFixtureOut, page)


@router.get("/match-contributions")
async def contributions(
    auth: Read, page: Paging, fixture_id: Annotated[str | None, Query(alias="fixtureId")] = None
) -> Page[MatchContributionOut]:
    fixture_id = filter_value(fixture_id, "fixtureId")
    stmt = select(MatchContribution).order_by(MatchContribution.id)
    if fixture_id is not None:
        stmt = stmt.where(MatchContribution.fixture_id == fixture_id)
    if not auth.grants.has(service.MANAGE):
        stmt = stmt.where(
            or_(
                MatchContribution.fixture_id.in_(
                    select(SportFixture.id).where(SportFixture.team_id.in_(await service.coached(auth)))
                ),
                MatchContribution.learner_id.in_(own_learners(auth)),
            )
        )
    return await read_page(auth, stmt, MatchContributionOut, page)


@router.get("/training-sessions")
async def sessions(
    auth: Read, page: Paging, team_id: TeamId = None, from_date: From = None, to_date: To = None
) -> Page[TrainingSessionOut]:
    stmt = (await timed(auth, TrainingSession, team_id, from_date, to_date)).where(
        TrainingSession.team_id.in_(await service.session_teams(auth))
    )
    return await read_page(auth, stmt, TrainingSessionOut, page)


@router.get("/training-attendance")
async def attendance(
    auth: Read, page: Paging, session_id: Annotated[str | None, Query(alias="sessionId")] = None
) -> Page[TrainingAttendanceOut]:
    session_id = filter_value(session_id, "sessionId")
    if session_id is None:
        raise invalid_query("sessionId", "Invalid filter value")
    session = await auth.ctx.db.scalar(
        select(TrainingSession).where(
            TrainingSession.id == session_id, TrainingSession.team_id.in_(await service.session_teams(auth))
        )
    )
    if session is None:
        raise not_found()
    stmt = (
        select(TrainingAttendance)
        .where(TrainingAttendance.session_id == session_id)
        .order_by(TrainingAttendance.at, TrainingAttendance.id)
    )
    if (
        not auth.grants.has(service.MANAGE)
        and await auth.ctx.db.scalar((await service.coached(auth)).where(SportTeamCoach.team_id == session.team_id))
        is None
    ):
        stmt = stmt.where(TrainingAttendance.learner_id.in_(own_learners(auth)))
    return await read_page(auth, stmt, TrainingAttendanceOut, page)


@router.get("/fitness-records")
async def fitness(
    auth: Fitness, page: Paging, request: Request, learner_id: Annotated[str | None, Query(alias="learnerId")] = None
) -> Page[FitnessRecordOut]:
    learner_id = filter_value(learner_id, "learnerId")
    stmt = select(FitnessRecord).order_by(FitnessRecord.tested_on.desc(), FitnessRecord.id)
    if learner_id is not None:
        stmt = stmt.where(FitnessRecord.learner_id == learner_id)

    async def mapper(auth: Authorized, row: FitnessRecord) -> FitnessRecordOut:
        return await service.reveal(row, request.app.state.field_cipher)

    return await mapped_page(auth, stmt, page, mapper)
