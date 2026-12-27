"""M66 reads."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response
from sqlalchemy import or_, select

from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m47.service import not_found, read_page
from nexus.modules.m52.service import own_learners
from nexus.modules.m53.service import filter_value
from nexus.modules.m54.service import mapped_page
from nexus.modules.m60.service import invalid_query
from nexus.modules.m66 import (
    groups,
    journey,
    journey_checks,
    journey_leaders,
    medical,
    messages,
    movements,
    occasions,
    readiness,
    service,
    stays_view,
    travel_view,
)
from nexus.modules.m66.journey_group_schemas import StudentBusListOut, TripGroupsViewOut
from nexus.modules.m66.journey_schemas import JourneyExceptionsOut, JourneyViewOut
from nexus.modules.m66.models import (
    RiskAssessment,
    Trip,
    TripAiDraft,
    TripConsent,
    TripPayment,
    TripRefund,
    TripRollCall,
    TripRollCallMark,
    TripVersion,
)
from nexus.modules.m66.movement_schemas import TripMovementsViewOut
from nexus.modules.m66.occasions import TripOccasionPrefillOut, TripOccasionSyncOut
from nexus.modules.m66.schemas import (
    LinkedOccasionKind,
    RiskAssessmentOut,
    TripAiDraftOut,
    TripConsentOut,
    TripMedicalSummaryOut,
    TripOut,
    TripPaymentOut,
    TripRefundOut,
    TripRollCallOut,
    TripVersionOut,
)
from nexus.modules.m66.stay_schemas import TripStaysViewOut
from nexus.modules.m66.travel_schemas import HiredDriverContactsOut, TripDriverSheetOut, TripTravelViewOut

router = APIRouter(prefix="/api/v1", tags=["m66"])
Read = Annotated[Authorized, Depends(require(service.READ, "M66"), scope="function")]
Manage = Annotated[Authorized, Depends(require(service.MANAGE, "M66"), scope="function")]
# Who is where on a trip, driver contacts and sealed reasons stay with people: closed to API clients (M75, D291).
PeopleRead = Annotated[Authorized, Depends(require(service.READ, "M66", people_only=True), scope="function")]
PeopleManage = Annotated[Authorized, Depends(require(service.MANAGE, "M66", people_only=True), scope="function")]
StudentLead = Annotated[Authorized, Depends(journey_leaders.student_leader_guard(), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]
TripId = Annotated[str | None, Query(alias="tripId")]


async def trip_filter(auth: Authorized, value: str | None, *, required: bool = False) -> str | None:
    value = filter_value(value, "tripId")
    if value is None:
        if required:
            raise invalid_query("tripId", "Invalid filter value")
    else:
        await service.scoped_trip(auth, value)
    return value


@router.get("/trips")
async def trips(auth: Read, page: Paging, status: str | None = None) -> Page[TripOut]:
    status = filter_value(
        status, "status", ("planning", "open_for_consent", "confirmed", "running", "completed", "cancelled")
    )
    stmt = (await service.scope(auth)).order_by(Trip.updated_at.desc(), Trip.id)
    if status is not None:
        stmt = stmt.where(Trip.status == status)
    return await mapped_page(auth, stmt, page, service.trip_out)


@router.get("/trip-versions")
async def versions(auth: Read, page: Paging, trip_id: TripId = None) -> Page[TripVersionOut]:
    trip_id = await trip_filter(auth, trip_id, required=True)
    stmt = select(TripVersion).where(TripVersion.trip_id == trip_id).order_by(TripVersion.version, TripVersion.id)
    return await read_page(auth, stmt, TripVersionOut, page)


@router.get("/trip-medical-summaries")
async def medical_summaries(
    auth: Read, page: Paging, request: Request, response: Response, trip_id: TripId = None
) -> Page[TripMedicalSummaryOut]:
    trip_id = filter_value(trip_id, "tripId")
    if trip_id is None:
        raise invalid_query("tripId", "Invalid filter value")
    result = await medical.summaries(auth, trip_id, page, request.app.state.field_cipher)
    response.headers["Cache-Control"] = "no-store"
    return result


@router.get("/risk-assessments")
async def risks(auth: Read, page: Paging, trip_id: TripId = None) -> Page[RiskAssessmentOut]:
    trip_id = await trip_filter(auth, trip_id, required=True)
    assert trip_id is not None
    if not await service.full_scope(auth, trip_id):
        raise not_found()
    stmt = (
        select(RiskAssessment)
        .join(TripVersion, RiskAssessment.trip_version_id == TripVersion.id)
        .where(TripVersion.trip_id == trip_id)
        .order_by(TripVersion.version, RiskAssessment.id)
    )
    return await read_page(auth, stmt, RiskAssessmentOut, page)


@router.get("/trip-consents")
async def consents(
    auth: Read,
    page: Paging,
    trip_id: TripId = None,
    learner_id: Annotated[str | None, Query(alias="learnerId")] = None,
) -> Page[TripConsentOut]:
    trip_id = filter_value(trip_id, "tripId")
    learner_id = filter_value(learner_id, "learnerId")
    await trip_filter(auth, trip_id)
    stmt = select(TripConsent).order_by(TripConsent.at.desc(), TripConsent.id)
    if trip_id is not None:
        stmt = stmt.where(TripConsent.trip_id == trip_id)
    if learner_id is not None:
        stmt = stmt.where(TripConsent.learner_id == learner_id)
    stmt = stmt.where(
        or_(
            TripConsent.trip_id.in_(service.managed(auth)),
            TripConsent.trip_id.in_(await service.staffed(auth)),
            TripConsent.trip_id.in_(service.family(auth))
            & TripConsent.learner_id.in_(own_learners(auth))
            & or_(
                TripConsent.guardian_person_id == auth.ctx.person_id,
                TripConsent.learner_id.in_(service.self_learners(auth)),
            ),
        )
    )
    return await read_page(auth, stmt, TripConsentOut, page)


@router.get("/trip-payments")
async def payments(auth: Read, page: Paging, trip_id: TripId = None) -> Page[TripPaymentOut]:
    trip_id = await trip_filter(auth, trip_id)
    stmt = select(TripPayment).order_by(TripPayment.at.desc(), TripPayment.id)
    if trip_id is not None:
        stmt = stmt.where(TripPayment.trip_id == trip_id)
    stmt = stmt.where(
        or_(
            TripPayment.trip_id.in_(service.managed(auth)),
            TripPayment.trip_id.in_(service.family(auth)) & TripPayment.learner_id.in_(own_learners(auth)),
        )
    )
    return await read_page(auth, stmt, TripPaymentOut, page)


@router.get("/trip-refunds")
async def trip_refunds(auth: Read, page: Paging, trip_id: TripId = None) -> Page[TripRefundOut]:
    trip_id = await trip_filter(auth, trip_id)
    stmt = select(TripRefund).order_by(TripRefund.at.desc(), TripRefund.id)
    if trip_id is not None:
        stmt = stmt.where(TripRefund.trip_id == trip_id)
    stmt = stmt.where(
        or_(
            TripRefund.trip_id.in_(service.managed(auth)),
            TripRefund.trip_id.in_(service.family(auth)) & TripRefund.learner_id.in_(own_learners(auth)),
        )
    )
    return await read_page(auth, stmt, TripRefundOut, page)


@router.get("/trip-roll-calls")
async def rolls(auth: Read, page: Paging, trip_id: TripId = None) -> Page[TripRollCallOut]:
    trip_id = await trip_filter(auth, trip_id, required=True)
    assert trip_id is not None
    stmt = select(TripRollCall).where(TripRollCall.trip_id == trip_id).order_by(TripRollCall.taken_at, TripRollCall.id)
    if not await service.full_scope(auth, trip_id):
        stmt = stmt.where(
            TripRollCall.id.in_(
                select(TripRollCallMark.roll_call_id).where(TripRollCallMark.learner_id.in_(own_learners(auth)))
            )
        )
    return await mapped_page(auth, stmt, page, service.roll_out)


@router.get("/trips/{row_id}/journey")
async def trip_journey(auth: PeopleRead, row_id: str) -> JourneyViewOut:
    return await journey.get_view(auth, row_id)


@router.get("/trips/{row_id}/journey/exceptions")
async def trip_journey_exceptions(
    auth: PeopleRead, row_id: str, request: Request, response: Response
) -> JourneyExceptionsOut:
    result = await journey_checks.get_exceptions(auth, row_id, request.app.state.field_cipher)
    response.headers["Cache-Control"] = "no-store"
    return result


@router.get("/trips/{row_id}/readiness")
async def trip_readiness(auth: PeopleRead, row_id: str) -> readiness.TripReadinessOut:
    return await readiness.get_readiness(auth, row_id)


@router.get("/trips/{row_id}/messages")
async def trip_messages(auth: PeopleRead, row_id: str) -> messages.TripMessagesOut:
    return await messages.get_messages(auth, row_id)


@router.get("/trips/{row_id}/groups")
async def trip_groups(auth: PeopleRead, row_id: str) -> TripGroupsViewOut:
    return await groups.get_groups_view(auth, row_id)


@router.get("/trips/{row_id}/stays")
async def trip_stays(auth: PeopleRead, row_id: str) -> TripStaysViewOut:
    return await stays_view.get_stays_view(auth, row_id)


@router.get("/trips/{row_id}/movements")
async def trip_movements(auth: PeopleRead, row_id: str) -> TripMovementsViewOut:
    return await movements.get_movements_view(auth, row_id)


@router.get("/trips/{row_id}/travel")
async def trip_travel(auth: PeopleRead, row_id: str) -> TripTravelViewOut:
    return await travel_view.get_travel_view(auth, row_id)


@router.get("/trips/{row_id}/travel/hired-contacts")
async def trip_hired_contacts(
    auth: PeopleRead, row_id: str, request: Request, response: Response
) -> HiredDriverContactsOut:
    result = await travel_view.get_hired_contacts(auth, row_id, request.app.state.field_cipher)
    response.headers["Cache-Control"] = "no-store"
    return result


@router.get("/trips/{row_id}/buses/{bus_id}/driver-sheet")
async def trip_driver_sheet(auth: PeopleRead, row_id: str, bus_id: str) -> TripDriverSheetOut:
    return await travel_view.get_driver_sheet(auth, row_id, bus_id)


@router.get("/trips/occasion-prefill")
async def trip_occasion_prefill(
    auth: PeopleManage,
    kind: Annotated[LinkedOccasionKind, Query()],
    source_id: Annotated[str, Query(alias="sourceId")],
) -> TripOccasionPrefillOut:
    return await occasions.prefill_occasion(auth, kind, source_id)


@router.get("/trips/{row_id}/occasion-sync")
async def trip_occasion_sync(auth: PeopleRead, row_id: str) -> TripOccasionSyncOut:
    return await occasions.get_occasion_sync(auth, row_id)


@router.get("/trips/{row_id}/buses/{bus_id}/student-leader-list")
async def trip_student_leader_list(auth: StudentLead, row_id: str, bus_id: str) -> StudentBusListOut:
    return await journey_leaders.student_list(auth, row_id, bus_id)


@router.get("/trip-ai-drafts")
async def drafts(
    auth: Manage, page: Paging, trip_id: TripId = None, decision: str | None = None
) -> Page[TripAiDraftOut]:
    trip_id = filter_value(trip_id, "tripId")
    decision = filter_value(decision, "decision", ("pending", "accepted", "edited", "rejected"))
    await trip_filter(auth, trip_id)
    stmt = select(TripAiDraft).order_by(TripAiDraft.created_at.desc(), TripAiDraft.id)
    here = select(TripVersion.id).where(TripVersion.trip_id.in_(service.managed(auth)))
    stmt = stmt.where(TripAiDraft.trip_version_id.in_(here))
    if trip_id is not None:
        stmt = stmt.where(TripAiDraft.trip_version_id.in_(select(TripVersion.id).where(TripVersion.trip_id == trip_id)))
    if decision is not None:
        stmt = stmt.where(TripAiDraft.decision == decision)
    return await read_page(auth, stmt, TripAiDraftOut, page)
