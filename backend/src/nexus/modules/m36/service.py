"""M36 reads, scheduling and summary publishing as `m36.ts` (NEX-287). The provider is always `demo`: no provider,
meeting link or model is called here; starting sessions, joins, recording jobs and summary generation come later.

Visibility is the mock's `liveAccess` over M30 course membership (`m30.access` with `m36.live.host` as the manage
permission): hosts see the sessions of spaces at the places of their right and those they lead; others the published
spaces they teach or are enrolled in;
institution-wide sessions (`courseSpaceId: null`) only for host administrators (`m36.live.host` and
`m30.course.manage`). Session staff (that administrator, a teacher of the space or a listed host) read every join,
recording and draft summary; everyone else reads their own joins, ready learner-visible recordings and the published
summary. Titles and summaries are never logged or audited."""

from dataclasses import dataclass
from datetime import UTC, date, datetime
from zoneinfo import ZoneInfo

from pydantic import ValidationError
from pydantic.alias_generators import to_camel
from sqlalchemy import ColumnElement, and_, false, or_, select, true

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.fieldcrypto import FieldCipher, FieldUnreadable
from nexus.core.ids import new_id
from nexus.core.pagination import Page, PageQuery
from nexus.core.permissions import Authorized
from nexus.core.vault import key_name
from nexus.modules.m01.models import Institution
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m11.pipeline import readable_modules, settings_row
from nexus.modules.m30.access import Access, access
from nexus.modules.m30.models import CourseSpace
from nexus.modules.m30.service import not_found, page_of, space_by_id
from nexus.modules.m34.service import require_key
from nexus.modules.m36.models import LiveJoin, LiveRecording, LiveSession, LiveSummary
from nexus.modules.m36.schemas import (
    LiveJoinOut,
    LiveRecordingOut,
    LiveSessionIn,
    LiveSessionOut,
    LiveSummaryOut,
)

READ = "m36.live.read"
HOST = "m36.live.host"
COURSE_MANAGE = "m30.course.manage"
INVALID = "Invalid live class field"
LIVE_SUMMARY = "live_summaries.summary"
SCHEDULE_FIELDS = (
    "courseSpaceId",
    "title",
    "scheduledStart",
    "scheduledEnd",
    "hostStaffProfileIds",
    "recordingEnabled",
    "attendanceFromJoins",
)


def _forbidden() -> ApiError:
    return ApiError(403, "forbidden", "Your role does not allow this.")


def _invalid(*paths: str) -> ApiError:
    details = [ApiErrorDetail(path=path, message=INVALID) for path in paths]
    return ApiError(422, "invalid_request", "The request is not valid.", details)


def _now() -> datetime:
    # The clock behind "today" and "not in the past"; tests freeze it (D103).
    return datetime.now(UTC)


async def _today(auth: Authorized) -> date:
    """The institution's date (D103), not the UTC or server date."""
    zone = await auth.ctx.db.scalar(select(Institution.time_zone).order_by(Institution.id).limit(1))
    if zone is None:
        raise _forbidden()
    return _now().astimezone(ZoneInfo(zone)).date()


@dataclass(frozen=True)
class LiveAccess:
    """The mock's `liveAccess` for one caller."""

    view: Access
    #: The places where the caller manages courses.
    courses: Access
    #: Manages courses and live classes of a whole institution.
    admin: bool
    own_profile_ids: list[str]

    def sessions(self) -> ColumnElement[bool]:
        spaces = select(CourseSpace.id).where(self.view.visible())
        wide = LiveSession.course_space_id.is_(None) if self.admin else false()
        # A listed host sees the class they lead, also of a course they do not teach.
        hosts = LiveSession.host_staff_profile_ids.overlap(self.view.staff_ids) if self.view.staff_ids else false()
        of_course = and_(LiveSession.course_space_id.is_not(None), hosts)
        return or_(wide, of_course, LiveSession.course_space_id.in_(spaces))

    def is_staff(self, session: LiveSession, space: CourseSpace | None, profile_id: str) -> bool:
        return (
            space is not None and profile_id in space.staff_profile_ids
        ) or profile_id in session.host_staff_profile_ids

    async def leads(self, auth: Authorized, space: CourseSpace | None) -> bool:
        """Manages both the courses and the live classes at the place of this session."""
        return await self.view.manages(auth, space) and await self.courses.manages(auth, space)


@dataclass(frozen=True)
class SessionView:
    session: LiveSession
    space: CourseSpace | None
    leads: bool
    staff: bool


async def live_access(auth: Authorized) -> LiveAccess:
    view = await access(auth, HOST)
    own = await auth.ctx.db.scalars(select(RoleProfile.id).where(RoleProfile.person_id == auth.ctx.person_id))
    courses = await access(auth, COURSE_MANAGE)
    return LiveAccess(view, courses, view.wide and courses.wide, list(own))


async def _session(auth: Authorized, live: LiveAccess, session_id: str) -> SessionView:
    """`404` for an unknown, foreign (RLS) or inaccessible session."""
    found = await auth.ctx.db.scalar(select(LiveSession).where(LiveSession.id == session_id, live.sessions()))
    if found is None:
        raise not_found()
    space = None
    if found.course_space_id is not None:
        space = await auth.ctx.db.scalar(select(CourseSpace).where(CourseSpace.id == found.course_space_id))
    leads = await live.leads(auth, space)
    staff = leads or any(live.is_staff(found, space, profile) for profile in live.view.staff_ids)
    return SessionView(found, space, leads, staff)


async def sessions(auth: Authorized, page: PageQuery, space_id: str | None) -> Page[LiveSessionOut]:
    live = await live_access(auth)
    statement = select(LiveSession).where(live.sessions()).order_by(LiveSession.id)
    if space_id is not None:
        space = await space_by_id(auth, live.view, space_id)
        statement = statement.where(LiveSession.course_space_id == space.id)
    return await page_of(auth, statement, LiveSessionOut, page)


async def session(auth: Authorized, session_id: str) -> LiveSessionOut:
    found = await _session(auth, await live_access(auth), session_id)
    return LiveSessionOut.model_validate(found.session, from_attributes=True)


async def joins(auth: Authorized, session_id: str, page: PageQuery) -> Page[LiveJoinOut]:
    live = await live_access(auth)
    found = await _session(auth, live, session_id)
    mine = LiveJoin.profile_id.in_(live.own_profile_ids) if live.own_profile_ids else false()
    statement = (
        select(LiveJoin)
        .where(LiveJoin.session_id == found.session.id, true() if found.staff else mine)
        .order_by(LiveJoin.id)
    )
    return await page_of(auth, statement, LiveJoinOut, page)


async def recordings(auth: Authorized, session_id: str, page: PageQuery) -> Page[LiveRecordingOut]:
    found = await _session(auth, await live_access(auth), session_id)
    shown = and_(LiveRecording.visible_to_learners, LiveRecording.status == "ready")
    statement = (
        select(LiveRecording)
        .where(LiveRecording.session_id == found.session.id, true() if found.staff else shown)
        .order_by(LiveRecording.id)
    )
    return await page_of(auth, statement, LiveRecordingOut, page)


async def _unseal_summary(row: LiveSummary, cipher: FieldCipher) -> LiveSummaryOut:
    values = {column: getattr(row, column) for column in LiveSummaryOut.model_fields}
    try:
        values["summary"] = await cipher.decrypt(key_name(row.tenant_id, "tenant_data"), LIVE_SUMMARY, row.summary)
        return LiveSummaryOut.model_validate(values)
    except (FieldUnreadable, ValidationError):
        raise ApiError(500, "internal", "Unable to read the live summary.") from None


async def summary(auth: Authorized, session_id: str, cipher: FieldCipher) -> LiveSummaryOut:
    found = await _session(auth, await live_access(auth), session_id)
    statement = select(LiveSummary).where(LiveSummary.session_id == found.session.id)
    if not found.staff:
        statement = statement.where(LiveSummary.status == "published")
    row = await auth.ctx.db.scalar(statement)
    if row is None:
        raise not_found()
    return await _unseal_summary(row, cipher)


def parse(body: bytes) -> LiveSessionIn:
    """`422` with field paths only (never the submitted values), as the mock (`issue.path.join(".") || "body"`)."""
    try:
        return LiveSessionIn.model_validate_json(body or b"null")
    except ValidationError as exc:
        paths: list[str] = []
        for issue in exc.errors(include_input=False):
            loc = issue["loc"]
            if issue["type"] in {"extra_forbidden", "json_invalid", "model_type", "model_attributes_type"} or not loc:
                paths.append("body")
            else:
                paths.append(".".join(to_camel(part) if isinstance(part, str) else str(part) for part in loc))
        raise _invalid(*paths) from None


async def _active_staff(auth: Authorized, *, own: bool, ids: list[str] | None = None) -> list[str]:
    """Active staff profiles on the institution's date: the caller's own, or the tenant's among `ids`."""
    today = await _today(auth)
    statement = select(RoleProfile.id).where(
        RoleProfile.kind == "staff",
        RoleProfile.status == "active",
        RoleProfile.effective_from <= today,
        or_(RoleProfile.effective_to.is_(None), RoleProfile.effective_to >= today),
    )
    if own:
        statement = statement.where(RoleProfile.person_id == auth.ctx.person_id)
    if ids is not None:
        statement = statement.where(RoleProfile.id.in_(ids))
    return list(await auth.ctx.db.scalars(statement.order_by(RoleProfile.id)))


async def _check_space(auth: Authorized, view: Access, space_id: str | None, own_staff: list[str]) -> None:
    """The mock's `checkSchedulingSpace`: a space the host can see (`404`), and one they teach unless they manage
    courses; only a course manager may schedule an institution-wide session (`403`)."""
    space = None if space_id is None else await space_by_id(auth, view, space_id)
    teaches = space is not None and any(profile in space.staff_profile_ids for profile in own_staff)
    if not teaches and not await (await access(auth, COURSE_MANAGE)).manages(auth, space):
        raise _forbidden()


async def _audit(auth: Authorized, action: str, target: tuple[str, str], *fields: str) -> None:
    event = AuditInput(
        action=action,
        actor_kind="user",
        actor_id=auth.ctx.user_id,
        target_type=target[0],
        target_id=target[1],
        changes=changes(*fields),
    )
    await record_audit(auth.ctx.db, auth.ctx.tenant, event)


async def schedule(auth: Authorized, key: str | None, body: bytes) -> tuple[LiveSessionOut, bool]:
    """`scheduleLiveSession`; returns the session and whether it was created (`201`) or replayed (`200`)."""
    key = require_key(key)
    own_staff = await _active_staff(auth, own=True)
    if not own_staff:
        raise _forbidden()
    scheduler = own_staff[0]
    view = await access(auth, HOST)
    db = auth.ctx.db
    stored = await db.scalar(
        select(LiveSession).where(
            LiveSession.scheduled_by_staff_profile_id == scheduler, LiveSession.request_key == key
        )
    )
    if stored is not None:  # the scheduler's replay after the 24 h key window: same session, space still checked
        await _check_space(auth, view, stored.course_space_id, own_staff)
        return LiveSessionOut.model_validate(stored, from_attributes=True), False
    data = parse(body)
    await _check_space(auth, view, data.course_space_id, own_staff)
    now = _now()
    if data.scheduled_start < now:
        raise _invalid("scheduledStart")
    active = set(await _active_staff(auth, own=False, ids=data.host_staff_profile_ids))
    invalid = [f"hostStaffProfileIds.{n}" for n, host in enumerate(data.host_staff_profile_ids) if host not in active]
    if invalid:
        raise _invalid(*invalid)
    created_at = datetime.now(UTC)
    row = LiveSession(
        id=new_id("lvs"),
        tenant_id=auth.ctx.tenant.tenant_id,
        course_space_id=data.course_space_id,
        title=data.title,
        scheduled_start=data.scheduled_start,
        scheduled_end=data.scheduled_end,
        host_staff_profile_ids=data.host_staff_profile_ids,
        recording_enabled=data.recording_enabled,
        attendance_from_joins=data.attendance_from_joins,
        timetable_slot_id=None,
        provider="demo",
        external_meeting_id=None,
        status="scheduled",
        actual_start=None,
        actual_end=None,
        created_at=created_at,
        updated_at=created_at,
        scheduled_by_staff_profile_id=scheduler,
        request_key=key,
    )
    db.add(row)
    await db.flush()
    await _audit(auth, "m36.session.scheduled", ("liveSession", row.id), *SCHEDULE_FIELDS)
    return LiveSessionOut.model_validate(row, from_attributes=True), True


async def _ai_on(auth: Authorized) -> bool:
    """The tenant AI switch is on and M36 is switched on, entitled and not blocked (D14)."""
    try:
        row = await settings_row(auth.ctx.db)
    except ApiError:
        return False
    return bool(row["enabled"]) and "M36" in await readable_modules(auth.ctx.db, row)


async def publish(
    auth: Authorized, session_id: str, key: str | None, body: bytes, cipher: FieldCipher
) -> LiveSummaryOut:
    """`publishLiveSummary`: a person makes the AI summary visible to learners; the publisher's replay of the same key
    returns the stored row (after the 24 h key window too) while AI stays on."""
    key = require_key(key)
    live = await live_access(auth)
    found = await _session(auth, live, session_id)
    own_staff = await _active_staff(auth, own=True)
    publisher = next((p for p in own_staff if found.leads or live.is_staff(found.session, found.space, p)), None)
    if publisher is None:
        raise _forbidden()
    db = auth.ctx.db
    row = await db.scalar(select(LiveSummary).where(LiveSummary.session_id == found.session.id).with_for_update())
    if row is None:
        raise not_found()
    if body != b"":
        raise _invalid("body")
    if not await _ai_on(auth):
        raise ApiError(409, "conflict", "AI is switched off for this module.")
    if row.publish_key == key and row.published_by_staff_profile_id == publisher:
        return await _unseal_summary(row, cipher)
    if row.status != "draft":
        raise ApiError(409, "conflict", "This summary is already published.")
    row.status = "published"
    row.published_by_staff_profile_id = publisher
    row.published_at = max(datetime.now(UTC), row.created_at)
    row.publish_key = key
    await db.flush()
    await _audit(auth, "m36.summary.published", ("liveSummary", row.id), "status", "publishedByStaffProfileId")
    return await _unseal_summary(row, cipher)
