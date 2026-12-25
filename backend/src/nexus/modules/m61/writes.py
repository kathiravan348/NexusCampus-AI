"""Visit and dose writes with recorder-scoped offline replay."""

from dataclasses import dataclass
from datetime import timedelta
from uuid import UUID, uuid4

from pydantic.alias_generators import to_camel
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.permissions import Authorized
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m47.service import conflict
from nexus.modules.m60.writes import _constraint_name, invalid_field
from nexus.modules.m61 import service
from nexus.modules.m61.models import ClinicVisit, MedicationAdministration, MedicationOrder
from nexus.modules.m61.places import campus_within, reaches
from nexus.modules.m61.schemas import ClinicVisitOut, DoseIn, MedicationAdministrationOut, VisitCloseIn, VisitOpenIn


@dataclass(frozen=True)
class Writer:
    auth: Authorized
    staff_id: str
    permission: str

    async def audit(self, target: str, row_id: str, *fields: str) -> None:
        await self.auth.ctx.db.flush()
        await service.audit(self.auth, self.permission, target, row_id, *(to_camel(f) for f in fields))


async def _saved[Row: (ClinicVisit, MedicationAdministration)](
    writer: Writer, model: type[Row], client_id: UUID
) -> Row | None:
    ctx = writer.auth.ctx
    scope = f"m61:{ctx.tenant.tenant_id}:{model.__tablename__}:{client_id}"
    await ctx.db.execute(select(func.pg_advisory_xact_lock(func.hashtextextended(scope, 0))))
    row = await ctx.db.scalar(select(model).where(model.client_id == client_id))
    if row is not None:
        staff = row.seen_by_staff_profile_id if isinstance(row, ClinicVisit) else row.given_by_staff_profile_id
        if staff != writer.staff_id:
            raise conflict()
    return row


async def _insert[Row: (ClinicVisit, MedicationAdministration)](
    writer: Writer, model: type[Row], row: Row
) -> tuple[Row, bool]:
    db = writer.auth.ctx.db
    try:
        async with db.begin_nested():
            db.add(row)
            await db.flush()
    except IntegrityError as exc:
        if _constraint_name(exc) == f"uq_{model.__tablename__}_tenant_client_id":
            saved = await _saved(writer, model, row.client_id)
            if saved is not None:
                return saved, False
        raise
    return row, True


async def open_visit(writer: Writer, data: VisitOpenIn, cipher: FieldCipher) -> tuple[ClinicVisit, bool]:
    saved = await _saved(writer, ClinicVisit, data.client_id)
    if saved is not None:
        return saved, False
    ctx = writer.auth.ctx
    if not await campus_within(writer.auth, data.campus_id, service.RECORD):
        raise invalid_field("campusId")
    if (
        await ctx.db.scalar(
            select(RoleProfile.id).where(RoleProfile.id == data.patient_ref_id, RoleProfile.kind == data.patient_kind)
        )
        is None
    ):
        raise invalid_field("patientRefId")
    now = service.now()
    if data.arrived_at > now + timedelta(minutes=5):
        raise invalid_field("arrivedAt")
    row = ClinicVisit(
        id=f"clinic-visit-{uuid4()}",
        tenant_id=ctx.tenant.tenant_id,
        seen_by_staff_profile_id=writer.staff_id,
        created_at=now,
        updated_at=now,
        left_at=None,
        outcome=None,
        assessment=None,
        guardian_notified_at=None,
        **await service.seal_values(data, ctx.tenant.tenant_id, "clinic_visits", cipher),
    )
    row, created = await _insert(writer, ClinicVisit, row)
    if created:
        await writer.audit("clinicVisit", row.id, *ClinicVisitOut.model_fields.keys())
    return row, created


async def close_visit(writer: Writer, row: ClinicVisit, data: VisitCloseIn, cipher: FieldCipher) -> None:
    if data.left_at < row.arrived_at:
        raise invalid_field("leftAt")
    if (
        row.patient_kind == "learner"
        and data.outcome in ("sent_home", "hospital")
        and data.guardian_notified_at is None
    ):
        raise invalid_field("guardianNotifiedAt")
    for name, value in (await service.seal_values(data, row.tenant_id, "clinic_visits", cipher)).items():
        setattr(row, name, value)
    row.updated_at = service.now()
    await writer.audit("clinicVisit", row.id, *type(data).model_fields.keys(), "updated_at")


async def record_dose(writer: Writer, data: DoseIn, cipher: FieldCipher) -> tuple[MedicationAdministration, bool]:
    saved = await _saved(writer, MedicationAdministration, data.client_id)
    if saved is not None:
        return saved, False
    ctx = writer.auth.ctx
    order = await ctx.db.scalar(
        select(MedicationOrder).where(
            MedicationOrder.id == data.order_id,
            reaches(writer.auth, MedicationOrder, service.ADMINISTER, service.RECORD),
        )
    )
    if order is None:
        raise invalid_field("orderId")
    day = await service.tenant_date(writer.auth, data.given_at)
    if day < order.starts_on or (order.ends_on is not None and day > order.ends_on):
        raise invalid_field("givenAt")
    row = MedicationAdministration(
        id=f"medication-administration-{uuid4()}",
        tenant_id=ctx.tenant.tenant_id,
        given_by_staff_profile_id=writer.staff_id,
        **await service.seal_values(data, ctx.tenant.tenant_id, "medication_administrations", cipher),
    )
    row, created = await _insert(writer, MedicationAdministration, row)
    if created:
        await writer.audit("medicationAdministration", row.id, *MedicationAdministrationOut.model_fields.keys())
    return row, created
