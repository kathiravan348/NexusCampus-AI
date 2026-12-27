"""M33 question bank and online test reads (visibility, masking and errors as `m33.ts`, NEX-284, NEX-304)."""

from pydantic import ValidationError
from sqlalchemy import ColumnElement, and_, false, func, or_, select, true

from nexus.core.errors import ApiError
from nexus.core.fieldcrypto import FieldCipher, FieldUnreadable
from nexus.core.pagination import Page, PageQuery
from nexus.core.permissions import Authorized
from nexus.core.vault import KeyDestroyed, key_name
from nexus.modules.m13.models import Learner
from nexus.modules.m30.access import Access
from nexus.modules.m30.access import access as space_access
from nexus.modules.m30.models import CourseSpace
from nexus.modules.m30.service import not_found, page_of, space_by_id
from nexus.modules.m33.models import (
    ItemStatistic,
    OnlineTest,
    QuestionBank,
    QuestionItem,
    TestAttempt,
    TestResponse,
)
from nexus.modules.m33.schemas import (
    ItemStatisticOut,
    OnlineTestOut,
    QuestionBankOut,
    QuestionItemOut,
    TestAttemptOut,
    TestResponseOut,
)

READ = "m33.test.read"
MANAGE = "m33.test.manage"
BANK = "m33.bank.manage"
TEXT_ANSWER = "test_responses.text_answer"


def _forbidden() -> ApiError:
    return ApiError(403, "forbidden", "Your role does not allow this.")


def results_visible(test: OnlineTest) -> bool:
    return test.show_results == "immediately" or (test.show_results == "after_close" and test.status == "closed")


def results_released(test: OnlineTest, attempt: TestAttempt | TestAttemptOut) -> bool:
    return results_visible(test) or attempt.status == "released"


def learner_attempt(row: TestAttempt | TestAttemptOut, test: OnlineTest) -> TestAttemptOut:
    out = row if isinstance(row, TestAttemptOut) else TestAttemptOut.model_validate(row, from_attributes=True)
    if results_released(test, out) or out.score_points is None:
        return out
    return out.model_copy(
        update={
            "status": "submitted" if out.status == "marked" else out.status,
            "score_points": None,
        }
    )


async def _require_bank_access(auth: Authorized) -> None:
    if not auth.grants.has(BANK):
        raise _forbidden()
    learner = await auth.ctx.db.scalar(select(Learner.id).where(Learner.person_id == auth.ctx.person_id).limit(1))
    if learner is not None:
        raise _forbidden()


def _visible_test(view: Access) -> ColumnElement[bool]:
    without_space = and_(OnlineTest.course_space_id.is_(None), true() if view.wide else false())
    # A test without a space joins to nothing, and a condition on nothing is not true.
    return or_(without_space, view.managed, and_(OnlineTest.status != "draft", view.visible()))


async def _test(auth: Authorized, view: Access, test_id: str) -> tuple[OnlineTest, CourseSpace | None]:
    row = (
        await auth.ctx.db.execute(
            select(OnlineTest, CourseSpace)
            .outerjoin(CourseSpace, CourseSpace.id == OnlineTest.course_space_id)
            .where(OnlineTest.id == test_id, _visible_test(view))
        )
    ).first()
    if row is None:
        raise not_found()
    return row[0], row[1]


async def question_banks(auth: Authorized, page: PageQuery) -> Page[QuestionBankOut]:
    await _require_bank_access(auth)
    return await page_of(auth, select(QuestionBank).order_by(QuestionBank.id), QuestionBankOut, page)


async def question_items(auth: Authorized, page: PageQuery, bank_id: str | None) -> Page[QuestionItemOut]:
    await _require_bank_access(auth)
    if bank_id is not None:
        found = await auth.ctx.db.scalar(select(QuestionBank.id).where(QuestionBank.id == bank_id))
        if found is None:
            raise not_found()
    stmt = select(QuestionItem).order_by(QuestionItem.id)
    if bank_id is not None:
        stmt = stmt.where(QuestionItem.bank_id == bank_id)
    return await page_of(auth, stmt, QuestionItemOut, page)


async def online_tests(auth: Authorized, page: PageQuery, course_space_id: str | None) -> Page[OnlineTestOut]:
    view = await space_access(auth, MANAGE)
    if course_space_id is not None:
        await space_by_id(auth, view, course_space_id)
    stmt = (
        select(OnlineTest)
        .outerjoin(CourseSpace, CourseSpace.id == OnlineTest.course_space_id)
        .where(_visible_test(view))
        .order_by(OnlineTest.id)
    )
    if course_space_id is not None:
        stmt = stmt.where(OnlineTest.course_space_id == course_space_id)
    return await page_of(auth, stmt, OnlineTestOut, page)


async def online_test(auth: Authorized, test_id: str) -> OnlineTestOut:
    found, _ = await _test(auth, await space_access(auth, MANAGE), test_id)
    return OnlineTestOut.model_validate(found, from_attributes=True)


async def attempts(auth: Authorized, test_id: str, page: PageQuery) -> Page[TestAttemptOut]:
    view = await space_access(auth, MANAGE)
    found, space = await _test(auth, view, test_id)
    staff = await view.reads_class(auth, space)
    stmt = select(TestAttempt).where(TestAttempt.test_id == found.id).order_by(TestAttempt.id)
    if not staff:
        stmt = stmt.where(TestAttempt.learner_id.in_(view.learner_ids) if view.learner_ids else false())
    result = await page_of(auth, stmt, TestAttemptOut, page)
    if staff:
        return result
    return result.model_copy(update={"items": [learner_attempt(item, found) for item in result.items]})


async def seal_text_answer(tenant_id: str, value: str | None, cipher: FieldCipher) -> str | None:
    if value is None:
        return None
    try:
        return await cipher.encrypt(key_name(tenant_id, "tenant_data"), TEXT_ANSWER, value)
    except KeyDestroyed:
        raise ApiError(500, "internal", "Unable to store the test response.") from None


async def read_text_answer(row: TestResponse, cipher: FieldCipher) -> str | None:
    if row.text_answer is None:
        return None
    try:
        return await cipher.decrypt(key_name(row.tenant_id, "tenant_data"), TEXT_ANSWER, row.text_answer)
    except FieldUnreadable:
        raise ApiError(500, "internal", "Unable to read the test response.") from None


async def response_view(row: TestResponse, cipher: FieldCipher) -> TestResponseOut:
    values = {field: getattr(row, field) for field in TestResponseOut.model_fields}
    values["text_answer"] = await read_text_answer(row, cipher)
    try:
        return TestResponseOut.model_validate(values)
    except ValidationError:
        raise ApiError(500, "internal", "Unable to read the test response.") from None


async def responses(auth: Authorized, attempt_id: str, page: PageQuery, cipher: FieldCipher) -> Page[TestResponseOut]:
    view = await space_access(auth, MANAGE)
    row = (
        await auth.ctx.db.execute(
            select(TestAttempt, OnlineTest, CourseSpace)
            .join(OnlineTest, OnlineTest.id == TestAttempt.test_id)
            .outerjoin(CourseSpace, CourseSpace.id == OnlineTest.course_space_id)
            .where(TestAttempt.id == attempt_id, _visible_test(view))
        )
    ).first()
    if row is None:
        raise not_found()
    attempt, test, space = row[0], row[1], row[2]
    staff = await view.reads_class(auth, space)
    if not staff and attempt.learner_id not in view.learner_ids:
        raise not_found()
    db = auth.ctx.db
    stmt = select(TestResponse).where(TestResponse.attempt_id == attempt.id)
    total = (await db.execute(select(func.count()).select_from(stmt.subquery()))).scalar_one()
    rows = await db.scalars(stmt.order_by(TestResponse.id).limit(page.page_size).offset(page.offset))
    items = [await response_view(row, cipher) for row in rows]
    if staff or results_released(test, attempt):
        return Page.of(items, total, page)
    masked = [
        item.model_copy(update={"auto_score": None, "manual_score": None, "marked_by_staff_profile_id": None})
        for item in items
    ]
    return Page.of(masked, total, page)


async def item_statistics(auth: Authorized, test_id: str, page: PageQuery) -> Page[ItemStatisticOut]:
    if not auth.grants.has(MANAGE):
        raise _forbidden()
    found, _ = await _test(auth, await space_access(auth, MANAGE), test_id)
    stmt = select(ItemStatistic).where(ItemStatistic.test_id == found.id).order_by(ItemStatistic.item_id)
    return await page_of(auth, stmt, ItemStatisticOut, page)
