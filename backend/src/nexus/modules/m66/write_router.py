"""M66 guarded writes and signed files."""

from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from hashlib import sha256
from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.exc import SQLAlchemyError
from starlette.types import Message

from nexus.core import idempotency
from nexus.core.errors import ApiError
from nexus.core.permissions import Authorized, guard_of, require
from nexus.modules.m13.models import Learner
from nexus.modules.m47.service import forbidden, not_found
from nexus.modules.m52.service import own_learners
from nexus.modules.m53.service import profiles
from nexus.modules.m56.writes import Writer
from nexus.modules.m60.write_router import _parse
from nexus.modules.m60.writes import invalid_field
from nexus.modules.m61.schemas import FetchOut, UploadOut
from nexus.modules.m66 import (
    family,
    files,
    groups,
    journey_leaders,
    journey_writes,
    missing,
    movements,
    occasions,
    refunds,
    service,
    stays,
    travel,
    writes,
)
from nexus.modules.m66.journey_group_schemas import (
    StudentLeaderConfirmIn,
    StudentLeaderMarkIn,
    StudentLeaderSetupIn,
    StudentMarkReceiptOut,
    TripGroupsPlanIn,
    TripGroupsViewOut,
    TripPlacementIn,
)
from nexus.modules.m66.journey_schemas import (
    JourneyClearanceIn,
    JourneyMarkIn,
    JourneyPlanIn,
    JourneyViewOut,
)
from nexus.modules.m66.models import Trip, TripConsentFile
from nexus.modules.m66.movement_schemas import (
    MissingSettingIn,
    TripMissingActionIn,
    TripMissingEscalateIn,
    TripMovementIn,
    TripMovementsViewOut,
)
from nexus.modules.m66.occasions import TripOccasionSyncOut
from nexus.modules.m66.schemas import (
    ConsentIn,
    CreateIn,
    DecideIn,
    PaymentIn,
    RiskAssessmentOut,
    RiskIn,
    RollIn,
    StatusIn,
    TripAiDraftOut,
    TripConsentFileOut,
    TripConsentOut,
    TripIn,
    TripOut,
    TripPaymentOut,
    TripRefundRunOut,
    TripRollCallOut,
    TripVersionOut,
    UploadIn,
    VersionIn,
)
from nexus.modules.m66.stay_schemas import TripRoomPlacementIn, TripStaysPlanIn, TripStaysViewOut
from nexus.modules.m66.travel_schemas import (
    DrivingRuleIn,
    HiredBusIn,
    TripBusTravelPlanIn,
    TripTravelViewOut,
)

router = APIRouter(prefix="/api/v1", tags=["m66"])
_HEADER = idempotency.HEADER.lower().encode()


def _guard(permission: str) -> Callable[..., AsyncIterator[Writer]]:
    guard = require(None, "M66")
    transaction = asynccontextmanager(guard)

    async def writer(request: Request) -> AsyncIterator[Writer]:
        headers = [(name, value) for name, value in request.scope["headers"] if name != _HEADER]
        try:
            async with transaction(Request({**request.scope, "headers": headers}, request.receive)) as auth:
                used = service.MANAGE if auth.grants.has(service.MANAGE) else permission
                if not auth.grants.has(used):
                    raise forbidden()
                active = await profiles(auth)
                staff = next((p.id for p in active if p.kind == "staff"), None)
                if used == service.FAMILY:
                    if not any(
                        p.kind == "guardian" or (p.kind == "learner" and request.url.path.endswith("/trip-consents"))
                        for p in active
                    ):
                        raise forbidden()
                elif staff is None:
                    raise forbidden()
                yield Writer(auth, used, staff)
        except SQLAlchemyError:
            raise ApiError(500, "internal", "Could not save the trip record.") from None

    writer.__nexus_guard__ = guard_of(guard)  # type: ignore[attr-defined]
    return writer


Manager = Annotated[Writer, Depends(_guard(service.MANAGE), scope="function")]
Family = Annotated[Writer, Depends(_guard(service.FAMILY), scope="function")]
Recorder = Annotated[Writer, Depends(_guard(service.RECORD), scope="function")]
StudentLead = Annotated[Authorized, Depends(journey_leaders.student_leader_guard(), scope="function")]


async def claim(writer: Writer, request: Request, *, upload: bool = False) -> None:
    key = request.headers.get(idempotency.HEADER, "").strip()
    if not key or (upload and (len(key) > 128 or any(not 32 <= ord(c) <= 126 for c in key))):
        raise invalid_field("Idempotency-Key")
    ctx = writer.auth.ctx
    scope = ("M66", ctx.tenant.tenant_id, ctx.user_id, request.method, request.url.path, key)
    key = sha256(repr(scope).encode()).hexdigest()
    headers = [(name, value) for name, value in request.scope["headers"] if name != _HEADER]
    headers.append((_HEADER, key.encode()))
    body = await request.body()

    async def receive() -> Message:
        return {"type": "http.request", "body": body}

    scoped = Request({**request.scope, "headers": headers}, receive)
    try:
        await idempotency.claim(ctx.db, scoped, ctx.tenant.tenant_id, ctx.user_id, module="M66")
    except idempotency.Replay as replay:
        if writer.permission == service.FAMILY:
            learner = replay.body.get("learnerId") if isinstance(replay.body, dict) else None
            if (
                not isinstance(learner, str)
                or await ctx.db.scalar(own_learners(writer.auth).where(Learner.id == learner)) is None
            ):
                raise not_found() from None
        raise idempotency.Replay(201 if upload else 200, replay.body) from None


@router.post("/trips", status_code=201)
async def create(writer: Manager, request: Request) -> TripOut:
    await claim(writer, request)
    return await writes.create(writer, _parse(CreateIn, await request.body()))


@router.patch("/trips/{row_id}")
async def patch(writer: Manager, request: Request, row_id: str) -> TripOut:
    await claim(writer, request)
    row = await writes.own_row(writer.auth, Trip, row_id, lock=True)
    return await writes.patch(writer, row, _parse(TripIn, await request.body()))


@router.post("/trips/{row_id}/versions", status_code=201)
async def version(writer: Manager, request: Request, row_id: str) -> TripVersionOut:
    await claim(writer, request)
    row = await writes.own_row(writer.auth, Trip, row_id, lock=True)
    return await writes.add_version(writer, row, _parse(VersionIn, await request.body()))


@router.post("/trips/{row_id}/status")
async def status(writer: Manager, request: Request, row_id: str) -> TripOut:
    await claim(writer, request)
    row = await writes.own_row(writer.auth, Trip, row_id, lock=True)
    return await writes.status(writer, row, _parse(StatusIn, await request.body()))


@router.post("/trips/{row_id}/refunds")
async def refund(writer: Manager, request: Request, row_id: str) -> TripRefundRunOut:
    await claim(writer, request)
    return await refunds.refund_trip(writer, row_id)


@router.post("/risk-assessments", status_code=201)
async def risk(writer: Manager, request: Request) -> RiskAssessmentOut:
    await claim(writer, request)
    return await writes.add_risk(writer, _parse(RiskIn, await request.body()))


@router.post("/risk-assessments/{row_id}/approve")
async def approve(writer: Manager, request: Request, row_id: str) -> RiskAssessmentOut:
    await claim(writer, request)
    return await writes.approve(writer, row_id)


@router.post("/trip-ai-drafts/{row_id}/decide")
async def decide(writer: Manager, request: Request, row_id: str) -> TripAiDraftOut:
    await claim(writer, request)
    row = await writes.pending_draft(writer, row_id)
    return await writes.decide(writer, row, _parse(DecideIn, await request.body()))


@router.post("/trip-consents", status_code=201)
async def consent(writer: Family, request: Request) -> TripConsentOut:
    await claim(writer, request)
    return await family.consent(writer, _parse(ConsentIn, await request.body()))


@router.post("/trip-payments", status_code=201)
async def pay(writer: Family, request: Request) -> TripPaymentOut:
    await claim(writer, request)
    return await family.pay(writer, _parse(PaymentIn, await request.body()))


@router.post("/trip-roll-calls", status_code=201)
async def roll(writer: Recorder, request: Request, response: Response) -> TripRollCallOut:
    row, created = await family.roll(writer, _parse(RollIn, await request.body()))
    if not created:
        response.status_code = 200
    return row


@router.post("/trips/{row_id}/journey/plan")
async def journey_plan(writer: Manager, request: Request, row_id: str) -> JourneyViewOut:
    await claim(writer, request)
    return await journey_writes.save_plan(writer, row_id, _parse(JourneyPlanIn, await request.body()))


@router.post("/trip-journey-marks", status_code=201)
async def journey_mark(writer: Recorder, request: Request, response: Response) -> JourneyViewOut:
    row, created = await journey_writes.record_mark(writer, _parse(JourneyMarkIn, await request.body()))
    if not created:
        response.status_code = 200
    return row


@router.post("/trip-journey-clearances", status_code=201)
async def journey_clearance(writer: Recorder, request: Request, response: Response) -> JourneyViewOut:
    row, created = await journey_writes.record_clearance(
        writer, _parse(JourneyClearanceIn, await request.body()), request.app.state.field_cipher
    )
    if not created:
        response.status_code = 200
    return row


@router.post("/trips/{row_id}/groups/plan")
async def trip_groups_plan(writer: Recorder, request: Request, row_id: str) -> TripGroupsViewOut:
    await claim(writer, request)
    return await groups.save_groups_plan(writer, row_id, _parse(TripGroupsPlanIn, await request.body()))


@router.post("/trips/{row_id}/placements", status_code=201)
async def trip_placement(writer: Recorder, request: Request, row_id: str) -> TripGroupsViewOut:
    await claim(writer, request)
    return await groups.record_placement(writer, row_id, _parse(TripPlacementIn, await request.body()))


@router.post("/trips/{row_id}/buses/{bus_id}/student-leader")
async def trip_bus_student_leader(writer: Recorder, request: Request, row_id: str, bus_id: str) -> TripGroupsViewOut:
    await claim(writer, request)
    return await groups.set_student_leader(writer, row_id, bus_id, _parse(StudentLeaderSetupIn, await request.body()))


@router.post("/trip-student-leader-marks", status_code=201)
async def trip_student_leader_mark(auth: StudentLead, request: Request, response: Response) -> StudentMarkReceiptOut:
    row, created = await journey_leaders.propose_student_mark(auth, _parse(StudentLeaderMarkIn, await request.body()))
    if not created:
        response.status_code = 200
    return row


@router.post("/trip-student-leader-marks/{row_id}/confirm")
async def trip_student_leader_confirm(writer: Recorder, request: Request, row_id: str) -> StudentMarkReceiptOut:
    await claim(writer, request)
    return await journey_leaders.confirm_student_mark(
        writer, row_id, _parse(StudentLeaderConfirmIn, await request.body())
    )


@router.post("/trips/{row_id}/stays/plan")
async def trip_stays_plan(writer: Recorder, request: Request, row_id: str) -> TripStaysViewOut:
    await claim(writer, request)
    return await stays.save_stays_plan(writer, row_id, _parse(TripStaysPlanIn, await request.body()))


@router.post("/trips/{row_id}/room-placements", status_code=201)
async def trip_room_placement(writer: Recorder, request: Request, row_id: str) -> TripStaysViewOut:
    await claim(writer, request)
    return await stays.record_room_placement(writer, row_id, _parse(TripRoomPlacementIn, await request.body()))


@router.post("/trips/{row_id}/missing-setting")
async def trip_missing_setting(writer: Recorder, request: Request, row_id: str) -> TripMovementsViewOut:
    await claim(writer, request)
    return await missing.update_missing_setting(writer, row_id, _parse(MissingSettingIn, await request.body()))


@router.post("/trip-movements", status_code=201)
async def trip_movement(writer: Recorder, request: Request, response: Response) -> TripMovementsViewOut:
    row, created = await movements.record_movement(writer, _parse(TripMovementIn, await request.body()))
    if not created:
        response.status_code = 200
    return row


@router.post("/trip-missing-cases/{case_id}/actions", status_code=201)
async def trip_missing_action(
    writer: Recorder, request: Request, response: Response, case_id: str
) -> TripMovementsViewOut:
    body = _parse(TripMissingActionIn, await request.body())
    row, created = await missing.record_missing_action(writer, case_id, body)
    if not created:
        response.status_code = 200
    return row


@router.post("/trip-missing-cases/{case_id}/escalate")
async def trip_missing_escalate(writer: Recorder, request: Request, case_id: str) -> TripMovementsViewOut:
    await claim(writer, request)
    return await missing.escalate_missing_case(writer, case_id, _parse(TripMissingEscalateIn, await request.body()))


@router.post("/trips/{row_id}/driving-rule")
async def trip_driving_rule(writer: Manager, request: Request, row_id: str) -> TripTravelViewOut:
    await claim(writer, request)
    return await travel.save_driving_rule(writer, row_id, _parse(DrivingRuleIn, await request.body()))


@router.post("/trips/{row_id}/buses/{bus_id}/travel")
async def trip_bus_travel_plan(
    writer: Recorder, request: Request, row_id: str, bus_id: str
) -> TripTravelViewOut:
    await claim(writer, request)
    return await travel.save_bus_travel_plan(writer, row_id, bus_id, _parse(TripBusTravelPlanIn, await request.body()))


@router.post("/trips/{row_id}/buses/{bus_id}/hired")
async def trip_bus_hired(writer: Recorder, request: Request, row_id: str, bus_id: str) -> TripTravelViewOut:
    await claim(writer, request)
    return await travel.save_hired_bus(
        writer, row_id, bus_id, _parse(HiredBusIn, await request.body()), request.app.state.field_cipher
    )


@router.post("/trips/{row_id}/occasion-sync")
async def trip_occasion_sync_apply(writer: Manager, request: Request, row_id: str) -> TripOccasionSyncOut:
    await claim(writer, request)
    return await occasions.apply_occasion_sync(writer, row_id)


@router.post("/trip-consent-files/uploads", status_code=201)
async def upload(writer: Manager, request: Request) -> UploadOut:
    await claim(writer, request, upload=True)
    return await files.initiate(writer, _parse(UploadIn, await request.body()), request)


@router.post("/trip-consent-files/{row_id}/complete")
async def complete(writer: Manager, request: Request, row_id: str) -> TripConsentFileOut:
    row = await writes.own_row(writer.auth, TripConsentFile, row_id, lock=True)
    return await files.complete(writer, row, request)


@router.get("/trip-consent-files/{row_id}/file")
async def fetch(writer: Manager, request: Request, response: Response, row_id: str) -> FetchOut:
    row = await writes.own_row(writer.auth, TripConsentFile, row_id)
    return await files.link(writer, row, request, response)
