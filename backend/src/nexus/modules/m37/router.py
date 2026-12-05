"""M37 endpoints: the day's diary, observations, milestone progress, AI day summaries, pickup checks and ratios, and
the offline diary-entry write (shapes, access and errors as `m37.ts`, NEX-288). No route calls a model."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m37 import service
from nexus.modules.m37.schemas import (
    DaySummaryOut,
    DiaryEntryIn,
    DiaryEntryOut,
    MilestoneProgressOut,
    ObservationOut,
    PickupCheckOut,
    RatioSnapshotOut,
)
from nexus.modules.m83.keys import cipher_of

router = APIRouter(prefix="/api/v1", tags=["m37 early years"])
Reader = Annotated[Authorized, Depends(require(service.READ, "M37"), scope="function")]
Recorder = Annotated[Authorized, Depends(require(service.RECORD, "M37"), scope="function")]
Pickup = Annotated[Authorized, Depends(require(service.PICKUP, "M37"), scope="function")]
Cipher = Annotated[FieldCipher, Depends(cipher_of)]
Paging = Annotated[PageQuery, Depends(page_query)]
LearnerId = Annotated[str | None, Query(alias="learnerId")]
Day = Annotated[str | None, Query(alias="date")]


@router.get("/diary-entries")
async def diary_entries(
    auth: Reader, page: Paging, cipher: Cipher, learner_id: LearnerId = None, day: Day = None
) -> Page[DiaryEntryOut]:
    return await service.diary_entries(auth, page, learner_id, day, cipher)


@router.get("/observations")
async def observations(
    auth: Reader, page: Paging, cipher: Cipher, learner_id: LearnerId = None
) -> Page[ObservationOut]:
    return await service.observations(auth, page, learner_id, cipher)


@router.get("/milestone-progress")
async def milestone_progress(auth: Reader, page: Paging, learner_id: LearnerId = None) -> Page[MilestoneProgressOut]:
    return await service.milestone_progress(auth, page, learner_id)


@router.get("/day-summaries")
async def day_summaries(
    auth: Reader, page: Paging, cipher: Cipher, learner_id: LearnerId = None
) -> Page[DaySummaryOut]:
    return await service.day_summaries(auth, page, learner_id, cipher)


@router.get("/pickup-checks")
async def pickup_checks(
    auth: Pickup, page: Paging, cipher: Cipher, learner_id: LearnerId = None, day: Day = None
) -> Page[PickupCheckOut]:
    return await service.pickup_checks(auth, page, learner_id, day, cipher)


@router.get("/ratio-snapshots")
async def ratio_snapshots(auth: Pickup, page: Paging) -> Page[RatioSnapshotOut]:
    return await service.ratio_snapshots(auth, page)


# The body is read after the guard so malformed JSON cannot mask a disabled module or missing permission;
# `Idempotency-Key` is required, claimed by the guard and stored on the entry; later replays match its `clientId`.
@router.post(
    "/diary-entries",
    status_code=201,
    openapi_extra={
        "requestBody": {
            "required": True,
            "content": {"application/json": {"schema": DiaryEntryIn.model_json_schema(by_alias=True)}},
        }
    },
)
async def record(auth: Recorder, request: Request, response: Response, cipher: Cipher) -> DiaryEntryOut:
    out, created = await service.record(auth, request.headers.get("Idempotency-Key"), await request.body(), cipher)
    if not created:
        response.status_code = 200
    return out
