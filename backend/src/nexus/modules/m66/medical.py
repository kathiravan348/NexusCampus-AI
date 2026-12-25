"""Date-limited, consented health summaries for the trip leader."""

from sqlalchemy import case, or_, select

from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.fieldcrypto import FieldCipher
from nexus.core.pagination import Page, PageQuery
from nexus.core.permissions import Authorized
from nexus.modules.m02.models import Person
from nexus.modules.m13.models import Learner
from nexus.modules.m47.service import forbidden, not_found
from nexus.modules.m54.service import mapped_page
from nexus.modules.m61.models import Allergy, MedicationOrder
from nexus.modules.m61.schemas import AllergyOut, MedicationOrderOut
from nexus.modules.m61.service import audit, now, reveal, tenant_date
from nexus.modules.m64.service import staff_id
from nexus.modules.m66 import service
from nexus.modules.m66.models import Trip, TripConsent, TripLearner
from nexus.modules.m66.schemas import TripAllergyOut, TripMedicalSummaryOut, TripMedicationOut


async def summaries(
    auth: Authorized, trip_id: str, page: PageQuery, cipher: FieldCipher
) -> Page[TripMedicalSummaryOut]:
    if not auth.grants.has(service.RECORD):
        raise forbidden()
    db = auth.ctx.db
    trip = await db.scalar(select(Trip).where(Trip.id == trip_id, Trip.tenant_id == auth.ctx.tenant.tenant_id))
    if trip is None:
        raise not_found()
    if await staff_id(auth) != trip.leader_staff_profile_id:
        raise forbidden()
    version = await service.current_version(auth, trip)
    today = await tenant_date(auth, now())
    start = await tenant_date(auth, version.departs_at)
    end = await tenant_date(auth, version.returns_at)
    if trip.status not in ("confirmed", "running") or not start <= today <= end:
        raise ApiError(
            403,
            "forbidden",
            "Outside trip dates.",
            [ApiErrorDetail(path="outside_trip_dates", message="Outside trip dates")],
        )

    latest = (
        select(TripConsent.learner_id, TripConsent.decision, TripConsent.medical_note_shared)
        .join(Learner, Learner.id == TripConsent.learner_id)
        .join(Person, Person.id == Learner.person_id)
        .where(
            (Person.is_minor & (TripConsent.guardian_person_id != Person.id))
            | (~Person.is_minor & (TripConsent.guardian_person_id == Person.id))
        )
        .where(TripConsent.trip_id == trip.id, TripConsent.trip_version == trip.current_version)
        .distinct(TripConsent.learner_id, TripConsent.guardian_person_id)
        .order_by(TripConsent.learner_id, TripConsent.guardian_person_id, TripConsent.at.desc(), TripConsent.id.desc())
        .subquery()
    )
    dissenting = select(latest.c.learner_id).where(latest.c.decision != "given")
    eligible = select(latest.c.learner_id).where(
        latest.c.decision == "given", latest.c.medical_note_shared, latest.c.learner_id.not_in(dissenting)
    )
    learners = (
        select(TripLearner)
        .where(TripLearner.trip_id == trip.id, TripLearner.learner_id.in_(eligible))
        .order_by(TripLearner.position)
    )

    async def summary(auth: Authorized, learner: TripLearner) -> TripMedicalSummaryOut:
        allergies = []
        severity_rank = case({"anaphylaxis": 0, "severe": 1, "moderate": 2, "mild": 3}, value=Allergy.severity)
        for row in await auth.ctx.db.scalars(
            select(Allergy)
            .where(Allergy.learner_id == learner.learner_id)
            .order_by(severity_rank, Allergy.id)
            .limit(20)
        ):
            value = await reveal(row, AllergyOut, cipher)
            allergies.append(TripAllergyOut(allergen=value.allergen, severity=value.severity, reaction=value.reaction))
        medications = []
        for order in await auth.ctx.db.scalars(
            select(MedicationOrder)
            .where(
                MedicationOrder.learner_id == learner.learner_id,
                MedicationOrder.starts_on <= today,
                or_(MedicationOrder.ends_on.is_(None), MedicationOrder.ends_on >= today),
            )
            .order_by(MedicationOrder.id)
            .limit(20)
        ):
            medication = await reveal(order, MedicationOrderOut, cipher)
            medications.append(
                TripMedicationOut(
                    name=medication.name,
                    dose=medication.dose,
                    route=medication.route,
                    schedule=medication.schedule,
                    instructions=medication.instructions,
                )
            )
        return TripMedicalSummaryOut(
            trip_id=trip.id,
            learner_id=learner.learner_id,
            allergies=allergies,
            medications=medications,
            available_from=start,
            available_to=end,
        )

    result = await mapped_page(auth, learners, page, summary)
    await audit(auth, "m66.medicalSummary.read", "trip", trip.id, "allergies", "medications")
    return result
