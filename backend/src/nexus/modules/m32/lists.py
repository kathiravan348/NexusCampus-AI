"""The list of assignments and the courses it is about (NEX-917)."""

from typing import Any

from sqlalchemy import and_, case, func, select

from nexus.core.pagination import Page, PageQuery
from nexus.core.permissions import Authorized
from nexus.modules.m30.access import access
from nexus.modules.m30.models import CourseSpace
from nexus.modules.m30.service import page_of, space_by_id
from nexus.modules.m32.models import Assignment
from nexus.modules.m32.schemas import AssignmentCourseOut, AssignmentOut
from nexus.modules.m32.service import MANAGE, visible_assignment


async def assignment_page(
    auth: Authorized, page: PageQuery, course_space_id: str | None, status: str | None, mine: bool
) -> Page[AssignmentOut]:
    """Work still open comes first, what is due next on top; then the rest, the latest first. `mine`: courses the
    caller teaches."""
    view = await access(auth, MANAGE)
    query = (
        select(Assignment)
        .join(CourseSpace, CourseSpace.id == Assignment.course_space_id)
        .where(visible_assignment(view))
    )
    if course_space_id is not None:
        await space_by_id(auth, view, course_space_id)
        query = query.where(Assignment.course_space_id == course_space_id)
    if status is not None:
        query = query.where(Assignment.status == status)
    if mine:
        query = query.where(CourseSpace.staff_profile_ids.overlap(view.staff_ids))
    ahead = and_(Assignment.status == "published", Assignment.due_at >= func.now())
    order: list[Any] = [ahead.desc(), case((ahead, Assignment.due_at)).asc(), Assignment.due_at.desc(), Assignment.id]
    return await page_of(auth, query.order_by(*order), AssignmentOut, page)


async def course_page(auth: Authorized, page: PageQuery) -> Page[AssignmentCourseOut]:
    """Names of the courses whose assignments the caller sees. Who marks the homework of a class need not have the
    right to open each of its courses, but has to know which one a piece of homework belongs to."""
    view = await access(auth, MANAGE)
    visible = view.visible()
    total = await auth.ctx.db.scalar(select(func.count()).select_from(CourseSpace).where(visible))
    rows = await auth.ctx.db.scalars(
        select(CourseSpace)
        .where(visible)
        .order_by(CourseSpace.title, CourseSpace.id)
        .limit(page.page_size)
        .offset(page.offset)
    )
    items = [AssignmentCourseOut(id=row.id, title=row.title, taught=view.teaches(row)) for row in rows]
    return Page.of(items, total or 0, page)
