"""Restricted care records."""

from datetime import timedelta
from uuid import uuid4

from sqlalchemy import select
from starlette.concurrency import run_in_threadpool

from nexus.core.fieldcrypto import FieldCipher
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m13.models import Learner
from nexus.modules.m47.service import conflict, not_found
from nexus.modules.m60.writes import invalid_field
from nexus.modules.m61 import files, service
from nexus.modules.m61.models import Allergy, ClinicVisit, HealthFile, HealthIncident, Immunisation, MedicationOrder
from nexus.modules.m61.places import campus_within, learner_within
from nexus.modules.m61.schemas import (
    AllergyIn,
    AllergyOut,
    AllergyUpdateIn,
    HealthIncidentOut,
    ImmunisationIn,
    ImmunisationOut,
    IncidentIn,
    MedicationOrderEndIn,
    MedicationOrderIn,
    MedicationOrderOut,
)
from nexus.modules.m61.writes import Writer
from nexus.modules.m85.models import EmergencyEvent
from nexus.settings import Settings


async def check_file(writer: Writer, learner_id: str, file_id: str | None, purpose: str, settings: Settings) -> None:
    if file_id is None:
        return
    row = await writer.auth.ctx.db.scalar(
        select(HealthFile).where(
            HealthFile.id == file_id,
            HealthFile.learner_id == learner_id,
            HealthFile.purpose == purpose,
            HealthFile.completed_at.is_not(None),
        )
    )
    field = {
        "allergy_plan": "emergencyPlanFileId",
        "immunisation_evidence": "evidenceFileId",
        "medication_consent": "consentFileId",
    }[purpose]
    if row is None:
        raise invalid_field(field)
    store = await run_in_threadpool(files.object_store, settings)
    if await run_in_threadpool(store.stat, row.tenant_id, row.object_key) is None:
        raise invalid_field(field)


async def add_medication_order(
    writer: Writer, data: MedicationOrderIn, cipher: FieldCipher, settings: Settings
) -> MedicationOrder:
    ctx = writer.auth.ctx
    if not await learner_within(writer.auth, data.learner_id, service.RECORD):
        raise not_found()
    now = service.now()
    if data.starts_on < await service.tenant_date(writer.auth, now) - timedelta(days=7):
        raise invalid_field("startsOn")
    await check_file(writer, data.learner_id, data.consent_file_id, "medication_consent", settings)
    row = MedicationOrder(
        id=f"medication-order-{uuid4()}",
        tenant_id=ctx.tenant.tenant_id,
        created_by_staff_profile_id=writer.staff_id,
        created_at=now,
        updated_at=now,
        **await service.seal_values(data, ctx.tenant.tenant_id, "medication_orders", cipher),
    )
    ctx.db.add(row)
    await writer.audit("medicationOrder", row.id, *MedicationOrderOut.model_fields.keys())
    return row


async def end_medication_order(writer: Writer, row: MedicationOrder, data: MedicationOrderEndIn) -> None:
    now = service.now()
    today = await service.tenant_date(writer.auth, now)
    if row.ends_on is not None and row.ends_on < today:
        raise conflict()
    if data.ends_on < max(today, row.starts_on) or (row.ends_on is not None and data.ends_on > row.ends_on):
        raise invalid_field("endsOn")
    row.ends_on = data.ends_on
    row.updated_at = now
    await writer.audit("medicationOrder", row.id, "ends_on", "updated_at")


async def add_allergy(writer: Writer, data: AllergyIn, cipher: FieldCipher, settings: Settings) -> Allergy:
    ctx = writer.auth.ctx
    if not await learner_within(writer.auth, data.learner_id, service.RECORD):
        raise invalid_field("learnerId")
    await check_file(writer, data.learner_id, data.emergency_plan_file_id, "allergy_plan", settings)
    now = service.now()
    row = Allergy(
        id=f"allergy-{uuid4()}",
        tenant_id=ctx.tenant.tenant_id,
        created_at=now,
        updated_at=now,
        verified_by_staff_profile_id=writer.staff_id,
        **await service.seal_values(data, ctx.tenant.tenant_id, "allergies", cipher),
    )
    ctx.db.add(row)
    await writer.audit("allergy", row.id, *AllergyOut.model_fields.keys())
    return row


async def update_allergy(
    writer: Writer, row: Allergy, data: AllergyUpdateIn, cipher: FieldCipher, settings: Settings
) -> None:
    if data.emergency_plan_file_id != row.emergency_plan_file_id:
        await check_file(writer, row.learner_id, data.emergency_plan_file_id, "allergy_plan", settings)
    for name, value in (await service.seal_values(data, row.tenant_id, "allergies", cipher)).items():
        setattr(row, name, value)
    row.verified_by_staff_profile_id = writer.staff_id
    row.updated_at = service.now()
    await writer.audit("allergy", row.id, *type(data).model_fields.keys(), "verified_by_staff_profile_id", "updated_at")


async def add_immunisation(
    writer: Writer, data: ImmunisationIn, cipher: FieldCipher, settings: Settings
) -> Immunisation:
    ctx = writer.auth.ctx
    if not await learner_within(writer.auth, data.learner_id, service.RECORD):
        raise invalid_field("learnerId")
    await check_file(writer, data.learner_id, data.evidence_file_id, "immunisation_evidence", settings)
    now = service.now()
    if data.given_on > await service.tenant_date(writer.auth, now):
        raise invalid_field("givenOn")
    row = Immunisation(
        id=f"immunisation-{uuid4()}",
        tenant_id=ctx.tenant.tenant_id,
        created_at=now,
        recorded_by_staff_profile_id=writer.staff_id,
        **await service.seal_values(data, ctx.tenant.tenant_id, "immunisations", cipher),
    )
    ctx.db.add(row)
    await writer.audit("immunisation", row.id, *ImmunisationOut.model_fields.keys())
    return row


async def report_incident(writer: Writer, data: IncidentIn, cipher: FieldCipher) -> HealthIncident:
    ctx = writer.auth.ctx
    if not await campus_within(writer.auth, data.campus_id, service.RECORD):
        raise invalid_field("campusId")
    learner = await ctx.db.scalar(select(Learner).where(Learner.id == data.learner_id))
    if learner is None or not await learner_within(writer.auth, learner.id, service.RECORD):
        raise invalid_field("learnerId")
    if (
        data.emergency_event_id is not None
        and await ctx.db.scalar(select(EmergencyEvent.id).where(EmergencyEvent.id == data.emergency_event_id)) is None
    ):
        raise invalid_field("emergencyEventId")
    if data.clinic_visit_id is not None:
        linked = await ctx.db.scalar(
            select(ClinicVisit.id)
            .join(RoleProfile, RoleProfile.id == ClinicVisit.patient_ref_id)
            .where(
                ClinicVisit.id == data.clinic_visit_id,
                ClinicVisit.patient_kind == "learner",
                RoleProfile.person_id == learner.person_id,
            )
        )
        if linked is None:
            raise invalid_field("clinicVisitId")
    row = HealthIncident(
        id=f"health-incident-{uuid4()}",
        tenant_id=ctx.tenant.tenant_id,
        created_at=service.now(),
        reported_by_staff_profile_id=writer.staff_id,
        **await service.seal_values(data, ctx.tenant.tenant_id, "health_incidents", cipher),
    )
    ctx.db.add(row)
    await writer.audit("healthIncident", row.id, *HealthIncidentOut.model_fields.keys())
    return row
