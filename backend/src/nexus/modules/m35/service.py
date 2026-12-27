"""M35 reads and the tutor settings write as `m35.ts` (NEX-286). No model is called here: starting tutor sessions and
sending messages go through the M11 gateway in a later task.

Visibility is the mock's `m35Access`: tutor managers without a learner record (or with a staff profile) see the tenant;
teachers see the learners enrolled in the spaces they teach; a learner sees their own records. Transcripts stay in the
caller's staff spaces, and a session's messages are readable only when the learner was told so (or it was flagged for
review). Message text is the learner's personal data (V-7): never logged, audited or echoed in errors."""

from dataclasses import dataclass
from datetime import UTC, datetime

from pydantic import ValidationError
from pydantic.alias_generators import to_camel
from sqlalchemy import ColumnElement, exists, false, func, or_, select, true
from sqlalchemy.dialects.postgresql import array, insert
from sqlalchemy.orm import InstrumentedAttribute

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.fieldcrypto import FieldCipher, FieldUnreadable
from nexus.core.pagination import Page, PageQuery
from nexus.core.permissions import Authorized
from nexus.core.school_day import day_at
from nexus.core.vault import key_name
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m11.pipeline import readable_modules, settings_row
from nexus.modules.m13.models import Enrolment, Learner
from nexus.modules.m30.models import CourseModule, CourseSpace
from nexus.modules.m30.service import not_found, page_of
from nexus.modules.m31.models import ContentItem
from nexus.modules.m34.service import require_key
from nexus.modules.m35.models import LearningPath, MasteryRecord, TutorMessage, TutorSession, TutorSettings
from nexus.modules.m35.schemas import (
    LearnerMessageOut,
    LearningPathOut,
    MasteryRecordOut,
    TutorAnswerOut,
    TutorMessageOut,
    TutorSessionOut,
    TutorSettingsIn,
    TutorSettingsOut,
)

MANAGE = "m35.tutor.manage"
MASTERY = "m35.mastery.read"
TRANSCRIPT = "m35.transcript.read"
INVALID = "Invalid tutor settings field"
MESSAGE_TEXT = "tutor_messages.text"
LEARNER_TEXT_MAX = 4000
TUTOR_TEXT_MAX = 8000
SETTINGS_FIELDS = (
    "enabled",
    "mode",
    "audience",
    "sourceContentIds",
    "dailyMessageLimit",
    "transcriptsVisibleToStaff",
)


def _forbidden() -> ApiError:
    return ApiError(403, "forbidden", "Your role does not allow this.")


def _space_year() -> ColumnElement[bool]:
    """An enrolment counts for a space of the same academic year, or for a space without one."""
    return or_(CourseSpace.academic_year_id.is_(None), Enrolment.academic_year_id == CourseSpace.academic_year_id)


def _year_of(space: CourseSpace) -> ColumnElement[bool]:
    return true() if space.academic_year_id is None else Enrolment.academic_year_id == space.academic_year_id


@dataclass(frozen=True)
class Scope:
    """The mock's `m35Access` for one caller."""

    all: bool
    staff_ids: list[str]
    own_ids: list[str]

    def staff_space(self) -> ColumnElement[bool]:
        """Spaces whose transcripts the caller may read: every space for `all`, else the spaces they teach."""
        if self.all:
            return true()
        if not self.staff_ids:
            return false()
        teaching: ColumnElement[bool] = CourseSpace.staff_profile_ids.overlap(
            array(self.staff_ids, type_=CourseSpace.staff_profile_ids.type.item_type)
        )
        return teaching

    def learner(self, column: InstrumentedAttribute[str]) -> ColumnElement[bool]:
        """Learners whose mastery and paths the caller may read: own records, plus their spaces' enrolled learners."""
        if self.all:
            return true()
        own = column.in_(self.own_ids) if self.own_ids else false()
        if not self.staff_ids:
            return own
        taught = exists().where(
            Enrolment.learner_id == column,
            Enrolment.class_group_id == func.any(CourseSpace.class_group_ids),
            _space_year(),
            self.staff_space(),
        )
        return or_(own, taught)

    def space(self) -> ColumnElement[bool]:
        """Spaces a `courseSpaceId` filter may name: staff spaces, plus spaces the caller is actively enrolled in."""
        if not self.own_ids:
            return self.staff_space()
        enrolled = exists().where(
            Enrolment.learner_id.in_(self.own_ids),
            Enrolment.status == "active",
            Enrolment.class_group_id == func.any(CourseSpace.class_group_ids),
            _space_year(),
        )
        return or_(self.staff_space(), enrolled)


async def scope(auth: Authorized) -> Scope:
    db, person = auth.ctx.db, auth.ctx.person_id
    staff = list(
        await db.scalars(select(RoleProfile.id).where(RoleProfile.person_id == person, RoleProfile.kind == "staff"))
    )
    own = list(await db.scalars(select(Learner.id).where(Learner.person_id == person)))
    return Scope(auth.grants.has(MANAGE) and (not own or bool(staff)), staff, own)


async def _check_learner(auth: Authorized, view: Scope, learner_id: str) -> None:
    found = await auth.ctx.db.scalar(select(Learner.id).where(Learner.id == learner_id, view.learner(Learner.id)))
    if found is None:
        raise not_found()


async def _space(auth: Authorized, condition: ColumnElement[bool], space_id: str) -> CourseSpace:
    space = await auth.ctx.db.scalar(select(CourseSpace).where(CourseSpace.id == space_id, condition))
    if space is None:
        raise not_found()
    return space


async def mastery(
    auth: Authorized, page: PageQuery, learner_id: str | None, space_id: str | None
) -> Page[MasteryRecordOut]:
    view = await scope(auth)
    if learner_id is not None:
        await _check_learner(auth, view, learner_id)
    statement = (
        select(MasteryRecord)
        .where(view.learner(MasteryRecord.learner_id))
        .order_by(MasteryRecord.learner_id, MasteryRecord.outcome_id)
    )
    if learner_id is not None:
        statement = statement.where(MasteryRecord.learner_id == learner_id)
    if space_id is not None:
        space = await _space(auth, view.space(), space_id)
        enrolled = exists().where(
            Enrolment.learner_id == MasteryRecord.learner_id,
            Enrolment.class_group_id.in_(space.class_group_ids),
            _year_of(space),
        )
        taught = exists().where(
            CourseModule.course_space_id == space.id,
            MasteryRecord.outcome_id == func.any(CourseModule.outcome_ids),
        )
        statement = statement.where(enrolled, taught)
    return await page_of(auth, statement, MasteryRecordOut, page)


async def learning_paths(auth: Authorized, page: PageQuery, learner_id: str | None) -> Page[LearningPathOut]:
    view = await scope(auth)
    statement = select(LearningPath).where(view.learner(LearningPath.learner_id)).order_by(LearningPath.id)
    if learner_id is not None:
        await _check_learner(auth, view, learner_id)
        statement = statement.where(LearningPath.learner_id == learner_id)
    return await page_of(auth, statement, LearningPathOut, page)


async def settings(auth: Authorized, space_id: str) -> TutorSettingsOut:
    space = await _space(auth, true(), space_id)
    row = await auth.ctx.db.scalar(select(TutorSettings).where(TutorSettings.course_space_id == space.id))
    if row is None:
        raise not_found()
    return TutorSettingsOut.model_validate(row, from_attributes=True)


async def sessions(auth: Authorized, page: PageQuery, space_id: str | None) -> Page[TutorSessionOut]:
    view = await scope(auth)
    staff_spaces = select(CourseSpace.id).where(view.staff_space())
    statement = select(TutorSession).where(TutorSession.course_space_id.in_(staff_spaces)).order_by(TutorSession.id)
    if space_id is not None:
        space = await _space(auth, view.space(), space_id)
        statement = statement.where(TutorSession.course_space_id == space.id)
    return await page_of(auth, statement, TutorSessionOut, page)


def validate_message_text(role: str, value: str) -> str:
    """Enforce the role-based tutor message length limit (4,000 learner / 8,000 tutor) moved out of the DB CHECK."""
    limit = LEARNER_TEXT_MAX if role == "learner" else TUTOR_TEXT_MAX
    if not value.strip() or len(value) > limit:
        raise ValueError("tutor message text is out of range")
    return value


async def _message(row: TutorMessage, cipher: FieldCipher) -> TutorMessageOut:
    schema: type[LearnerMessageOut] | type[TutorAnswerOut] = (
        LearnerMessageOut if row.role == "learner" else TutorAnswerOut
    )
    values = {column: getattr(row, column) for column in schema.model_fields}
    try:
        plain = await cipher.decrypt(key_name(row.tenant_id, "tenant_data"), MESSAGE_TEXT, row.text)
        values["text"] = validate_message_text(row.role, plain)
        return schema.model_validate(values)
    except (FieldUnreadable, ValidationError, ValueError):
        raise ApiError(500, "internal", "Unable to read the tutor message.") from None


async def _sensitive_read(auth: Authorized, session_id: str) -> None:
    event = AuditInput(
        action="m35.tutorMessage.sensitiveRead",
        actor_kind="user",
        actor_id=auth.ctx.user_id,
        target_type="tutorSession",
        target_id=session_id,
        changes=(),
    )
    await record_audit(auth.ctx.db, auth.ctx.tenant, event)


async def messages(auth: Authorized, session_id: str, page: PageQuery, cipher: FieldCipher) -> Page[TutorMessageOut]:
    view = await scope(auth)
    db = auth.ctx.db
    staff_spaces = select(CourseSpace.id).where(view.staff_space())
    session = await db.scalar(
        select(TutorSession).where(TutorSession.id == session_id, TutorSession.course_space_id.in_(staff_spaces))
    )
    if session is None:
        raise not_found()
    # The visibility the learner was shown when the session started; a flagged exchange is the named exception.
    if not (session.transcripts_visible_to_staff or session.flagged_for_review):
        raise _forbidden()
    statement = (
        select(TutorMessage)
        .where(TutorMessage.session_id == session.id)
        .order_by(TutorMessage.created_at, TutorMessage.id)
    )
    total = await db.scalar(select(func.count()).select_from(statement.order_by(None).subquery())) or 0
    rows = list((await db.scalars(statement.limit(page.page_size).offset(page.offset))).all())
    items = [await _message(row, cipher) for row in rows]
    if items:
        await _sensitive_read(auth, session.id)
    return Page[TutorMessageOut].of(items, int(total), page)


def parse(body: bytes) -> TutorSettingsIn:
    """`422` with field paths only (never the submitted values), as the mock (`issue.path.join(".") || "body"`)."""
    try:
        return TutorSettingsIn.model_validate_json(body or b"null")
    except ValidationError as exc:
        paths: list[str] = []
        for issue in exc.errors(include_input=False):
            loc = issue["loc"]
            if issue["type"] in {"extra_forbidden", "json_invalid", "model_type", "model_attributes_type"} or not loc:
                paths.append("body")
            else:
                paths.append(".".join(to_camel(part) if isinstance(part, str) else str(part) for part in loc))
        details = [ApiErrorDetail(path=path, message=INVALID) for path in paths]
        raise ApiError(422, "invalid_request", "The request is not valid.", details) from None


async def _active_staff(auth: Authorized) -> str:
    """The caller's active staff profile today, else `403` (the mock's `activeStaffProfile`)."""
    today = day_at(RoleProfile.institution_id)
    profile = await auth.ctx.db.scalar(
        select(RoleProfile.id)
        .where(
            RoleProfile.person_id == auth.ctx.person_id,
            RoleProfile.kind == "staff",
            RoleProfile.status == "active",
            RoleProfile.effective_from <= today,
            or_(RoleProfile.effective_to.is_(None), RoleProfile.effective_to >= today),
        )
        .order_by(RoleProfile.id)
        .limit(1)
    )
    if profile is None:
        raise _forbidden()
    return profile


async def _tutor_ai_on(auth: Authorized) -> bool:
    """The tenant AI switch is on and M35 is switched on, entitled and not blocked (D14)."""
    try:
        row = await settings_row(auth.ctx.db)
    except ApiError:
        return False
    return bool(row["enabled"]) and "M35" in await readable_modules(auth.ctx.db, row)


async def _unpublished(auth: Authorized, ids: list[str]) -> list[ApiErrorDetail]:
    published = set(
        await auth.ctx.db.scalars(
            select(ContentItem.id).where(ContentItem.id.in_(ids), ContentItem.status == "published")
        )
    )
    return [
        ApiErrorDetail(path=f"sourceContentIds.{index}", message=INVALID)
        for index, content_id in enumerate(ids)
        if content_id not in published
    ]


async def save_settings(auth: Authorized, space_id: str, key: str | None, body: bytes) -> TutorSettingsOut:
    """`saveTutorSettings`: one settings row per space, upserted under a row lock; the saver's replay of the same key
    returns the stored row (after the 24 h key window too)."""
    key = require_key(key)
    db = auth.ctx.db
    space = await _space(auth, true(), space_id)
    staff_id = await _active_staff(auth)
    current = await db.scalar(select(TutorSettings).where(TutorSettings.course_space_id == space.id).with_for_update())
    if current is not None and current.request_key == key and current.updated_by_staff_profile_id == staff_id:
        return TutorSettingsOut.model_validate(current, from_attributes=True)
    data = parse(body)
    if data.enabled and not await _tutor_ai_on(auth):
        raise ApiError(409, "conflict", "AI is switched off for this module.")
    if data.source_content_ids and (invalid := await _unpublished(auth, data.source_content_ids)):
        raise ApiError(422, "invalid_request", "The request is not valid.", invalid)
    values = {
        "enabled": data.enabled,
        "mode": data.mode,
        "audience": data.audience,
        "source_content_ids": data.source_content_ids,
        "daily_message_limit": data.daily_message_limit,
        "transcripts_visible_to_staff": data.transcripts_visible_to_staff,
        "updated_by_staff_profile_id": staff_id,
        "updated_at": datetime.now(UTC),
        "request_key": key,
    }
    statement = (
        insert(TutorSettings)
        .values(tenant_id=auth.ctx.tenant.tenant_id, course_space_id=space.id, **values)
        .on_conflict_do_update(constraint="pk_tutor_settings", set_=values)
        .returning(TutorSettings)
    )
    saved = (await db.execute(statement, execution_options={"populate_existing": True})).scalar_one()
    event = AuditInput(
        action="m35.tutor.settings.saved",
        actor_kind="user",
        actor_id=auth.ctx.user_id,
        target_type="courseSpace",
        target_id=space.id,
        changes=changes(*SETTINGS_FIELDS),
    )
    await record_audit(db, auth.ctx.tenant, event)
    return TutorSettingsOut.model_validate(saved, from_attributes=True)
