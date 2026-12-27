"""M92 live view (NEX-869, D311 (5), D350). No right lets anybody watch: only a choice by name that stands right now.
The picture goes from the school's video server to the browser; this API only opens, checks, logs and ends the view."""

import json
from datetime import timedelta
from typing import Annotated

import httpx2
from fastapi import APIRouter, Depends, Request
from sqlalchemy import func, select, update

from nexus.core.errors import ApiError
from nexus.core.ids import new_id
from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.core.vault import key_name
from nexus.modules.m01.models import Campus
from nexus.modules.m01.places import in_places
from nexus.modules.m02.models import Person, RoleProfile
from nexus.modules.m53.service import profiles
from nexus.modules.m60.service import tenant_today
from nexus.modules.m78.pages import now
from nexus.modules.m83.keys import cipher_of
from nexus.modules.m92.health import allowed
from nexus.modules.m92.models import FIELD, Camera, CameraRecorder, CameraViewer, CameraViewing
from nexus.modules.m92.probe import Access
from nexus.modules.m92.stream import stream
from nexus.modules.m92.video import PREFIX, VideoServer
from nexus.modules.m92.viewing_schemas import (
    AccessCamera,
    AccessChoice,
    AccessOut,
    ConnectIn,
    ConnectOut,
    ViewingIn,
    ViewingOut,
    ViewingRow,
)
from nexus.modules.m92.watching import end_views, in_use, reasons, stops
from nexus.modules.online import (
    Writer,
    conflict,
    forbidden,
    not_found,
    online_writer,
    out,
    parse,
    read_any,
)

LOG = "m92.viewings.read"
#: A page connects right after it started a view.
CONNECT_WITHIN = timedelta(seconds=60)
router = APIRouter(prefix="/api/v1", tags=["m92"])
Person_ = Annotated[Authorized, Depends(require(None, "M92", people_only=True), scope="function")]
Starter = Annotated[Writer, Depends(online_writer("M92", None, action="m92.camera.watch"), scope="function")]
LogReader = Annotated[Authorized, Depends(read_any("M92", LOG), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]


def video_of(request: Request) -> VideoServer:
    video: VideoServer = request.app.state.video
    return video


async def _mine(auth: Authorized) -> list[str]:
    return [row.id for row in await profiles(auth) if row.kind == "staff"]


async def _own(auth: Authorized, row_id: str) -> CameraViewing:
    """A view of the caller; anybody else's looks the same as none."""
    query = select(CameraViewing).where(
        CameraViewing.id == row_id, CameraViewing.staff_profile_id.in_(await _mine(auth))
    )
    row = None if "\x00" in row_id else await auth.ctx.db.scalar(query)
    if row is None:
        raise not_found()
    return row


@router.get("/camera-access")
async def access(request: Request, auth: Person_) -> AccessOut:
    """For the person who was chosen: which cameras, when, and whether it is possible now."""
    db = auth.ctx.db
    query = select(CameraViewer).where(
        CameraViewer.staff_profile_id.in_(await _mine(auth)),
        CameraViewer.ended_at.is_(None),
        CameraViewer.to >= await tenant_today(auth),
    )
    rows = list(await db.scalars(query.order_by(CameraViewer.created_at.desc(), CameraViewer.id)))
    if not rows:
        return AccessOut(ready=video_of(request).ready, choices=[])
    why = await stops(db, rows, now())
    cameras = await in_use(db, {camera for row in rows for camera in row.camera_ids})
    campuses = {row.id: row.name for row in await db.execute(select(Campus.id, Campus.name))}
    chosen_by = select(RoleProfile.id, Person.legal_name).join(Person, Person.id == RoleProfile.person_id)
    ids = {row.chosen_by_staff_profile_id for row in rows}
    names = {row.id: row.legal_name for row in await db.execute(chosen_by.where(RoleProfile.id.in_(ids)))}
    states = {None: "now", "hours_over": "later", "access_ended": "stopped"}
    return AccessOut(
        ready=video_of(request).ready,
        choices=[
            AccessChoice.model_validate(
                {
                    "id": row.id,
                    "campus_name": campuses[row.campus_id],
                    "chosen_by_name": names[row.chosen_by_staff_profile_id],
                    "weekdays": row.weekdays,
                    "start_time": row.start_time,
                    "end_time": row.end_time,
                    "from": row.from_,
                    "to": row.to,
                    "state": states[why[row.id]],
                    "cameras": [out(AccessCamera, cameras[i]) for i in cameras if i in row.camera_ids],
                }
            )
            for row in rows
        ],
    )


@router.post("/camera-viewings", status_code=201)
async def start(writer: Starter, request: Request) -> ViewingRow:
    """Opens the entry in the log. Only a choice that stands now, for a camera in use; an earlier view ends."""
    body = parse(ViewingIn, await request.body())
    auth, db, video = writer.auth, writer.auth.ctx.db, video_of(request)
    at = now()
    mine = await _mine(auth)
    query = select(CameraViewer).where(
        CameraViewer.staff_profile_id.in_(mine),
        CameraViewer.ended_at.is_(None),
        CameraViewer.camera_ids.contains([body.camera_id]),
    )
    rows = list(await db.scalars(query.order_by(CameraViewer.id)))
    why = await stops(db, rows, at)
    choice = next((row for row in rows if why[row.id] is None), None)
    camera = (await in_use(db, [body.camera_id])).get(body.camera_id)
    if choice is None or camera is None:
        raise forbidden()
    if not video.ready:
        raise ApiError(503, "internal", "The video server is not set up.")
    await end_views(db, video, CameraViewing.staff_profile_id.in_(mine), "closed", at)
    row = CameraViewing(
        id=new_id(PREFIX.rstrip("_")),
        tenant_id=choice.tenant_id,
        institution_id=choice.institution_id,
        campus_id=choice.campus_id,
        camera_id=camera.id,
        viewer_id=choice.id,
        staff_profile_id=choice.staff_profile_id,
        started_at=at,
    )
    db.add(row)
    await writer.audit("cameraViewing", row.id, "cameraId", "viewerId")
    return out(ViewingRow, row)


async def _picture(auth: Authorized, request: Request, row: CameraViewing, offer: str) -> ConnectOut:
    db, settings, tenant = auth.ctx.db, request.app.state.settings, row.tenant_id
    camera = await db.scalar(select(Camera).where(Camera.id == row.camera_id))
    named = select(CameraRecorder).join(Camera, Camera.recorder_id == CameraRecorder.id)
    recorder = await db.scalar(named.where(Camera.id == row.camera_id))
    if camera is None or recorder is None or recorder.access is None:
        return ConnectOut(answer=None, problem="not_set_up")
    opened = await cipher_of(request).decrypt(key_name(tenant, "tenant_data"), FIELD, recorder.access)
    how = Access(**json.loads(opened))
    if not allowed(how.address, settings) or (recorder.protocol == "rtsp" and how.video_path is None):
        return ConnectOut(answer=None, problem="not_set_up")
    async with httpx2.AsyncClient(timeout=5.0, trust_env=False) as http:
        source = await stream(http, recorder.protocol, how, camera.channel)
    answer = source and await video_of(request).view(row.id, source, offer)
    return ConnectOut(answer=answer or None, problem=None if answer else "no_picture")


@router.post("/camera-viewings/{row_id}/connect")
async def connect(auth: Person_, request: Request, row_id: str) -> ConnectOut:
    """The browser says what it can receive and gets the answer of the video server, once for each view."""
    body = parse(ConnectIn, await request.body())
    db, video = auth.ctx.db, video_of(request)
    row = await _own(auth, row_id)
    if row.ended_at is not None or row.connected_at is not None or row.started_at < now() - CONNECT_WITHIN:
        raise conflict()
    if (stop := (await reasons(db, [row], now()))[row.id]) is not None:
        await end_views(db, video, CameraViewing.id == row.id, stop, now())
        return ConnectOut(answer=None, problem="no_picture")
    result = await _picture(auth, request, row, body.offer)
    if result.answer is None:
        if not await end_views(db, video, CameraViewing.id == row.id, "lost", now()):
            await video.cut(row_id)
        return result
    # Meanwhile somebody may have ended it: this waits for them, and an ended row can no longer be locked.
    again = select(CameraViewing).where(CameraViewing.id == row.id, CameraViewing.connected_at.is_(None))
    locked = await db.scalar(again.with_for_update().execution_options(populate_existing=True))
    if locked is None:
        await video.cut(row_id)
        raise conflict()
    if (stop := (await reasons(db, [locked], now()))[locked.id]) is not None:
        await end_views(db, video, CameraViewing.id == locked.id, stop, now())
        return ConnectOut(answer=None, problem="no_picture")
    locked.connected_at = locked.seen_at = max(now(), locked.started_at)
    return result


@router.post("/camera-viewings/{row_id}/seen")
async def seen(auth: Person_, request: Request, row_id: str) -> ViewingRow:
    """The page is still open. The answer says whether the view goes on, and if not, why."""
    row = await _own(auth, row_id)
    if row.ended_at is None:
        db, at = auth.ctx.db, now()
        if (stop := (await reasons(db, [row], at))[row.id]) is not None:
            await end_views(db, video_of(request), CameraViewing.id == row.id, stop, at)
            await db.refresh(row)
        else:
            # Not through the row: when it ends at this very moment there is nothing left to change.
            still = update(CameraViewing).where(CameraViewing.id == row.id, CameraViewing.ended_at.is_(None))
            await db.execute(still.values(seen_at=at).execution_options(synchronize_session=False))
            await db.refresh(row)
    return out(ViewingRow, row)


@router.post("/camera-viewings/{row_id}/close")
async def close(auth: Person_, request: Request, row_id: str) -> ViewingRow:
    row = await _own(auth, row_id)
    await end_views(auth.ctx.db, video_of(request), CameraViewing.id == row.id, "closed", now())
    await auth.ctx.db.refresh(row)
    return out(ViewingRow, row)


@router.get("/camera-viewings")
async def viewings(auth: LogReader, page: Paging) -> Page[ViewingOut]:
    """Who watched which camera, and when: the newest first, at the places of the right."""
    db = auth.ctx.db
    here = in_places(auth, LOG, CameraViewing.institution_id, CameraViewing.campus_id)
    total = await db.scalar(select(func.count()).select_from(CameraViewing).where(here))
    query = (
        select(CameraViewing, Person.legal_name, Camera.name)
        .join(RoleProfile, RoleProfile.id == CameraViewing.staff_profile_id)
        .join(Person, Person.id == RoleProfile.person_id)
        .join(Camera, Camera.id == CameraViewing.camera_id)
        .where(here)
        .order_by(CameraViewing.started_at.desc(), CameraViewing.id)
    )
    items = [
        ViewingOut(**out(ViewingRow, row).model_dump(), staff_name=who, camera_name=camera)
        for row, who, camera in await db.execute(query.limit(page.page_size).offset(page.offset))
    ]
    return Page.of(items, total or 0, page)
