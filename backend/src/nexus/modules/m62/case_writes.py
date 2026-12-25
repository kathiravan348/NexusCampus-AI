"""Safeguarding transitions and opt-in risk decisions."""

from datetime import timedelta
from uuid import uuid4

from sqlalchemy import or_, select

from nexus.core.fieldcrypto import FieldCipher
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m60.writes import invalid_field
from nexus.modules.m61.places import require_learner_at
from nexus.modules.m62 import files, service
from nexus.modules.m62.models import (
    BehaviourIncident,
    BehaviourIncidentLearner,
    RiskSignal,
    RiskSignalSetting,
    SafeguardingCase,
    SafeguardingChronologyEntry,
)
from nexus.modules.m62.schemas import (
    CaseIn,
    CaseOut,
    CaseUpdateIn,
    ChronologyIn,
    ChronologyOut,
    DecisionIn,
    SettingIn,
    SettingOut,
)
from nexus.modules.m62.writes import Writer
from nexus.settings import Settings


async def open_case(writer: Writer, data: CaseIn) -> SafeguardingCase:
    ctx = writer.auth.ctx
    await require_learner_at(writer.auth, data.learner_id, service.SAFEGUARDING)
    now = service.now()
    row = SafeguardingCase(
        id=f"case-{uuid4()}",
        tenant_id=ctx.tenant.tenant_id,
        lead_staff_profile_id=writer.staff_id,
        status="open",
        opened_at=now,
        closed_at=None,
        created_at=now,
        updated_at=now,
        **data.model_dump(),
    )
    ctx.db.add(row)
    await writer.audit("safeguardingCase", row.id, *CaseOut.model_fields)
    return row


async def escalate(writer: Writer, incident: BehaviourIncident, data: CaseIn) -> SafeguardingCase:
    db = writer.auth.ctx.db
    member = await db.scalar(
        select(BehaviourIncidentLearner.id).where(
            BehaviourIncidentLearner.tenant_id == incident.tenant_id,
            BehaviourIncidentLearner.incident_id == incident.id,
            BehaviourIncidentLearner.learner_id == data.learner_id,
        )
    )
    if member is None:
        raise invalid_field("learnerId")
    case = await open_case(writer, data)
    await db.flush()
    incident.escalated_case_id = case.id
    incident.updated_at = service.now()
    await writer.audit("behaviourIncident", incident.id, "escalated_case_id", "updated_at")
    return case


async def update_case(writer: Writer, row: SafeguardingCase, data: CaseUpdateIn) -> None:
    now = service.now()
    if data.lead_staff_profile_id is not None:
        today = await service.tenant_date(writer.auth, now)
        lead = await writer.auth.ctx.db.scalar(
            select(RoleProfile.id).where(
                RoleProfile.id == data.lead_staff_profile_id,
                RoleProfile.tenant_id == writer.auth.ctx.tenant.tenant_id,
                RoleProfile.kind == "staff",
                RoleProfile.status == "active",
                RoleProfile.effective_from <= today,
                or_(RoleProfile.effective_to.is_(None), RoleProfile.effective_to >= today),
            )
        )
        if lead is None:
            raise invalid_field("leadStaffProfileId")
    values = data.model_dump(exclude_unset=True)
    for name, value in values.items():
        setattr(row, name, value)
    row.updated_at = now
    fields = [*values, "updated_at"]
    if row.status == "closed":
        row.closed_at = now
        fields.append("closed_at")
    await writer.audit("safeguardingCase", row.id, *fields)


async def chronology(
    writer: Writer, case: SafeguardingCase, data: ChronologyIn, cipher: FieldCipher
) -> SafeguardingChronologyEntry:
    if data.at > service.now() + timedelta(minutes=5):
        raise invalid_field("at")
    row = SafeguardingChronologyEntry(
        id=f"chronology-{uuid4()}",
        tenant_id=case.tenant_id,
        case_id=case.id,
        author_staff_profile_id=writer.staff_id,
        **await service.seal_values(data, case.tenant_id, "safeguarding_chronology_entries", cipher),
    )
    writer.auth.ctx.db.add(row)
    await writer.audit("safeguardingChronology", row.id, *ChronologyOut.model_fields)
    return row


async def decide(writer: Writer, row: RiskSignal, data: DecisionIn) -> None:
    row.decision = data.decision
    row.decided_by_staff_profile_id = writer.staff_id
    row.decided_at = service.now()
    await writer.audit("riskSignal", row.id, "decision", "decided_by_staff_profile_id", "decided_at")


async def setting(
    writer: Writer, row: RiskSignalSetting | None, data: SettingIn, settings: Settings
) -> RiskSignalSetting:
    ctx = writer.auth.ctx
    if data.enabled or data.pia_file_id != (row.pia_file_id if row else None):
        await files.check_pia_file(writer, data.pia_file_id, settings)
    if row is None:
        row = RiskSignalSetting(tenant_id=ctx.tenant.tenant_id)
        ctx.db.add(row)
    row.enabled = data.enabled
    row.pia_file_id = data.pia_file_id
    row.changed_by_staff_profile_id = writer.staff_id
    row.changed_at = service.now()
    await writer.audit("riskSignalSetting", row.tenant_id, *SettingOut.model_fields)
    return row
