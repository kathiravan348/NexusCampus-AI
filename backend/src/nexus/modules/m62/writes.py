"""Behaviour and counselling writes."""

from dataclasses import dataclass
from datetime import timedelta
from uuid import UUID, uuid4

from pydantic.alias_generators import to_camel
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.permissions import Authorized
from nexus.modules.m47.service import conflict
from nexus.modules.m60.writes import _constraint_name, invalid_field
from nexus.modules.m61.places import require_learner_at
from nexus.modules.m62 import service
from nexus.modules.m62.models import BehaviourIncident, BehaviourIncidentLearner, BehaviourPoint, CounsellingSession
from nexus.modules.m62.schemas import IncidentIn, IncidentOut, PointIn, PointOut, SessionIn, SessionOut, SessionUpdateIn


@dataclass(frozen=True)
class Writer:
    auth: Authorized
    staff_id: str
    permission: str

    async def audit(self, target: str, row_id: str, *fields: str) -> None:
        await self.auth.ctx.db.flush()
        await service.audit(self.auth, self.permission, target, row_id, *(to_camel(f) for f in fields))


async def saved_point(writer: Writer, client_id: UUID) -> BehaviourPoint | None:
    ctx = writer.auth.ctx
    scope = f"m62:{ctx.tenant.tenant_id}:point:{client_id}"
    await ctx.db.execute(select(func.pg_advisory_xact_lock(func.hashtextextended(scope, 0))))
    saved = await ctx.db.scalar(select(BehaviourPoint).where(BehaviourPoint.client_id == client_id))
    if saved is not None and saved.awarded_by_staff_profile_id != writer.staff_id:
        raise conflict()
    return saved


async def award(writer: Writer, data: PointIn, cipher: FieldCipher) -> tuple[BehaviourPoint, bool]:
    saved = await saved_point(writer, data.client_id)
    if saved is not None:
        return saved, False
    ctx = writer.auth.ctx
    await require_learner_at(writer.auth, data.learner_id, service.RECORD)
    if data.awarded_at > service.now() + timedelta(minutes=5):
        raise invalid_field("awardedAt")
    row = BehaviourPoint(
        id=f"point-{uuid4()}",
        tenant_id=ctx.tenant.tenant_id,
        awarded_by_staff_profile_id=writer.staff_id,
        **await service.seal_values(data, ctx.tenant.tenant_id, "behaviour_points", cipher),
    )
    try:
        async with ctx.db.begin_nested():
            ctx.db.add(row)
            await ctx.db.flush()
    except IntegrityError as exc:
        if _constraint_name(exc) == "uq_behaviour_points_tenant_client_id":
            saved = await saved_point(writer, data.client_id)
            if saved is not None:
                return saved, False
        raise
    await writer.audit("behaviourPoint", row.id, *PointOut.model_fields)
    return row, True


async def incident(writer: Writer, data: IncidentIn, cipher: FieldCipher) -> BehaviourIncident:
    ctx = writer.auth.ctx
    for learner_id in data.learner_ids:
        await require_learner_at(writer.auth, learner_id, service.RECORD)
    now = service.now()
    values = await service.seal_values(data, ctx.tenant.tenant_id, "behaviour_incidents", cipher)
    del values["learner_ids"]
    row = BehaviourIncident(
        id=f"incident-{uuid4()}",
        tenant_id=ctx.tenant.tenant_id,
        reported_by_staff_profile_id=writer.staff_id,
        escalated_case_id=None,
        created_at=now,
        updated_at=now,
        **values,
    )
    ctx.db.add(row)
    await ctx.db.flush()
    for position, learner_id in enumerate(data.learner_ids):
        ctx.db.add(
            BehaviourIncidentLearner(
                id=f"incident-learner-{uuid4()}",
                tenant_id=row.tenant_id,
                incident_id=row.id,
                learner_id=learner_id,
                position=position,
            )
        )
    await writer.audit("behaviourIncident", row.id, *IncidentOut.model_fields)
    return row


async def session(writer: Writer, data: SessionIn, cipher: FieldCipher) -> CounsellingSession:
    ctx = writer.auth.ctx
    await require_learner_at(writer.auth, data.learner_id, service.COUNSELLING)
    now = service.now()
    row = CounsellingSession(
        id=f"session-{uuid4()}",
        tenant_id=ctx.tenant.tenant_id,
        counsellor_staff_profile_id=writer.staff_id,
        created_at=now,
        updated_at=now,
        **await service.seal_values(data, ctx.tenant.tenant_id, "counselling_sessions", cipher),
    )
    ctx.db.add(row)
    await writer.audit("counsellingSession", row.id, *SessionOut.model_fields)
    return row


async def update_session(writer: Writer, row: CounsellingSession, data: SessionUpdateIn, cipher: FieldCipher) -> None:
    for name, value in (await service.seal_values(data, row.tenant_id, "counselling_sessions", cipher)).items():
        setattr(row, name, value)
    row.updated_at = service.now()
    await writer.audit("counsellingSession", row.id, *SessionUpdateIn.model_fields, "updated_at")
