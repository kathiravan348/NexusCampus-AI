"""M92 who may watch (NEX-868, D311 (5), D346, D349): people chosen by name, and the lock on classrooms.

No right lets anybody watch. The roles only say who can be chosen, and they are asked again each time: a role that
ends takes the person out, also while they watch (`watching.py`)."""

from typing import Annotated, Any

from fastapi import APIRouter, Depends, Request
from sqlalchemy import exists, func, or_, select, true, update
from sqlalchemy.ext.asyncio import AsyncSession

from nexus.core.ids import new_id
from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized, require
from nexus.modules.m01.models import Campus, Institution
from nexus.modules.m01.places import allowed_at, campuses_at, in_places
from nexus.modules.m02.models import Person, RoleProfile
from nexus.modules.m53.service import profiles
from nexus.modules.m60.service import tenant_today
from nexus.modules.m78.pages import now
from nexus.modules.m92.models import PLACES, Camera, CameraRecorder, CameraViewer, CameraViewing, ClassroomRule
from nexus.modules.m92.schemas import (
    CameraChoice,
    CampusChoice,
    ClassroomRuleIn,
    ClassroomRuleOut,
    InstitutionOption,
    NoticeCampus,
    NoticeOut,
    PersonChoice,
    ViewerChoicesOut,
    ViewerIn,
    ViewerOut,
    ViewerRow,
)
from nexus.modules.m92.tell import tell
from nexus.modules.m92.watchers import watchers
from nexus.modules.m92.watching import end_views
from nexus.modules.online import Writer, conflict, invalid_field, not_found, online_writer, out, parse, read_any

CHOOSE = "m92.viewers.manage"
CHOSEN = "m92.viewer.chosen"
TEXTS = {
    "en": "You were chosen to watch cameras of your school. Open Watch cameras to see which ones and when.",
    "hi": "आपको अपने स्कूल के कैमरे देखने के लिए चुना गया है। कौन से और कब, यह देखने के लिए कैमरे देखें खोलें।",
    "ta": "உங்கள் பள்ளியின் கேமராக்களைப் பார்க்க நீங்கள் தேர்ந்தெடுக்கப்பட்டுள்ளீர்கள். எவை, எப்போது என்பதை அறிய கேமராக்களைப் பார் என்பதைத் திறக்கவும்.",
}
router = APIRouter(prefix="/api/v1", tags=["m92"])
Chooser = Annotated[Authorized, Depends(read_any("M92", CHOOSE), scope="function")]
Decider = Annotated[Writer, Depends(online_writer("M92", CHOOSE), scope="function")]
Person_ = Annotated[Authorized, Depends(require(None, "M92", people_only=True), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]


async def _classrooms(db: AsyncSession, camera_ids: set[str]) -> set[str]:
    query = select(Camera.id).where(Camera.id.in_(camera_ids), Camera.place_kind == "classroom")
    return set(await db.scalars(query))


async def _names(db: AsyncSession, profile_ids: set[str]) -> dict[str, str]:
    query = select(RoleProfile.id, Person.legal_name).join(Person, Person.id == RoleProfile.person_id)
    return {row.id: row.legal_name for row in await db.execute(query.where(RoleProfile.id.in_(profile_ids)))}


async def _entries(auth: Authorized, rows: list[CameraViewer]) -> list[ViewerOut]:
    db = auth.ctx.db
    known = await watchers(db, await tenant_today(auth))
    rooms = await _classrooms(db, {camera for row in rows for camera in row.camera_ids})
    names = await _names(db, {i for row in rows for i in (row.staff_profile_id, row.chosen_by_staff_profile_id)})
    result = []
    for row in rows:
        who = known.get(row.staff_profile_id)
        kinds = {camera in rooms for camera in row.camera_ids}
        result.append(
            ViewerOut.model_validate(
                {
                    **out(ViewerRow, row).model_dump(),
                    "staff_name": names[row.staff_profile_id],
                    "chosen_by_name": names[row.chosen_by_staff_profile_id],
                    "qualifies": who is not None and all(who.may(row.campus_id, classroom=kind) for kind in kinds),
                }
            )
        )
    return result


def _here(auth: Authorized) -> Any:
    return in_places(auth, CHOOSE, CameraViewer.institution_id, CameraViewer.campus_id)


@router.get("/camera-viewers")
async def viewers(auth: Chooser, page: Paging) -> Page[ViewerOut]:
    """Choices in force first, then the ended ones; the newest first."""
    db = auth.ctx.db
    order = (CameraViewer.ended_at.is_not(None), CameraViewer.created_at.desc(), CameraViewer.id)
    total = await db.scalar(select(func.count()).select_from(CameraViewer).where(_here(auth)))
    query = select(CameraViewer).where(_here(auth)).order_by(*order)
    rows = await db.scalars(query.limit(page.page_size).offset(page.offset))
    return Page.of(await _entries(auth, list(rows)), total or 0, page)


@router.get("/camera-viewer-choices")
async def choices(auth: Chooser) -> ViewerChoicesOut:
    """What the form offers at the places of the caller, and whether classrooms are open there."""
    db = auth.ctx.db
    here = campuses_at(auth, CHOOSE)
    campuses = list(await db.scalars(select(Campus).where(Campus.id.in_(here)).order_by(Campus.name, Campus.id)))
    ids = {row.id for row in campuses}
    schools = await db.scalars(
        select(Institution).where(Institution.id.in_({row.institution_id for row in campuses})).order_by(Institution.id)
    )
    rules = {row.institution_id: row for row in await db.scalars(_open_rules())}
    names = await _names(db, {row.confirmed_by_staff_profile_id for row in rules.values()})
    institutions = []
    for school in schools:
        rule = rules.get(school.id)
        institutions.append(
            InstitutionOption(
                id=school.id,
                name=school.name,
                rule=out(ClassroomRuleOut, rule) if rule else None,
                confirmed_by_name=names[rule.confirmed_by_staff_profile_id] if rule else None,
                may_change=await allowed_at(auth, CHOOSE, school.id, None),
            )
        )
    cameras = await db.scalars(select(Camera).where(Camera.campus_id.in_(ids)).order_by(Camera.name, Camera.id))
    people = [
        PersonChoice(
            staff_profile_id=profile_id,
            name=who.name,
            campus_ids=[campus for campus in who.campuses if campus in ids],
            classroom_campus_ids=[campus for campus in who.classrooms if campus in ids],
        )
        for profile_id, who in (await watchers(db, await tenant_today(auth))).items()
        if who.person_id != auth.ctx.person_id and ids.intersection(who.campuses)
    ]
    return ViewerChoicesOut(
        institutions=institutions,
        campuses=[CampusChoice(id=row.id, name=row.name, institution_id=row.institution_id) for row in campuses],
        cameras=[out(CameraChoice, row) for row in cameras],
        people=people,
    )


def _open_rules() -> Any:
    return select(ClassroomRule).where(ClassroomRule.ended_at.is_(None))


@router.post("/camera-viewers", status_code=201)
async def choose(writer: Decider, request: Request) -> ViewerOut:
    body = parse(ViewerIn, await request.body())
    auth, db = writer.auth, writer.auth.ctx.db
    today = await tenant_today(auth)
    if body.to < today:
        raise invalid_field("to")
    # Locked, so that none of them is switched off while the person is being chosen.
    query = select(Camera).where(
        Camera.id.in_(body.camera_ids), Camera.active, Camera.campus_id.in_(campuses_at(auth, CHOOSE))
    )
    cameras = list(await db.scalars(query.with_for_update()))
    if len(cameras) != len(body.camera_ids) or len({row.campus_id for row in cameras}) != 1:
        raise invalid_field("cameraIds")
    place = cameras[0]
    who = (await watchers(db, today)).get(body.staff_profile_id)
    kinds = {row.place_kind == "classroom" for row in cameras}
    itself = who is not None and who.person_id == auth.ctx.person_id
    if who is None or itself or not all(who.may(place.campus_id, classroom=kind) for kind in kinds):
        raise invalid_field("staffProfileId")
    if True in kinds:
        unlocked = exists().where(
            ClassroomRule.institution_id == place.institution_id, ClassroomRule.ended_at.is_(None)
        )
        if not await db.scalar(select(unlocked)):
            raise conflict()
    row = CameraViewer(
        id=new_id("cvw"),
        tenant_id=place.tenant_id,
        institution_id=place.institution_id,
        campus_id=place.campus_id,
        staff_profile_id=body.staff_profile_id,
        camera_ids=sorted(body.camera_ids),
        weekdays=sorted(body.weekdays),
        start_time=body.start_time,
        end_time=body.end_time,
        from_=body.from_,
        to=body.to,
        chosen_by_staff_profile_id=writer.staff_id or "",
        created_at=now(),
    )
    db.add(row)
    fields = ("staffProfileId", "cameraIds", "weekdays", "startTime", "endTime", "from", "to")
    await writer.audit("cameraViewer", row.id, *fields)
    await tell(db, auth.ctx.tenant, CHOSEN, TEXTS, [who.person_id], f"m92-viewer-{row.id}", row.created_at)
    return (await _entries(auth, [row]))[0]


@router.post("/camera-viewers/{row_id}/end")
async def end(writer: Decider, request: Request, row_id: str) -> ViewerOut:
    query = select(CameraViewer).where(CameraViewer.id == row_id, _here(writer.auth))
    row = None if "\x00" in row_id else await writer.auth.ctx.db.scalar(query)
    if row is None:
        raise not_found()
    if row.ended_at is not None:
        raise conflict()
    row.ended_at = max(now(), row.created_at)
    await writer.audit("cameraViewer", row.id, "endedAt")
    video = request.app.state.video
    await end_views(writer.auth.ctx.db, video, CameraViewing.viewer_id == row.id, "access_ended", row.ended_at)
    return (await _entries(writer.auth, [row]))[0]


@router.post("/camera-classroom-rules", status_code=201)
async def confirm(writer: Decider, request: Request) -> ClassroomRuleOut:
    """The local rules allow watching classrooms: for a whole institution, so only with the right for all of it."""
    body = parse(ClassroomRuleIn, await request.body())
    auth, db = writer.auth, writer.auth.ctx.db
    if not await allowed_at(auth, CHOOSE, body.institution_id, None):
        raise invalid_field("institutionId")
    if await db.scalar(_open_rules().where(ClassroomRule.institution_id == body.institution_id)) is not None:
        raise conflict()
    row = ClassroomRule(
        id=new_id("ccr"),
        tenant_id=auth.ctx.tenant.tenant_id,
        institution_id=body.institution_id,
        basis=body.basis,
        confirmed_by_staff_profile_id=writer.staff_id or "",
        confirmed_at=now(),
    )
    db.add(row)
    fields = ("institutionId", "basis", "rulesChecked", "peopleTold")
    await writer.audit("cameraClassroomRule", row.id, *fields)
    return out(ClassroomRuleOut, row)


@router.post("/camera-classroom-rules/{row_id}/end")
async def lock(writer: Decider, request: Request, row_id: str) -> ClassroomRuleOut:
    """Classrooms are locked again: every choice with a classroom camera ends now."""
    auth, db = writer.auth, writer.auth.ctx.db
    row = None if "\x00" in row_id else await db.scalar(select(ClassroomRule).where(ClassroomRule.id == row_id))
    if row is None or not await allowed_at(auth, CHOOSE, row.institution_id, None):
        raise not_found()
    if row.ended_at is not None:
        raise conflict()
    at = max(now(), row.confirmed_at)
    row.ended_at = at
    rooms = select(func.array_agg(Camera.id)).where(
        Camera.institution_id == row.institution_id, Camera.place_kind == "classroom"
    )
    ended = await db.scalars(
        update(CameraViewer)
        .where(
            CameraViewer.institution_id == row.institution_id,
            CameraViewer.ended_at.is_(None),
            CameraViewer.camera_ids.overlap(rooms.scalar_subquery()),
        )
        .values(ended_at=func.greatest(at, CameraViewer.created_at))
        .returning(CameraViewer.id)
    )
    chosen = sorted(ended)
    for viewer_id in chosen:
        await writer.audit("cameraViewer", viewer_id, "endedAt")
    await end_views(db, request.app.state.video, CameraViewing.viewer_id.in_(chosen), "access_ended", at)
    await writer.audit("cameraClassroomRule", row.id, "endedAt")
    return out(ClassroomRuleOut, row)


@router.get("/camera-notice")
async def notice(auth: Person_) -> NoticeOut:
    """For everybody at the school: in which kinds of places cameras are in use. No camera, room or bus is named."""
    db = auth.ctx.db
    mine = [(row.institution_id, row.campus_id) for row in await profiles(auth)]
    at = [Campus.institution_id == i if c is None else Campus.id == c for i, c in mine]
    if not at:
        return NoticeOut(campuses=[])
    used = (
        select(Campus.id, Campus.name, Camera.place_kind)
        .join(Camera, Camera.campus_id == Campus.id)
        .join(CameraRecorder, CameraRecorder.id == Camera.recorder_id)
        .where(or_(*at), Camera.active == true(), CameraRecorder.active == true())
        .distinct()
        .order_by(Campus.name, Campus.id)
    )
    found: dict[str, tuple[str, set[str]]] = {}
    for campus_id, name, kind in await db.execute(used):
        found.setdefault(campus_id, (name, set()))[1].add(kind)
    return NoticeOut(
        campuses=[
            NoticeCampus.model_validate({"name": name, "places": [kind for kind in PLACES if kind in kinds]})
            for name, kinds in found.values()
        ]
    )
