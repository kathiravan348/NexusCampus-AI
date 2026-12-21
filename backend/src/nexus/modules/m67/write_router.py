"""M67 guarded writes and file routes."""

import json
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from hashlib import sha256
from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy import func, select
from sqlalchemy.exc import SQLAlchemyError
from starlette.types import Message

from nexus.core import idempotency
from nexus.core.errors import ApiError
from nexus.core.permissions import guard_of, require
from nexus.modules.m47.service import conflict, forbidden, not_found
from nexus.modules.m56.writes import Writer
from nexus.modules.m60.write_router import _parse
from nexus.modules.m60.writes import invalid_field
from nexus.modules.m61.schemas import FetchOut, UploadOut
from nexus.modules.m67 import files, learner, service, writes
from nexus.modules.m67.models import (
    Application,
    Drive,
    Guidance,
    JobMatch,
    Offer,
    PlacementFile,
    Recruiter,
    ResumeReview,
)
from nexus.modules.m67.schemas import (
    ApplicationIn,
    ApplicationOut,
    DecideIn,
    DriveIn,
    DriveOut,
    DrivePatch,
    GuidanceIn,
    GuidanceOut,
    GuidancePatch,
    JobMatchOut,
    OfferIn,
    OfferOut,
    PlacementFileOut,
    RecruiterIn,
    RecruiterOut,
    RecruiterPatch,
    ResponseIn,
    ResultIn,
    ResumeReviewOut,
    ReviewIn,
    UploadIn,
)

router = APIRouter(prefix="/api/v1", tags=["m67"])
_HEADER = idempotency.HEADER.lower().encode()


def _guard(permission: str | None) -> Callable[..., AsyncIterator[Writer]]:
    guard = require(None, "M67")
    transaction = asynccontextmanager(guard)

    async def writer(request: Request) -> AsyncIterator[Writer]:
        headers = [(name, value) for name, value in request.scope["headers"] if name != _HEADER]
        try:
            async with transaction(Request({**request.scope, "headers": headers}, request.receive)) as auth:
                if permission is not None:
                    if not auth.grants.has(permission):
                        raise forbidden()
                    used = permission
                    actor = await (service.learner_actor(auth) if used == service.SUBMIT else service.staff_actor(auth))
                else:
                    staff = await service.staff_actor(auth) if auth.grants.has(service.MANAGE) else None
                    own = await service.learner_actor(auth) if auth.grants.has(service.SUBMIT) else None
                    used = service.MANAGE if staff else service.SUBMIT
                    actor = staff or own
                if actor is None:
                    raise forbidden()
                await auth.ctx.db.execute(
                    select(func.pg_advisory_xact_lock(func.hashtextextended(f"m67:{auth.ctx.tenant.tenant_id}", 0)))
                )
                yield Writer(auth, used, actor)
        except SQLAlchemyError:
            raise ApiError(500, "internal", "Could not save the placement record.") from None

    writer.__nexus_guard__ = guard_of(guard)  # type: ignore[attr-defined]
    return writer


Manager = Annotated[Writer, Depends(_guard(service.MANAGE), scope="function")]
LearnerWriter = Annotated[Writer, Depends(_guard(service.SUBMIT), scope="function")]
Decider = Annotated[Writer, Depends(_guard(service.DECIDE), scope="function")]
FileWriter = Annotated[Writer, Depends(_guard(None), scope="function")]


async def claim(writer: Writer, request: Request, *, upload: bool = False, private: bool = False) -> str:
    key = request.headers.get(idempotency.HEADER, "").strip()
    if not key or (upload and (len(key) > 128 or any(not 32 <= ord(c) <= 126 for c in key))):
        raise invalid_field("Idempotency-Key")
    ctx = writer.auth.ctx
    scope = ("M67", ctx.tenant.tenant_id, ctx.user_id, request.method, request.url.path, key)
    key = sha256(repr(scope).encode()).hexdigest()
    headers = [(name, value) for name, value in request.scope["headers"] if name != _HEADER]
    headers.append((_HEADER, key.encode()))
    body = await request.body()

    async def receive() -> Message:
        return {"type": "http.request", "body": body}

    scoped = Request({**request.scope, "headers": headers}, receive)
    try:
        await idempotency.claim(
            ctx.db, scoped, ctx.tenant.tenant_id, ctx.user_id, module="M67", replay_from_handler=private
        )
    except idempotency.Replay as replay:
        data = replay.body
        if not isinstance(data, dict):
            raise not_found() from None
        row_id = data.get("fileId" if upload else "id")
        if not isinstance(row_id, str):
            raise not_found() from None
        path = request.url.path
        if upload:
            file = await service.row_of(writer.auth, PlacementFile, row_id)
            if (
                file.uploaded_by_user_id != ctx.user_id
                or (file.uploaded_by_learner_id or file.uploaded_by_staff_profile_id) != writer.staff_id
            ):
                raise not_found() from None
        elif "/placement-applications" in path:
            application = await service.row_of(writer.auth, Application, row_id)
            if writer.permission == service.SUBMIT and (
                application.learner_id != writer.staff_id or data.get("learnerId") != writer.staff_id
            ):
                raise not_found() from None
        elif "/placement-offers" in path:
            offer = await service.row_of(writer.auth, Offer, row_id)
            if writer.permission == service.SUBMIT:
                await learner.own_application(writer, offer.application_id)
                if data.get("applicationId") != offer.application_id:
                    raise not_found() from None
        elif "/guidance-sessions" in path:
            guidance = await service.row_of(writer.auth, Guidance, row_id)
            if (
                guidance.counsellor_staff_profile_id != writer.staff_id
                or data.get("counsellorStaffProfileId") != writer.staff_id
            ):
                raise not_found() from None
        elif "/resume-reviews" in path:
            review = await service.row_of(writer.auth, ResumeReview, row_id)
            if review.learner_id != writer.staff_id or data.get("learnerId") != writer.staff_id:
                raise not_found() from None
            if review.application_id is not None:
                await learner.own_application(writer, review.application_id)
            if data.get("applicationId") != review.application_id:
                raise not_found() from None
        elif "/recruiters" in path:
            await service.row_of(writer.auth, Recruiter, row_id)
        elif "/placement-drives" in path:
            await service.row_of(writer.auth, Drive, row_id)
        elif "/job-matches" in path:
            await service.row_of(writer.auth, JobMatch, row_id)
        raise
    return key


async def file_actor(writer: Writer, kind: str) -> Writer:
    auth = writer.auth
    permission = service.SUBMIT if kind == "resume" else service.MANAGE
    actor = None
    if auth.grants.has(permission):
        actor = await (service.learner_actor(auth) if kind == "resume" else service.staff_actor(auth))
    if actor is None:
        raise forbidden()
    return Writer(auth, permission, actor)


@router.post("/recruiters", status_code=201)
async def recruiters_post(writer: Manager, request: Request) -> RecruiterOut:
    await claim(writer, request)
    data = _parse(RecruiterIn, await request.body())
    return await writes.recruiter(writer, data)


@router.patch("/recruiters/{row_id}")
async def recruiters_patch(writer: Manager, request: Request, row_id: str) -> RecruiterOut:
    await claim(writer, request)
    row = await service.row_of(writer.auth, Recruiter, row_id)
    data = _parse(RecruiterPatch, await request.body())
    return await writes.recruiter(writer, data, row)


@router.post("/placement-drives", status_code=201)
async def placement_drives_post(writer: Manager, request: Request) -> DriveOut:
    await claim(writer, request)
    data = _parse(DriveIn, await request.body())
    return await writes.drive(writer, data)


@router.patch("/placement-drives/{row_id}")
async def placement_drives_patch(writer: Manager, request: Request, row_id: str) -> DriveOut:
    await claim(writer, request)
    row = await service.row_of(writer.auth, Drive, row_id)
    data = _parse(DrivePatch, await request.body())
    return await writes.drive(writer, data, row)


@router.post("/placement-applications/{row_id}/result")
async def placement_applications_result_post(writer: Manager, request: Request, row_id: str) -> ApplicationOut:
    await claim(writer, request)
    row = await service.row_of(writer.auth, Application, row_id)
    data = _parse(ResultIn, await request.body())
    return await writes.result(writer, row, data)


@router.post("/placement-offers", status_code=201)
async def placement_offers_post(writer: Manager, request: Request) -> OfferOut:
    await claim(writer, request)
    data = _parse(OfferIn, await request.body())
    return await writes.offer(writer, data)


@router.post("/placement-offers/{row_id}/revoke")
async def placement_offers_revoke_post(writer: Manager, request: Request, row_id: str) -> OfferOut:
    await claim(writer, request)
    row = await service.row_of(writer.auth, Offer, row_id)
    return await writes.revoke(writer, row)


@router.post("/guidance-sessions", status_code=201)
async def guidance_sessions_post(writer: Manager, request: Request, response: Response) -> GuidanceOut:
    key = await claim(writer, request, private=True)
    row_id = f"guidance-session-{key}"
    cipher = request.app.state.field_cipher
    status = idempotency.replay_status(request)
    if status is not None:
        row = await service.row_of(writer.auth, Guidance, row_id)
        if row.counsellor_staff_profile_id != writer.staff_id:
            raise not_found()
        idempotency.answer_replay(response, status)
        return await service.guidance_out(writer.auth, row, cipher)
    data = _parse(GuidanceIn, await request.body())
    return await writes.guidance(writer, data, cipher, row_id=row_id)


@router.patch("/guidance-sessions/{row_id}")
async def guidance_sessions_patch(writer: Manager, request: Request, row_id: str, response: Response) -> GuidanceOut:
    await claim(writer, request, private=True)
    row = await service.row_of(writer.auth, Guidance, row_id)
    if row.counsellor_staff_profile_id != writer.staff_id:
        raise not_found()
    cipher = request.app.state.field_cipher
    status = idempotency.replay_status(request)
    if status is not None:
        idempotency.answer_replay(response, status)
        return await service.guidance_out(writer.auth, row, cipher)
    data = _parse(GuidancePatch, await request.body())
    return await writes.guidance(writer, data, cipher, row)


@router.post("/job-matches/{row_id}/decide")
async def job_matches_decide_post(writer: Decider, request: Request, row_id: str, response: Response) -> JobMatchOut:
    await claim(writer, request, private=True)
    row = await service.row_of(writer.auth, JobMatch, row_id)
    status = idempotency.replay_status(request)
    if status is not None:
        idempotency.answer_replay(response, status)
        return await service.match_out(row, request.app.state.field_cipher)
    if row.decision != "pending":
        raise conflict()
    data = _parse(DecideIn, await request.body())
    return await writes.decide(writer, row, data, request.app.state.field_cipher)


@router.post("/placement-applications", status_code=201)
async def placement_applications_post(writer: LearnerWriter, request: Request) -> ApplicationOut:
    await claim(writer, request)
    data = _parse(ApplicationIn, await request.body())
    return await learner.apply(writer, data)


@router.post("/placement-applications/{row_id}/withdraw")
async def placement_applications_withdraw_post(writer: LearnerWriter, request: Request, row_id: str) -> ApplicationOut:
    await claim(writer, request)
    row = await learner.own_application(writer, row_id)
    return await learner.withdraw(writer, row)


@router.post("/placement-offers/{row_id}/respond")
async def placement_offers_respond_post(writer: LearnerWriter, request: Request, row_id: str) -> OfferOut:
    await claim(writer, request)
    row = await service.row_of(writer.auth, Offer, row_id)
    await learner.own_application(writer, row.application_id)
    if row.status != "offered":
        raise conflict()
    data = _parse(ResponseIn, await request.body())
    return await learner.respond(writer, row, data)


@router.post("/resume-reviews", status_code=201)
async def resume_reviews_post(writer: LearnerWriter, request: Request, response: Response) -> ResumeReviewOut:
    key = await claim(writer, request, private=True)
    row_id = f"resume-review-{key}"
    cipher = request.app.state.field_cipher
    status = idempotency.replay_status(request)
    if status is not None:
        row = await service.row_of(writer.auth, ResumeReview, row_id)
        if row.learner_id != writer.staff_id:
            raise not_found()
        if row.application_id is not None:
            await learner.own_application(writer, row.application_id)
        idempotency.answer_replay(response, status)
        return await service.resume_out(row, cipher)
    data = _parse(ReviewIn, await request.body())
    return await learner.review(writer, data, cipher, row_id)


@router.post("/placement-files/uploads", status_code=201)
async def upload(writer: FileWriter, request: Request) -> UploadOut:
    key = request.headers.get(idempotency.HEADER, "").strip()
    if not key or len(key) > 128 or any(not 32 <= ord(c) <= 126 for c in key):
        raise invalid_field("Idempotency-Key")
    raw = await request.body()
    try:
        body = json.loads(raw)
    except (ValueError, UnicodeError):
        raise invalid_field("body") from None
    if isinstance(body, dict) and body.get("kind") in ("resume", "offer_letter"):
        writer = await file_actor(writer, body["kind"])
    await claim(writer, request, upload=True)
    return await files.initiate(writer, _parse(UploadIn, raw), request)


@router.post("/placement-files/{row_id}/complete")
async def complete(writer: FileWriter, request: Request, row_id: str) -> PlacementFileOut:
    row = await service.row_of(writer.auth, PlacementFile, row_id)
    try:
        writer = await file_actor(writer, row.kind)
    except ApiError:
        raise not_found() from None
    return await files.complete(writer, row, request)


@router.get("/placement-files/{row_id}/file")
async def fetch(writer: FileWriter, request: Request, response: Response, row_id: str) -> FetchOut:
    row = await service.row_of(writer.auth, PlacementFile, row_id)
    return await files.link(writer, row, request, response)
