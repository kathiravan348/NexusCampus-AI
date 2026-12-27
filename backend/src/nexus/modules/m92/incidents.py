"""M92 from an incident to the recorder (NEX-870, D351): where and when to look, never the video. An incident is shown
only to a person whose rights show it in its own module too."""

from collections.abc import Sequence
from datetime import datetime
from typing import Annotated, Any, get_args

from fastapi import APIRouter, Depends, Request
from sqlalchemy import Row, String, Subquery, and_, cast, func, literal, null, or_, select, union_all
from sqlalchemy.ext.asyncio import AsyncSession

from nexus.core.entitlements import enabled_modules
from nexus.core.ids import new_id
from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized
from nexus.modules.m01.models import Campus
from nexus.modules.m01.places import campuses_at, in_places
from nexus.modules.m02.models import Person, RoleProfile
from nexus.modules.m52.crew import Report
from nexus.modules.m52.models import TransportRoute, TransportTrip, Vehicle
from nexus.modules.m52.service import MANAGE as TRANSPORT
from nexus.modules.m60.models import VisitorPass
from nexus.modules.m60.service import VISITOR_READ
from nexus.modules.m78.pages import now
from nexus.modules.m92.incident_schemas import CheckIn, CheckRow, IncidentCamera, IncidentOut, LastCheck
from nexus.modules.m92.models import Camera, CameraIncidentCheck, CameraProblem, CameraRecorder
from nexus.modules.online import Writer, invalid_field, not_found, online_writer, out, parse, read_any

READ, EMERGENCY = "m92.cameras.read", "m85.emergency.manage"
SHOWN = get_args(get_args(IncidentCamera.model_fields["problems"].annotation)[0])
router = APIRouter(prefix="/api/v1", tags=["m92"])
Reader = Annotated[Authorized, Depends(read_any("M92", READ), scope="function")]
Checker = Annotated[Writer, Depends(online_writer("M92", READ), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]


async def _incidents(auth: Authorized) -> Subquery | None:
    """Every incident the caller may see, or `None`: no module that has any is on."""
    on = await enabled_modules(auth.ctx.db, auth.ctx.tenant.tenant_id)
    parts: list[Any] = []
    if "M52" in on:
        parts.append(
            select(
                literal("bus_sos").label("kind"),
                Report.id.label("id"),
                Report.at.label("at"),
                TransportRoute.name.label("place_name"),
                Vehicle.plate.label("vehicle_plate"),
                Report.vehicle_id.label("vehicle_id"),
                TransportRoute.campus_id.label("campus_id"),
            )
            .join(TransportTrip, TransportTrip.id == Report.trip_id)
            .join(TransportRoute, TransportRoute.id == TransportTrip.route_id)
            .join(Vehicle, Vehicle.id == Report.vehicle_id)
            .where(
                Report.kind == "sos",
                TransportRoute.campus_id.in_(campuses_at(auth, TRANSPORT)),
                TransportRoute.campus_id.in_(campuses_at(auth, EMERGENCY)),
            )
        )
    if "M60" in on:
        parts.append(
            select(
                # Named like the first part: without transport this is the first part.
                literal("gate_refusal").label("kind"),
                VisitorPass.id.label("id"),
                VisitorPass.denied_at.label("at"),
                Campus.name.label("place_name"),
                cast(null(), String).label("vehicle_plate"),
                cast(null(), String).label("vehicle_id"),
                VisitorPass.campus_id.label("campus_id"),
            )
            .join(Campus, Campus.id == VisitorPass.campus_id)
            .where(VisitorPass.denied_at.is_not(None), VisitorPass.campus_id.in_(campuses_at(auth, VISITOR_READ)))
        )
    return union_all(*parts).subquery() if parts else None


def _shows(camera: Camera, incident: Row[Any]) -> bool:
    if incident.kind == "bus_sos":
        return camera.place_kind == "vehicle" and camera.place_id == incident.vehicle_id
    return camera.place_kind == "entrance" and camera.campus_id == incident.campus_id


async def _cameras(auth: Authorized, incidents: Sequence[Row[Any]]) -> list[tuple[Camera, CameraRecorder]]:
    """The cameras at the places of the incidents, where the caller may see the camera list."""
    buses = {row.vehicle_id for row in incidents if row.kind == "bus_sos"}
    gates = {row.campus_id for row in incidents if row.kind == "gate_refusal"}
    query = (
        select(Camera, CameraRecorder)
        .join(CameraRecorder, CameraRecorder.id == Camera.recorder_id)
        .where(
            in_places(auth, READ, Camera.institution_id, Camera.campus_id),
            or_(
                and_(Camera.place_kind == "vehicle", Camera.place_id.in_(buses)),
                and_(Camera.place_kind == "entrance", Camera.campus_id.in_(gates)),
            ),
        )
        .order_by(Camera.active.desc(), Camera.name, Camera.id)
    )
    return [(camera, recorder) for camera, recorder in await auth.ctx.db.execute(query)]


def _clock(recorder: CameraRecorder, problems: Sequence[CameraProblem], at: datetime) -> str:
    """Only the last check is kept. It holds for the incident when nothing is known to have moved the clock since."""
    if recorder.clock_offset_seconds is None:
        return "unknown"
    moved = any(
        row.recorder_id == recorder.id
        and row.kind == "clock"
        and (row.started_at > at or (row.ended_at is not None and row.ended_at > at))
        for row in problems
    )
    return "changed" if moved else "known"


def _wrong(camera: Camera, problems: Sequence[CameraProblem], at: datetime) -> list[str]:
    kinds = {
        row.kind
        for row in problems
        if (row.camera_id == camera.id or (row.camera_id is None and row.recorder_id == camera.recorder_id))
        and row.started_at <= at
        and (row.ended_at is None or row.ended_at >= at)
    }
    return [kind for kind in SHOWN if kind in kinds]


async def _last_checks(db: AsyncSession, incidents: Sequence[Row[Any]]) -> dict[tuple[str, str, str], LastCheck]:
    query = (
        select(CameraIncidentCheck, Person.legal_name)
        .join(RoleProfile, RoleProfile.id == CameraIncidentCheck.staff_profile_id)
        .join(Person, Person.id == RoleProfile.person_id)
        .where(CameraIncidentCheck.incident_id.in_({row.id for row in incidents}))
        .order_by(CameraIncidentCheck.checked_at, CameraIncidentCheck.id)
    )
    return {
        (row.incident_kind, row.incident_id, row.camera_id): LastCheck.model_validate(
            {"result": row.result, "checked_by_name": name, "checked_at": row.checked_at}
        )
        for row, name in await db.execute(query)
    }


@router.get("/camera-incidents")
async def incidents(auth: Reader, page: Paging) -> Page[IncidentOut]:
    """The newest first. Which camera to look at, and how the clock of its recorder stood."""
    db, known = auth.ctx.db, await _incidents(auth)
    if known is None:
        return Page.of([], 0, page)
    total = await db.scalar(select(func.count()).select_from(known))
    query = select(known).order_by(known.c.at.desc(), known.c.id)
    rows = (await db.execute(query.limit(page.page_size).offset(page.offset))).all()
    cameras = await _cameras(auth, rows)
    of_these = CameraProblem.recorder_id.in_({recorder.id for _, recorder in cameras})
    problems = list(await db.scalars(select(CameraProblem).where(of_these)))
    checks = await _last_checks(db, rows)
    items = [
        IncidentOut.model_validate(
            {
                "id": row.id,
                "kind": row.kind,
                "at": row.at,
                "place_name": row.place_name,
                "vehicle_plate": row.vehicle_plate,
                "cameras": [
                    {
                        "id": camera.id,
                        "name": camera.name,
                        "channel": camera.channel,
                        "active": camera.active and recorder.active,
                        "recorder_name": recorder.name,
                        "clock": _clock(recorder, problems, row.at),
                        "clock_offset_seconds": recorder.clock_offset_seconds,
                        "problems": _wrong(camera, problems, row.at),
                        "check": checks.get((row.kind, row.id, camera.id)),
                    }
                    for camera, recorder in cameras
                    if _shows(camera, row)
                ],
            }
        )
        for row in rows
    ]
    return Page.of(items, total or 0, page)


@router.post("/camera-incident-checks", status_code=201)
async def check(writer: Checker, request: Request) -> CheckRow:
    """The caller looked on the recorder. A new check never replaces an earlier one."""
    body = parse(CheckIn, await request.body())
    auth, db, known = writer.auth, writer.auth.ctx.db, await _incidents(writer.auth)
    if known is None:
        raise not_found()
    query = select(known).where(known.c.kind == body.incident_kind, known.c.id == body.incident_id)
    incident = (await db.execute(query)).one_or_none()
    if incident is None:
        raise not_found()
    shown = {camera.id: camera for camera, _ in await _cameras(auth, [incident]) if _shows(camera, incident)}
    if (camera := shown.get(body.camera_id)) is None:
        raise invalid_field("cameraId")
    row = CameraIncidentCheck(
        id=new_id("cic"),
        tenant_id=camera.tenant_id,
        institution_id=camera.institution_id,
        campus_id=camera.campus_id,
        incident_kind=body.incident_kind,
        incident_id=body.incident_id,
        camera_id=camera.id,
        result=body.result,
        staff_profile_id=writer.staff_id,
        checked_at=now(),
    )
    db.add(row)
    await writer.audit("cameraIncidentCheck", row.id, "incidentKind", "incidentId", "cameraId", "result")
    return out(CheckRow, row)
