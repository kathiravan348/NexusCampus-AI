"""M65 training marks and sealed fitness writes."""

import json
from datetime import UTC, datetime, timedelta
from uuid import uuid4

from pydantic.alias_generators import to_camel
from sqlalchemy import func, select

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.vault import KeyDestroyed, key_name
from nexus.modules.m13.models import Learner
from nexus.modules.m47.service import conflict
from nexus.modules.m56.writes import Writer
from nexus.modules.m60.service import tenant_today
from nexus.modules.m60.writes import invalid_field
from nexus.modules.m65 import service, writes
from nexus.modules.m65.models import FitnessRecord, SportTeam, TrainingAttendance, TrainingSession
from nexus.modules.m65.schemas import (
    AttendanceIn,
    FitnessIn,
    FitnessRecordOut,
    SessionIn,
    TrainingAttendanceOut,
    TrainingSessionOut,
)


async def session(writer: Writer, body: SessionIn) -> TrainingSessionOut:
    auth = writer.auth
    team = await writes.own_row(auth, SportTeam, body.team_id, lock=True)
    await service.scope_team(auth, team.id)
    row = TrainingSession(
        id=f"training-session-{uuid4()}",
        tenant_id=team.tenant_id,
        coach_staff_profile_id=writer.staff_id,
        **body.model_dump(),
    )
    auth.ctx.db.add(row)
    await writer.audit("trainingSession", row.id, *(to_camel(name) for name in TrainingSessionOut.model_fields))
    return TrainingSessionOut.model_validate(row, from_attributes=True)


async def attendance(writer: Writer, body: AttendanceIn) -> tuple[TrainingAttendanceOut, int]:
    auth = writer.auth
    tenant = auth.ctx.tenant.tenant_id
    session = await writes.own_row(auth, TrainingSession, body.session_id)
    await service.scope_team(auth, session.team_id)
    await auth.ctx.db.execute(
        select(func.pg_advisory_xact_lock(func.hashtextextended(f"m65:{tenant}:{body.client_id}", 0)))
    )
    existing = await auth.ctx.db.scalar(
        select(TrainingAttendance).where(TrainingAttendance.client_id == body.client_id)
    )
    if existing is not None:
        original = await writes.own_row(auth, TrainingSession, existing.session_id)
        await service.scope_team(auth, original.team_id)
        if existing.device_id != body.device_id:
            raise conflict()
        return TrainingAttendanceOut.model_validate(existing, from_attributes=True), 200
    await writes.own_row(auth, SportTeam, session.team_id, lock=True)
    await service.scope_team(auth, session.team_id)
    await writes.own_row(auth, Learner, body.learner_id)
    if not await writes.in_squad(auth, session.team_id, body.learner_id):
        raise conflict()
    if body.at > datetime.now(UTC) + timedelta(minutes=5):
        raise invalid_field("at")
    row = TrainingAttendance(
        id=f"training-attendance-{uuid4()}",
        tenant_id=tenant,
        recorded_by_staff_profile_id=writer.staff_id,
        **body.model_dump(),
    )
    auth.ctx.db.add(row)
    await writer.audit("trainingAttendance", row.id, *(to_camel(name) for name in TrainingAttendanceOut.model_fields))
    return TrainingAttendanceOut.model_validate(row, from_attributes=True), 201


async def fitness(writer: Writer, body: FitnessIn, cipher: FieldCipher) -> FitnessRecordOut:
    auth = writer.auth
    tenant = auth.ctx.tenant.tenant_id
    await writes.own_row(auth, Learner, body.learner_id)
    if body.tested_on > await tenant_today(auth):
        raise invalid_field("testedOn")
    key = key_name(tenant, "field_health")
    try:
        name = await cipher.encrypt(key, "fitness_records.test_name", body.test_name)
        value = await cipher.encrypt(key, "fitness_records.value", json.dumps(body.value))
        notes = await cipher.encrypt(key, "fitness_records.notes", body.notes) if body.notes is not None else None
    except KeyDestroyed:
        raise conflict() from None
    row = FitnessRecord(
        id=f"fitness-record-{uuid4()}",
        tenant_id=tenant,
        learner_id=body.learner_id,
        test_name=name,
        value=value,
        notes=notes,
        unit=body.unit,
        tested_on=body.tested_on,
        recorded_by_staff_profile_id=writer.staff_id,
        created_at=datetime.now(UTC),
    )
    auth.ctx.db.add(row)
    await writer.audit("fitnessRecord", row.id, *(to_camel(name) for name in FitnessRecordOut.model_fields))
    return await service.reveal(row, cipher)
