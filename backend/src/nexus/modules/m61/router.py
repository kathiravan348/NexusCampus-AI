"""M61 audited reads."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import Select, func, select

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.models import Base
from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.core.schemas import Contract
from nexus.modules.m47.service import forbidden
from nexus.modules.m60.service import invalid_query, parse_enum, parse_window, require_campus
from nexus.modules.m61 import service
from nexus.modules.m61.models import (
    Allergy,
    ClinicVisit,
    HealthIncident,
    Immunisation,
    MedicationAdministration,
    MedicationOrder,
)
from nexus.modules.m61.places import reaches, require_learner_at
from nexus.modules.m61.schemas import (
    AllergyOut,
    ClinicVisitOut,
    HealthIncidentOut,
    ImmunisationOut,
    MedicationAdministrationOut,
    MedicationOrderOut,
)
from nexus.modules.m85.models import EmergencyEvent
from nexus.modules.m85.service import own_row as own_event

router = APIRouter(prefix="/api/v1", tags=["m61"])
Read = Annotated[Authorized, Depends(require(service.READ, "M61"), scope="function")]
Entitled = Annotated[Authorized, Depends(require(None, "M61"), scope="function")]
MEDICATION = (service.READ, service.ADMINISTER)
Paging = Annotated[PageQuery, Depends(page_query)]
LearnerFilter = Annotated[str | None, Query(alias="learnerId")]


def medication_reader(auth: Entitled) -> Authorized:
    if not (auth.grants.has(service.READ) or auth.grants.has(service.ADMINISTER)):
        raise forbidden()
    return auth


MedicationRead = Annotated[Authorized, Depends(medication_reader)]


def flag(value: str | None, name: str) -> bool:
    if value not in (None, "true", "false"):
        raise invalid_query(name, "Must be true or false")
    return value == "true"


async def _page[Row: Base, Out: Contract](
    auth: Authorized, page: PageQuery, stmt: Select[Row], schema: type[Out], request: Request, target: str
) -> Page[Out]:
    db = auth.ctx.db
    total = (await db.execute(select(func.count()).select_from(stmt.order_by(None).subquery()))).scalar_one()
    rows = await db.scalars(stmt.limit(page.page_size).offset(page.offset))
    cipher: FieldCipher = request.app.state.field_cipher
    result = Page.of([await service.reveal(row, schema, cipher) for row in rows], total, page)
    await service.audit(auth, service.READ, target, None)
    return result


@router.get("/clinic-visits")
async def visits(
    auth: Read,
    page: Paging,
    request: Request,
    campus_id: Annotated[str | None, Query(alias="campusId")] = None,
    patient_kind: Annotated[str | None, Query(alias="patientKind")] = None,
    open: str | None = None,
    from_at: Annotated[str | None, Query(alias="from")] = None,
    to_at: Annotated[str | None, Query(alias="to")] = None,
) -> Page[ClinicVisitOut]:
    await require_campus(auth, campus_id)
    kind = parse_enum(patient_kind, "patientKind", frozenset({"learner", "staff"}))
    opened = flag(open, "open")
    start, end = parse_window(from_at, to_at)
    stmt = (
        select(ClinicVisit)
        .where(reaches(auth, ClinicVisit, service.READ))
        .order_by(ClinicVisit.arrived_at.desc(), ClinicVisit.id)
    )
    if campus_id is not None:
        stmt = stmt.where(ClinicVisit.campus_id == campus_id)
    if kind is not None:
        stmt = stmt.where(ClinicVisit.patient_kind == kind)
    if opened:
        stmt = stmt.where(ClinicVisit.left_at.is_(None))
    if start is not None:
        stmt = stmt.where(ClinicVisit.arrived_at >= start)
    if end is not None:
        stmt = stmt.where(ClinicVisit.arrived_at <= end)
    return await _page(auth, page, stmt, ClinicVisitOut, request, "clinicVisit")


@router.get("/clinic-visits/{row_id}")
async def visit(auth: Read, row_id: str, request: Request) -> ClinicVisitOut:
    row = await service.own_row(auth, ClinicVisit, row_id, service.READ)
    result = await service.reveal(row, ClinicVisitOut, request.app.state.field_cipher)
    await service.audit(auth, service.READ, "clinicVisit", row.id)
    return result


@router.get("/allergies")
async def allergies(
    auth: Read, page: Paging, request: Request, learner_id: LearnerFilter = None, severity: str | None = None
) -> Page[AllergyOut]:
    await require_learner_at(auth, learner_id, service.READ)
    severity = parse_enum(severity, "severity", frozenset({"mild", "moderate", "severe", "anaphylaxis"}))
    stmt = select(Allergy).where(reaches(auth, Allergy, service.READ)).order_by(Allergy.created_at.desc(), Allergy.id)
    if learner_id is not None:
        stmt = stmt.where(Allergy.learner_id == learner_id)
    if severity is not None:
        stmt = stmt.where(Allergy.severity == severity)
    return await _page(auth, page, stmt, AllergyOut, request, "allergy")


@router.get("/immunisations")
async def immunisations(
    auth: Read, page: Paging, request: Request, learner_id: LearnerFilter = None
) -> Page[ImmunisationOut]:
    await require_learner_at(auth, learner_id, service.READ)
    stmt = (
        select(Immunisation)
        .where(reaches(auth, Immunisation, service.READ))
        .order_by(Immunisation.given_on.desc(), Immunisation.id)
    )
    if learner_id is not None:
        stmt = stmt.where(Immunisation.learner_id == learner_id)
    return await _page(auth, page, stmt, ImmunisationOut, request, "immunisation")


@router.get("/health-incidents")
async def incidents(
    auth: Read,
    page: Paging,
    request: Request,
    learner_id: LearnerFilter = None,
    event_id: Annotated[str | None, Query(alias="emergencyEventId")] = None,
    injury: str | None = None,
) -> Page[HealthIncidentOut]:
    await require_learner_at(auth, learner_id, service.READ)
    if event_id is not None:
        await own_event(auth, EmergencyEvent, event_id)
    injury = parse_enum(injury, "injury", frozenset({"none", "minor", "needs_treatment", "serious"}))
    stmt = (
        select(HealthIncident)
        .where(reaches(auth, HealthIncident, service.READ))
        .order_by(HealthIncident.occurred_at.desc(), HealthIncident.id)
    )
    if learner_id is not None:
        stmt = stmt.where(HealthIncident.learner_id == learner_id)
    if event_id is not None:
        stmt = stmt.where(HealthIncident.emergency_event_id == event_id)
    if injury is not None:
        stmt = stmt.where(HealthIncident.injury == injury)
    return await _page(auth, page, stmt, HealthIncidentOut, request, "healthIncident")


@router.get("/health-incidents/{row_id}")
async def incident(auth: Read, row_id: str, request: Request) -> HealthIncidentOut:
    row = await service.own_row(auth, HealthIncident, row_id, service.READ)
    result = await service.reveal(row, HealthIncidentOut, request.app.state.field_cipher)
    await service.audit(auth, service.READ, "healthIncident", row.id)
    return result


@router.get("/medication-orders")
async def orders(
    auth: MedicationRead, page: Paging, request: Request, learner_id: LearnerFilter = None, active: str | None = None
) -> Page[MedicationOrderOut]:
    await require_learner_at(auth, learner_id, *MEDICATION)
    stmt = (
        select(MedicationOrder)
        .where(reaches(auth, MedicationOrder, *MEDICATION))
        .order_by(MedicationOrder.starts_on.desc(), MedicationOrder.id)
    )
    if flag(active, "active"):
        today = await service.tenant_date(auth, service.now())
        stmt = stmt.where((MedicationOrder.ends_on.is_(None)) | (MedicationOrder.ends_on >= today))
    if learner_id is not None:
        stmt = stmt.where(MedicationOrder.learner_id == learner_id)
    return await _page(auth, page, stmt, MedicationOrderOut, request, "medicationOrder")


@router.get("/medication-administrations")
async def doses(
    auth: MedicationRead, page: Paging, request: Request, order_id: Annotated[str | None, Query(alias="orderId")] = None
) -> Page[MedicationAdministrationOut]:
    stmt = (
        select(MedicationAdministration)
        .where(reaches(auth, MedicationAdministration, *MEDICATION))
        .order_by(MedicationAdministration.given_at.desc(), MedicationAdministration.id)
    )
    if order_id is not None:
        await service.own_row(auth, MedicationOrder, order_id, *MEDICATION)
        stmt = stmt.where(MedicationAdministration.order_id == order_id)
    return await _page(auth, page, stmt, MedicationAdministrationOut, request, "medicationAdministration")
