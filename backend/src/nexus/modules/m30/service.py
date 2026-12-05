"""M30 course reads and discussion replies (visibility, order of checks and errors as `m30.ts`). The caller owns the
transaction; same-key replays inside 24 h are answered by the guard (`core/idempotency.py`), later ones by the post's
stored `client_id`."""

from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

from pydantic import ValidationError
from pydantic.alias_generators import to_camel
from sqlalchemy import ColumnElement, Select, and_, exists, false, func, or_, select, true
from sqlalchemy.dialects.postgresql import array

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.fieldcrypto import FieldCipher, FieldUnreadable
from nexus.core.ids import new_id
from nexus.core.pagination import Page, PageQuery
from nexus.core.permissions import Authorized
from nexus.core.schemas import Contract
from nexus.core.vault import KeyDestroyed, key_name
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m13.models import Enrolment, Learner
from nexus.modules.m30.models import CourseItem, CourseModule, CourseProgress, CourseSpace, DiscussionPost
from nexus.modules.m30.models import DiscussionThread as Thread
from nexus.modules.m30.schemas import (
    CourseItemOut,
    CourseModuleOut,
    CourseProgressOut,
    CourseSpaceOut,
    DiscussionPostIn,
    DiscussionPostOut,
    DiscussionThreadOut,
)

READ = "m30.course.read"
MANAGE = "m30.course.manage"
MODERATE = "m30.discussion.moderate"
POST_BODY = "discussion_posts.body"


def not_found() -> ApiError:
    return ApiError(404, "not_found", "Not found.")


@dataclass(frozen=True)
class Access:
    """The mock's `courseAccess`: managers see every space; others published spaces they teach or are enrolled in."""

    manage: bool
    staff_ids: list[str]
    learner_ids: list[str]

    def teaches(self, space: CourseSpace) -> bool:
        return any(profile in self.staff_ids for profile in space.staff_profile_ids)

    def reads_class(self, space: CourseSpace | None) -> bool:
        return (self.manage and not self.learner_ids) or (space is not None and self.teaches(space))

    def visible(self) -> ColumnElement[bool]:
        if self.manage:
            return true()
        teaching = (
            CourseSpace.staff_profile_ids.overlap(
                array(self.staff_ids, type_=CourseSpace.staff_profile_ids.type.item_type)
            )
            if self.staff_ids
            else false()
        )
        enrolled = (
            exists().where(
                Enrolment.learner_id.in_(self.learner_ids),
                Enrolment.class_group_id == func.any(CourseSpace.class_group_ids),
                or_(CourseSpace.academic_year_id.is_(None), Enrolment.academic_year_id == CourseSpace.academic_year_id),
            )
            if self.learner_ids
            else false()
        )
        return and_(CourseSpace.status == "published", or_(teaching, enrolled))


async def access(auth: Authorized, manage: str = MANAGE) -> Access:
    db, person = auth.ctx.db, auth.ctx.person_id
    staff = await db.scalars(select(RoleProfile.id).where(RoleProfile.person_id == person, RoleProfile.kind == "staff"))
    learners = await db.scalars(select(Learner.id).where(Learner.person_id == person))
    return Access(auth.grants.has(manage), list(staff), list(learners))


async def space_by_id(auth: Authorized, view: Access, space_id: str) -> CourseSpace:
    """`404` for an unknown, foreign (RLS) or inaccessible space."""
    space = await auth.ctx.db.scalar(select(CourseSpace).where(CourseSpace.id == space_id, view.visible()))
    if space is None:
        raise not_found()
    return space


async def page_of[Row, Out: Contract](
    auth: Authorized, statement: Select[Row], schema: type[Out], page: PageQuery
) -> Page[Out]:
    db = auth.ctx.db
    total = (await db.execute(select(func.count()).select_from(statement.order_by(None).subquery()))).scalar_one()
    rows = await db.scalars(statement.limit(page.page_size).offset(page.offset))
    return Page.of([schema.model_validate(row, from_attributes=True) for row in rows], total, page)


async def spaces(auth: Authorized, page: PageQuery) -> Page[CourseSpaceOut]:
    view = await access(auth)
    statement = select(CourseSpace).where(view.visible()).order_by(CourseSpace.id)
    return await page_of(auth, statement, CourseSpaceOut, page)


async def space(auth: Authorized, space_id: str) -> CourseSpaceOut:
    found = await space_by_id(auth, await access(auth), space_id)
    return CourseSpaceOut.model_validate(found, from_attributes=True)


async def modules(auth: Authorized, space_id: str, page: PageQuery) -> Page[CourseModuleOut]:
    found = await space_by_id(auth, await access(auth), space_id)
    statement = (
        select(CourseModule)
        .where(CourseModule.course_space_id == found.id)
        .order_by(CourseModule.order, CourseModule.id)
    )
    return await page_of(auth, statement, CourseModuleOut, page)


def _items(space_id: str, manage: bool) -> Select[CourseItem]:
    statement = (
        select(CourseItem)
        .join(CourseModule, CourseModule.id == CourseItem.module_id)
        .where(CourseModule.course_space_id == space_id)
    )
    return statement if manage else statement.where(CourseItem.published)


async def items(auth: Authorized, space_id: str, page: PageQuery) -> Page[CourseItemOut]:
    view = await access(auth)
    found = await space_by_id(auth, view, space_id)
    statement = _items(found.id, view.manage).order_by(CourseModule.order, CourseItem.order, CourseItem.id)
    return await page_of(auth, statement, CourseItemOut, page)


async def progress(auth: Authorized, space_id: str, page: PageQuery) -> Page[CourseProgressOut]:
    """Managers and the space's teachers see every learner; others their own rows. Non-managers never see the ids of
    unpublished items."""
    view = await access(auth)
    found = await space_by_id(auth, view, space_id)
    statement = select(CourseProgress).where(CourseProgress.course_space_id == found.id)
    if not (view.manage or view.teaches(found)):
        statement = statement.where(CourseProgress.learner_id.in_(view.learner_ids))
    result = await page_of(auth, statement.order_by(CourseProgress.learner_id), CourseProgressOut, page)
    if view.manage:
        return result
    visible = set(await auth.ctx.db.scalars(_items(found.id, False).with_only_columns(CourseItem.id)))
    rows = [
        row.model_copy(update={"completed_item_ids": [i for i in row.completed_item_ids if i in visible]})
        for row in result.items
    ]
    return result.model_copy(update={"items": rows})


async def threads(auth: Authorized, space_id: str, page: PageQuery) -> Page[DiscussionThreadOut]:
    found = await space_by_id(auth, await access(auth), space_id)
    statement = select(Thread).where(Thread.course_space_id == found.id).order_by(Thread.id)
    return await page_of(auth, statement, DiscussionThreadOut, page)


async def _thread(auth: Authorized, view: Access, thread_id: str, lock: bool = False) -> tuple[Thread, CourseSpace]:
    statement = select(Thread).where(Thread.id == thread_id)
    thread = await auth.ctx.db.scalar(statement.with_for_update() if lock else statement)
    if thread is None:
        raise not_found()
    return thread, await space_by_id(auth, view, thread.course_space_id)


def _shown(auth: Authorized) -> ColumnElement[bool]:
    return true() if auth.grants.has(MODERATE) else DiscussionPost.hidden.is_(False)


async def _unseal_post(row: DiscussionPost, cipher: FieldCipher) -> DiscussionPostOut:
    values = {column: getattr(row, column) for column in DiscussionPostOut.model_fields}
    try:
        values["body"] = await cipher.decrypt(key_name(row.tenant_id, "tenant_data"), POST_BODY, row.body)
        return DiscussionPostOut.model_validate(values)
    except (FieldUnreadable, ValidationError):
        raise ApiError(500, "internal", "Unable to read the discussion post.") from None


async def _seal_body(auth: Authorized, cipher: FieldCipher, body: str) -> str:
    try:
        return await cipher.encrypt(key_name(auth.ctx.tenant.tenant_id, "tenant_data"), POST_BODY, body)
    except KeyDestroyed:
        raise ApiError(500, "internal", "Unable to store the discussion post.") from None


async def posts(auth: Authorized, thread_id: str, page: PageQuery, cipher: FieldCipher) -> Page[DiscussionPostOut]:
    thread, _ = await _thread(auth, await access(auth), thread_id)
    statement = (
        select(DiscussionPost)
        .where(DiscussionPost.thread_id == thread.id, _shown(auth))
        .order_by(DiscussionPost.created_at, DiscussionPost.id)
    )
    db = auth.ctx.db
    total = (await db.execute(select(func.count()).select_from(statement.order_by(None).subquery()))).scalar_one()
    rows = list((await db.scalars(statement.limit(page.page_size).offset(page.offset))).all())
    return Page.of([await _unseal_post(row, cipher) for row in rows], int(total), page)


async def author_profile(auth: Authorized, space: CourseSpace) -> str:
    """The mock's order: a profile teaching the space, any staff profile, a learner profile, any other; else `403`."""
    rows = list(
        await auth.ctx.db.execute(
            select(RoleProfile.id, RoleProfile.kind)
            .where(RoleProfile.person_id == auth.ctx.person_id, RoleProfile.status == "active")
            .order_by(RoleProfile.id)
        )
    )

    def rank(row: Any) -> int:
        pid, kind = row
        if kind == "staff":
            return 0 if pid in space.staff_profile_ids else 1
        return 2 if kind == "learner" else 3

    if rows:
        return str(min(rows, key=rank)[0])
    raise ApiError(403, "forbidden", "You do not have permission for this action.")


def parse(body: bytes) -> DiscussionPostIn:
    """`400` with the first key of each issue (unknown keys and bad JSON → `""`), as the mock."""
    try:
        return DiscussionPostIn.model_validate_json(body or b"null")
    except ValidationError as exc:
        paths = [
            "" if issue["type"] == "extra_forbidden" or not issue["loc"] else to_camel(str(issue["loc"][0]))
            for issue in exc.errors(include_input=False)
        ]
        details = [ApiErrorDetail(path=path, message="Invalid discussion post field") for path in paths]
        raise ApiError(400, "invalid_request", "The request is not valid.", details) from None


async def create_post(
    auth: Authorized, thread_id: str, key: str | None, body: bytes, cipher: FieldCipher
) -> DiscussionPostOut:
    db = auth.ctx.db
    thread, found = await _thread(auth, await access(auth), thread_id, lock=True)
    author = await author_profile(auth, found)
    if key is not None:
        saved = await db.scalar(
            select(DiscussionPost).where(
                DiscussionPost.author_profile_id == author,
                DiscussionPost.client_id == key,
                DiscussionPost.thread_id == thread.id,
            )
        )
        if saved is not None:
            return await _unseal_post(saved, cipher)
    if thread.locked:
        raise ApiError(
            409, "conflict", "The thread is locked.", [ApiErrorDetail(path="locked", message="Thread is locked")]
        )
    data = parse(body)
    if data.parent_post_id is not None:
        parent = await db.scalar(
            select(DiscussionPost.id).where(
                DiscussionPost.id == data.parent_post_id, DiscussionPost.thread_id == thread.id, _shown(auth)
            )
        )
        if parent is None:
            raise ApiError(
                400,
                "invalid_request",
                "The request is not valid.",
                [ApiErrorDetail(path="parentPostId", message="Invalid parent post")],
            )
    now = datetime.now(UTC)
    row = DiscussionPost(
        id=new_id("dpo"),
        tenant_id=auth.ctx.tenant.tenant_id,
        thread_id=thread.id,
        parent_post_id=data.parent_post_id,
        author_profile_id=author,
        body=await _seal_body(auth, cipher, data.body),
        hidden=False,
        hidden_by_profile_id=None,
        created_at=now,
        edited_at=None,
        client_id=key,
    )
    db.add(row)
    thread.post_count += 1
    thread.last_post_at = now
    await db.flush()
    await record_audit(
        db,
        auth.ctx.tenant,
        AuditInput(
            action="m30.discussionPost.created",
            actor_kind="user",
            actor_id=auth.ctx.user_id,
            target_type="discussionPost",
            target_id=row.id,
            changes=changes("parentPostId", "body", sensitive=["body"]),
        ),
    )
    return await _unseal_post(row, cipher)
