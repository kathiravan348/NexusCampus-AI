"""M92 camera and recorder list (NEX-866, D346, D347). Rows and changes stay within the places of the right."""

import json
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Request
from sqlalchemy import ColumnElement, Select, and_, exists, false, or_, select

from nexus.core.ids import new_id
from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized
from nexus.core.vault import key_name
from nexus.modules.m01.models import Campus
from nexus.modules.m01.places import campuses_at, in_places
from nexus.modules.m16.models import Room
from nexus.modules.m47.service import read_page
from nexus.modules.m52.models import Vehicle
from nexus.modules.m78.pages import now
from nexus.modules.m83.keys import cipher_of
from nexus.modules.m92.health import end_problems
from nexus.modules.m92.models import FIELD, Camera, CameraProblem, CameraRecorder, CameraViewing
from nexus.modules.m92.schemas import (
    AccessIn,
    CameraChangeIn,
    CameraIn,
    CameraOut,
    CampusOption,
    PlacesOut,
    ProblemOut,
    RecorderChangeIn,
    RecorderIn,
    RecorderOut,
    RoomOption,
    VehicleOption,
)
from nexus.modules.m92.watching import end_views
from nexus.modules.online import Writer, conflict, invalid_field, not_found, online_writer, out, parse, read_any

READ, MANAGE = "m92.cameras.read", "m92.cameras.manage"
router = APIRouter(prefix="/api/v1", tags=["m92"])
Reader = Annotated[Authorized, Depends(read_any("M92", READ, MANAGE), scope="function")]
Manager = Annotated[Writer, Depends(online_writer("M92", MANAGE), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]
#: Nobody can tell what a room of the kind "other" is, so no camera is added there (D347).
TEACHING_ROOMS = ("classroom", "lab", "hall", "library", "sports")


def _here[Row](auth: Authorized, model: type[Row], *permissions: str) -> Select[Row]:
    table: Any = model
    places = (in_places(auth, code, table.institution_id, table.campus_id) for code in permissions)
    return select(model).where(or_(false(), *places))


async def _own[Row](writer: Writer, model: type[Row], row_id: str) -> Row:
    """A row at a place of the manage right; any other looks the same as no row."""
    table: Any = model
    query = _here(writer.auth, model, MANAGE).where(table.id == row_id)
    row = None if "\x00" in row_id else await writer.auth.ctx.db.scalar(query)
    if row is None:
        raise not_found()
    return row


async def _seal(request: Request, tenant_id: str, access: AccessIn) -> str:
    content = json.dumps(access.model_dump(exclude_none=True))
    return await cipher_of(request).encrypt(key_name(tenant_id, "tenant_data"), FIELD, content)


async def _free(writer: Writer, recorder_id: str, channel: int) -> None:
    """The recorder is in use and no other active camera has the channel. Its row is locked, so of two people who
    take the same channel at once the second one waits and gets a 409."""
    db = writer.auth.ctx.db
    in_use = select(CameraRecorder.active).where(CameraRecorder.id == recorder_id).with_for_update()
    if not await db.scalar(in_use):
        raise conflict()
    taken = exists().where(Camera.recorder_id == recorder_id, Camera.channel == channel, Camera.active)
    if await db.scalar(select(taken)):
        raise conflict()


@router.get("/camera-recorders")
async def recorders(auth: Reader, page: Paging) -> Page[RecorderOut]:
    query = _here(auth, CameraRecorder, READ, MANAGE).order_by(CameraRecorder.created_at, CameraRecorder.id)
    return await read_page(auth, query, RecorderOut, page)


@router.get("/cameras")
async def cameras(auth: Reader, page: Paging) -> Page[CameraOut]:
    query = _here(auth, Camera, READ, MANAGE).order_by(Camera.recorder_id, Camera.channel, Camera.id)
    return await read_page(auth, query, CameraOut, page)


@router.get("/camera-problems")
async def problems(auth: Reader, page: Paging) -> Page[ProblemOut]:
    """Problems now first, then the earlier ones, newest first."""
    order = (CameraProblem.ended_at.is_not(None), CameraProblem.started_at.desc(), CameraProblem.id)
    return await read_page(auth, _here(auth, CameraProblem, READ, MANAGE).order_by(*order), ProblemOut, page)


def _room_at(campuses: Select[str]) -> ColumnElement[bool]:
    """A room of one of the campuses, or one that its whole institution shares."""
    shared = and_(
        Room.campus_id.is_(None), Room.institution_id.in_(select(Campus.institution_id).where(Campus.id.in_(campuses)))
    )
    return or_(Room.campus_id.in_(campuses), shared)


@router.get("/camera-places")
async def places(auth: Reader) -> PlacesOut:
    """Names for the list and the choices of the forms, at the places of the caller."""
    db = auth.ctx.db
    here = campuses_at(auth, READ, MANAGE)
    campuses = await db.scalars(select(Campus).where(Campus.id.in_(here)).order_by(Campus.name, Campus.id))
    rooms = await db.scalars(select(Room).where(_room_at(here)).order_by(Room.name, Room.id))
    vehicles = await db.scalars(select(Vehicle).order_by(Vehicle.plate))
    return PlacesOut(
        campuses=[CampusOption(id=row.id, name=row.name) for row in campuses],
        rooms=[
            RoomOption(
                id=row.id,
                name=row.name,
                institution_id=row.institution_id,
                campus_id=row.campus_id,
                usable=row.active and row.kind in TEACHING_ROOMS,
            )
            for row in rooms
        ],
        vehicles=[VehicleOption(id=row.id, plate=row.plate, usable=row.active) for row in vehicles],
    )


@router.post("/camera-recorders", status_code=201)
async def add_recorder(writer: Manager, request: Request) -> RecorderOut:
    body = parse(RecorderIn, await request.body())
    db = writer.auth.ctx.db
    here = campuses_at(writer.auth, MANAGE)
    campus = await db.scalar(select(Campus).where(Campus.id == body.campus_id, Campus.id.in_(here)))
    if campus is None:
        raise invalid_field("campusId")
    tenant_id = writer.auth.ctx.tenant.tenant_id
    recorder = CameraRecorder(
        id=new_id("crc"),
        tenant_id=tenant_id,
        institution_id=campus.institution_id,
        campus_id=campus.id,
        name=body.name,
        protocol=body.protocol,
        access=await _seal(request, tenant_id, body.access),
        reports=[],
        active=True,
        created_at=now(),
    )
    db.add(recorder)
    await writer.audit("cameraRecorder", recorder.id, "campusId", "name", "protocol", "access")
    return out(RecorderOut, recorder)


@router.patch("/camera-recorders/{row_id}")
async def change_recorder(writer: Manager, request: Request, row_id: str) -> RecorderOut:
    recorder = await _own(writer, CameraRecorder, row_id)
    body = parse(RecorderChangeIn, await request.body())
    fields = [name for name in ("name", "active") if getattr(recorder, name) != getattr(body, name)]
    recorder.name, recorder.active = body.name, body.active
    if body.access is not None:
        recorder.access = await _seal(request, recorder.tenant_id, body.access)
        fields.append("access")
    if body.access is not None or not body.active:
        # What was found is about the old address, or about a recorder that is no longer used.
        recorder.health, recorder.checked_at, recorder.clock_offset_seconds, recorder.reports = None, None, None, []
        db, at = writer.auth.ctx.db, now()
        await end_problems(db, at, recorder_id=recorder.id)
        await db.flush()
        shown = CameraViewing.camera_id.in_(select(Camera.id).where(Camera.recorder_id == recorder.id))
        await end_views(db, request.app.state.video, shown, "access_ended", at)
    if fields:
        await writer.audit("cameraRecorder", recorder.id, *fields)
    return out(RecorderOut, recorder)


async def _check_place(writer: Writer, body: CameraIn, recorder: CameraRecorder) -> None:
    db = writer.auth.ctx.db
    if body.place_kind == "classroom":
        room = select(Room.id).where(
            Room.id == body.place_id,
            Room.active,
            Room.kind.in_(TEACHING_ROOMS),
            Room.institution_id == recorder.institution_id,
            or_(Room.campus_id.is_(None), Room.campus_id == recorder.campus_id),
        )
        found = await db.scalar(room)
    elif body.place_kind == "vehicle":
        found = await db.scalar(select(Vehicle.id).where(Vehicle.id == body.place_id, Vehicle.active))
    else:
        return
    if found is None:
        raise invalid_field("placeId")


@router.post("/cameras", status_code=201)
async def add_camera(writer: Manager, request: Request) -> CameraOut:
    body = parse(CameraIn, await request.body())
    db = writer.auth.ctx.db
    query = _here(writer.auth, CameraRecorder, MANAGE).where(CameraRecorder.id == body.recorder_id)
    recorder = await db.scalar(query)
    if recorder is None:
        raise invalid_field("recorderId")
    await _check_place(writer, body, recorder)
    await _free(writer, recorder.id, body.channel)
    camera = Camera(
        id=new_id("cam"),
        tenant_id=recorder.tenant_id,
        institution_id=recorder.institution_id,
        campus_id=recorder.campus_id,
        recorder_id=recorder.id,
        channel=body.channel,
        name=body.name,
        place_kind=body.place_kind,
        place_id=body.place_id,
        active=True,
        created_at=now(),
    )
    db.add(camera)
    await writer.audit("camera", camera.id, "recorderId", "channel", "name", "placeKind", "placeId", "noPrivateView")
    return out(CameraOut, camera)


@router.patch("/cameras/{row_id}")
async def change_camera(writer: Manager, request: Request, row_id: str) -> CameraOut:
    """The name, and on or off. The place never changes (D347)."""
    camera = await _own(writer, Camera, row_id)
    body = parse(CameraChangeIn, await request.body())
    if body.active and not camera.active:
        await _free(writer, camera.recorder_id, camera.channel)
    fields = [name for name in ("name", "active") if getattr(camera, name) != getattr(body, name)]
    camera.name, camera.active = body.name, body.active
    if not body.active:
        db, at = writer.auth.ctx.db, now()
        await end_problems(db, at, recorder_id=camera.recorder_id, camera_id=camera.id)
        await db.flush()
        await end_views(db, request.app.state.video, CameraViewing.camera_id == camera.id, "access_ended", at)
    if fields:
        await writer.audit("camera", camera.id, *fields)
    return out(CameraOut, camera)
