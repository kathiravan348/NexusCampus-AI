"""M65 guarded writes and replay."""

from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from hashlib import sha256
from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.exc import SQLAlchemyError
from starlette.types import Message

from nexus.core import idempotency
from nexus.core.errors import ApiError
from nexus.core.permissions import guard_of, require
from nexus.modules.m47.service import forbidden
from nexus.modules.m56.writes import Writer
from nexus.modules.m60.write_router import _parse
from nexus.modules.m60.writes import invalid_field
from nexus.modules.m65 import service, training, writes
from nexus.modules.m65.models import SportFixture, SportTeam, TrainingSession
from nexus.modules.m65.schemas import (
    AttendanceIn,
    ContributionIn,
    FitnessIn,
    FitnessRecordOut,
    FixtureIn,
    FixturePatch,
    MatchContributionOut,
    ResultIn,
    SessionIn,
    SportFixtureOut,
    SportTeamOut,
    SquadIn,
    TeamIn,
    TeamPatch,
    TrainingAttendanceOut,
    TrainingSessionOut,
)

router = APIRouter(prefix="/api/v1", tags=["m65"])
_HEADER = idempotency.HEADER.lower().encode()


def _guard(*permissions: str) -> Callable[..., AsyncIterator[Writer]]:
    guard = require(None, "M65")
    transaction = asynccontextmanager(guard)

    async def writer(request: Request) -> AsyncIterator[Writer]:
        headers = [(name, value) for name, value in request.scope["headers"] if name != _HEADER]
        try:
            async with transaction(Request({**request.scope, "headers": headers}, request.receive)) as auth:
                permission = next((p for p in permissions if auth.grants.has(p)), None)
                if permission is None:
                    raise forbidden()
                staff = await service.staff_id(auth)
                if staff is None:
                    raise forbidden()
                yield Writer(auth, permission, staff)
        except SQLAlchemyError:
            raise ApiError(500, "internal", "Could not save the sports record.") from None

    writer.__nexus_guard__ = guard_of(guard)  # type: ignore[attr-defined]
    return writer


Manager = Annotated[Writer, Depends(_guard(service.MANAGE), scope="function")]
Coach = Annotated[Writer, Depends(_guard(service.MANAGE, service.READ), scope="function")]
Fitness = Annotated[Writer, Depends(_guard(service.FITNESS), scope="function")]


async def claim(writer: Writer, request: Request) -> None:
    key = request.headers.get(idempotency.HEADER, "").strip()
    if not key:
        raise invalid_field("Idempotency-Key")
    idempotency.check_key(key)
    ctx = writer.auth.ctx
    scope = ("M65", ctx.tenant.tenant_id, ctx.user_id, request.method, request.url.path, key)
    key = sha256(repr(scope).encode()).hexdigest()
    headers = [(name, value) for name, value in request.scope["headers"] if name != _HEADER]
    headers.append((_HEADER, key.encode()))
    body = await request.body()

    async def receive() -> Message:
        return {"type": "http.request", "body": body}

    scoped = Request({**request.scope, "headers": headers}, receive)
    try:
        await idempotency.claim(ctx.db, scoped, ctx.tenant.tenant_id, ctx.user_id, module="M65")
    except idempotency.Replay as replay:
        if (
            request.url.path == "/api/v1/training-sessions"
            and not writer.auth.grants.has(service.MANAGE)
            and isinstance(replay.body, dict)
        ):
            row = await writes.own_row(writer.auth, TrainingSession, replay.body["id"])
            await service.scope_team(writer.auth, row.team_id)
        raise idempotency.Replay(200, replay.body) from None


@router.post("/sport-teams", status_code=201)
async def create_team(writer: Manager, request: Request) -> SportTeamOut:
    await claim(writer, request)
    body = _parse(TeamIn, await request.body())
    return await writes.team(writer, body)


@router.patch("/sport-teams/{row_id}")
async def patch_team(writer: Manager, request: Request, row_id: str) -> SportTeamOut:
    await claim(writer, request)
    row = await writes.own_row(writer.auth, SportTeam, row_id, lock=True)
    body = _parse(TeamPatch, await request.body())
    return await writes.team(writer, body, row)


@router.post("/sport-teams/{row_id}/squad")
async def squad(writer: Manager, request: Request, row_id: str) -> SportTeamOut:
    await claim(writer, request)
    row = await writes.own_row(writer.auth, SportTeam, row_id, lock=True)
    body = _parse(SquadIn, await request.body())
    return await writes.squad(writer, row, body)


@router.post("/sport-fixtures", status_code=201)
async def create_fixture(writer: Manager, request: Request) -> SportFixtureOut:
    await claim(writer, request)
    body = _parse(FixtureIn, await request.body())
    return await writes.fixture(writer, body)


@router.patch("/sport-fixtures/{row_id}")
async def patch_fixture(writer: Manager, request: Request, row_id: str) -> SportFixtureOut:
    await claim(writer, request)
    row = await writes.own_row(writer.auth, SportFixture, row_id, lock=True)
    body = _parse(FixturePatch, await request.body())
    return await writes.update_fixture(writer, row, body)


@router.post("/sport-fixtures/{row_id}/result")
async def result(writer: Manager, request: Request, row_id: str) -> SportFixtureOut:
    await claim(writer, request)
    row = await writes.own_row(writer.auth, SportFixture, row_id, lock=True)
    body = _parse(ResultIn, await request.body())
    return await writes.update_fixture(writer, row, body)


@router.post("/sport-fixtures/{row_id}/contributions", status_code=201)
async def contribution(writer: Manager, request: Request, row_id: str) -> MatchContributionOut:
    await claim(writer, request)
    row = await writes.own_row(writer.auth, SportFixture, row_id, lock=True)
    body = _parse(ContributionIn, await request.body())
    return await writes.contribution(writer, row, body)


@router.post("/training-sessions", status_code=201)
async def session(writer: Coach, request: Request) -> TrainingSessionOut:
    await claim(writer, request)
    body = _parse(SessionIn, await request.body())
    return await training.session(writer, body)


@router.post("/fitness-records", status_code=201)
async def fitness(writer: Fitness, request: Request) -> FitnessRecordOut:
    await claim(writer, request)
    body = _parse(FitnessIn, await request.body())
    return await training.fitness(writer, body, request.app.state.field_cipher)


@router.post("/training-attendance", status_code=201)
async def attendance(writer: Coach, request: Request, response: Response) -> TrainingAttendanceOut:
    row, response.status_code = await training.attendance(writer, _parse(AttendanceIn, await request.body()))
    return row
