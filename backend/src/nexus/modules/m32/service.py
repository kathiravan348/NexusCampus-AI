"""M32 assignment reads and learner submission writes (visibility, order of checks, replay and errors as `m32.ts`,
NEX-283). The caller owns the transaction; `Idempotency-Key` replays inside 24 h are answered by `core/idempotency.py`,
later ones by the submission's stored `client_id`."""

from datetime import UTC, datetime

from pydantic import ValidationError
from sqlalchemy import ColumnElement, Select, and_, false, func, or_, select, true
from sqlalchemy import text as sa_text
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
from nexus.modules.m30.access import Access
from nexus.modules.m30.access import access as space_access
from nexus.modules.m30.models import CourseSpace
from nexus.modules.m30.service import not_found, page_of, space_by_id
from nexus.modules.m32.models import (
    AiMarkingSuggestion,
    Assignment,
    AssignmentSubmission,
    OriginalitySignal,
    PeerReview,
    SubmissionFeedback,
)
from nexus.modules.m32.schemas import (
    AiMarkingSuggestionOut,
    AssignmentOut,
    AssignmentSubmissionOut,
    OriginalitySignalOut,
    PeerReviewOut,
    SubmissionFeedbackOut,
    parse_submission,
)

READ = "m32.assignment.read"
MANAGE = "m32.assignment.manage"
MARK = "m32.submission.mark"
SUBMISSION_TEXT = "assignment_submissions.text"
FEEDBACK_COMMENT = "submission_feedback.comment"
PEER_COMMENT = "peer_reviews.comment"


def _visible_assignment(view: Access) -> ColumnElement[bool]:
    status_ok = or_(view.managed, Assignment.status.in_(("published", "closed")))
    return and_(view.visible(), status_ok)


def _is_author(row: AssignmentSubmission, learner_ids: list[str]) -> bool:
    return row.learner_id in learner_ids or any(lid in learner_ids for lid in row.group_learner_ids)


def _is_author_sql(learner_ids: list[str]) -> ColumnElement[bool]:
    if not learner_ids:
        return false()
    return or_(
        AssignmentSubmission.learner_id.in_(learner_ids),
        AssignmentSubmission.group_learner_ids.overlap(
            array(learner_ids, type_=AssignmentSubmission.group_learner_ids.type.item_type)
        ),
    )


def _require_mark(auth: Authorized) -> None:
    if not auth.grants.has(MARK):
        raise ApiError(403, "forbidden", "Your role does not allow this.")


async def _unseal[Out: Contract](out: type[Out], row: object, cipher: FieldCipher, field: str) -> Out:
    values = {column: getattr(row, column) for column in out.model_fields}
    column = field.split(".")[1]
    try:
        if values[column] is not None:
            values[column] = await cipher.decrypt(key_name(values["tenant_id"], "tenant_data"), field, values[column])
        return out.model_validate(values)
    except (FieldUnreadable, ValidationError):
        raise ApiError(500, "internal", "Unable to read the assignment record.") from None


async def _sealed_page[Row, Out: Contract](
    auth: Authorized, statement: Select[Row], out: type[Out], page: PageQuery, cipher: FieldCipher, field: str
) -> Page[Out]:
    db = auth.ctx.db
    total = (await db.execute(select(func.count()).select_from(statement.order_by(None).subquery()))).scalar_one()
    rows = list((await db.scalars(statement.limit(page.page_size).offset(page.offset))).all())
    return Page.of([await _unseal(out, row, cipher, field) for row in rows], int(total), page)


async def _seal_text(auth: Authorized, cipher: FieldCipher, value: str | None) -> str | None:
    if value is None:
        return None
    try:
        return await cipher.encrypt(key_name(auth.ctx.tenant.tenant_id, "tenant_data"), SUBMISSION_TEXT, value)
    except KeyDestroyed:
        raise ApiError(500, "internal", "Unable to store the assignment submission.") from None


async def _assignment(auth: Authorized, view: Access, assignment_id: str) -> tuple[Assignment, CourseSpace]:
    row = (
        await auth.ctx.db.execute(
            select(Assignment, CourseSpace)
            .join(CourseSpace, CourseSpace.id == Assignment.course_space_id)
            .where(Assignment.id == assignment_id, _visible_assignment(view))
        )
    ).first()
    if row is None:
        raise not_found()
    return row[0], row[1]


async def _submission_access(auth: Authorized, submission_id: str) -> tuple[AssignmentSubmission, bool, bool]:
    view = await space_access(auth, MANAGE)
    row = (
        await auth.ctx.db.execute(
            select(AssignmentSubmission, CourseSpace)
            .join(Assignment, Assignment.id == AssignmentSubmission.assignment_id)
            .join(CourseSpace, CourseSpace.id == Assignment.course_space_id)
            .where(AssignmentSubmission.id == submission_id, _visible_assignment(view))
        )
    ).first()
    if row is None:
        raise not_found()
    submission, space = row[0], row[1]
    staff = await view.reads_class(auth, space)
    author = _is_author(submission, view.learner_ids)
    if not staff and not author:
        raise not_found()
    return submission, staff, author


async def assignments(auth: Authorized, page: PageQuery, course_space_id: str | None) -> Page[AssignmentOut]:
    view = await space_access(auth, MANAGE)
    if course_space_id is not None:
        await space_by_id(auth, view, course_space_id)
    stmt = (
        select(Assignment)
        .join(CourseSpace, CourseSpace.id == Assignment.course_space_id)
        .where(_visible_assignment(view))
        .order_by(Assignment.id)
    )
    if course_space_id is not None:
        stmt = stmt.where(Assignment.course_space_id == course_space_id)
    return await page_of(auth, stmt, AssignmentOut, page)


async def assignment(auth: Authorized, assignment_id: str) -> AssignmentOut:
    found, _ = await _assignment(auth, await space_access(auth, MANAGE), assignment_id)
    return AssignmentOut.model_validate(found, from_attributes=True)


async def submissions(
    auth: Authorized, assignment_id: str, page: PageQuery, author: str | None, cipher: FieldCipher
) -> Page[AssignmentSubmissionOut]:
    view = await space_access(auth, MANAGE)
    found, space = await _assignment(auth, view, assignment_id)
    staff = await view.reads_class(auth, space)
    stmt = (
        select(AssignmentSubmission)
        .where(AssignmentSubmission.assignment_id == found.id)
        .order_by(AssignmentSubmission.id)
    )
    if not staff:
        stmt = stmt.where(_is_author_sql(view.learner_ids))
    if author == "self":
        stmt = stmt.where(AssignmentSubmission.learner_id.in_(view.learner_ids) if view.learner_ids else false())
    return await _sealed_page(auth, stmt, AssignmentSubmissionOut, page, cipher, SUBMISSION_TEXT)


async def feedback(
    auth: Authorized, submission_id: str, page: PageQuery, cipher: FieldCipher
) -> Page[SubmissionFeedbackOut]:
    submission, staff, _ = await _submission_access(auth, submission_id)
    stmt = (
        select(SubmissionFeedback)
        .where(SubmissionFeedback.submission_id == submission.id)
        .order_by(SubmissionFeedback.id)
    )
    if not staff:
        stmt = stmt.where(SubmissionFeedback.released_at.is_not(None))
    return await _sealed_page(auth, stmt, SubmissionFeedbackOut, page, cipher, FEEDBACK_COMMENT)


async def peer_reviews(
    auth: Authorized, submission_id: str, page: PageQuery, cipher: FieldCipher
) -> Page[PeerReviewOut]:
    submission, _, author = await _submission_access(auth, submission_id)
    stmt = (
        select(PeerReview)
        .where(PeerReview.submission_id == submission.id, PeerReview.assignment_id == submission.assignment_id)
        .order_by(PeerReview.id)
    )
    result = await _sealed_page(auth, stmt, PeerReviewOut, page, cipher, PEER_COMMENT)
    if not author:
        return result
    redacted = [row.model_copy(update={"reviewer_learner_id": None}) if row.anonymous else row for row in result.items]
    return result.model_copy(update={"items": redacted})


async def originality(auth: Authorized, submission_id: str, page: PageQuery) -> Page[OriginalitySignalOut]:
    _require_mark(auth)
    submission, _, _ = await _submission_access(auth, submission_id)
    stmt = (
        select(OriginalitySignal).where(OriginalitySignal.submission_id == submission.id).order_by(OriginalitySignal.id)
    )
    return await page_of(auth, stmt, OriginalitySignalOut, page)


async def ai_suggestions(auth: Authorized, submission_id: str, page: PageQuery) -> Page[AiMarkingSuggestionOut]:
    _require_mark(auth)
    submission, _, _ = await _submission_access(auth, submission_id)
    stmt = (
        select(AiMarkingSuggestion)
        .where(AiMarkingSuggestion.submission_id == submission.id)
        .order_by(AiMarkingSuggestion.id)
    )
    return await page_of(auth, stmt, AiMarkingSuggestionOut, page)


async def save_submission(
    auth: Authorized, assignment_id: str, body: bytes, cipher: FieldCipher
) -> AssignmentSubmissionOut:
    db, person = auth.ctx.db, auth.ctx.person_id
    staff_q = select(RoleProfile.id).where(RoleProfile.person_id == person, RoleProfile.kind == "staff").limit(1)
    if await db.scalar(staff_q) is not None:
        raise not_found()
    found = (
        await db.execute(
            select(Assignment, CourseSpace)
            .join(CourseSpace, CourseSpace.id == Assignment.course_space_id)
            .where(Assignment.id == assignment_id, CourseSpace.status == "published")
        )
    ).first()
    if found is None:
        raise not_found()
    target, space = found[0], found[1]
    learner_id = await db.scalar(
        select(Enrolment.learner_id)
        .join(Learner, Learner.id == Enrolment.learner_id)
        .where(
            Learner.person_id == person,
            Enrolment.status == "active",
            Enrolment.class_group_id.is_not(None),
            Enrolment.class_group_id.in_(space.class_group_ids) if space.class_group_ids else false(),
            true() if space.academic_year_id is None else Enrolment.academic_year_id == space.academic_year_id,
        )
        .order_by(Enrolment.id)
        .limit(1)
    )
    if learner_id is None:
        raise not_found()

    data = parse_submission(body)
    # Serialise saves per learner and assignment: the row lock below cannot cover a first attempt that does not exist.
    lock = "SELECT pg_advisory_xact_lock(hashtext('m32.submission:' || :t || ':' || :a || ':' || :l))"
    await db.execute(sa_text(lock), {"t": auth.ctx.tenant.tenant_id, "a": target.id, "l": learner_id})
    own = list(
        await db.scalars(
            select(AssignmentSubmission)
            .where(AssignmentSubmission.assignment_id == target.id, AssignmentSubmission.learner_id == learner_id)
            .order_by(AssignmentSubmission.attempt.desc())
            .with_for_update()
        )
    )
    replay = next((s for s in own if s.client_id == data.client_id and (s.status != "draft" or not data.submit)), None)
    if replay is not None:
        return await _unseal(AssignmentSubmissionOut, replay, cipher, SUBMISSION_TEXT)

    now = datetime.now(UTC)
    closed = target.late_until is not None and now > target.late_until
    if target.status != "published" or now < target.open_at or closed:
        raise ApiError(409, "conflict", "This assignment is not accepting submissions.")

    bad = [
        p
        for p, fail in (
            ("text", data.text is not None and "text" not in target.submission_kinds),
            ("linkUrl", data.link_url is not None and "link" not in target.submission_kinds),
            ("submit", data.submit and not (data.text and data.text.strip()) and data.link_url is None),
        )
        if fail
    ]
    if bad:
        details = [ApiErrorDetail(path=p, message="Invalid submission field") for p in bad]
        raise ApiError(400, "invalid_request", "The request is not valid.", details)

    latest = own[0] if own else None
    if latest is not None and latest.status in ("submitted", "late"):
        raise ApiError(409, "conflict", "This assignment has already been submitted.")

    draft = latest if latest is not None and latest.status == "draft" else None
    status = ("late" if now > target.due_at else "submitted") if data.submit else "draft"
    submitted_at = now if data.submit else None
    sealed_text = await _seal_text(auth, cipher, data.text)
    if draft is not None:
        draft.client_id, draft.text, draft.link_url = data.client_id, sealed_text, data.link_url
        draft.status, draft.submitted_at, draft.updated_at = status, submitted_at, max(now, draft.created_at)
        row = draft
    else:
        row = AssignmentSubmission(
            id=new_id("sub"),
            tenant_id=auth.ctx.tenant.tenant_id,
            assignment_id=target.id,
            learner_id=learner_id,
            group_learner_ids=[],
            attempt=(latest.attempt if latest is not None else 0) + 1,
            status=status,
            text=sealed_text,
            files=[],
            link_url=data.link_url,
            submitted_at=submitted_at,
            client_id=data.client_id,
            device_id=None,
            created_at=now,
            updated_at=now,
        )
        db.add(row)
    await db.flush()
    action = "m32.submission.submitted" if data.submit else "m32.submission.saved"
    fields = ("status", "text", "linkUrl", "submittedAt") if data.submit else ("status", "text", "linkUrl")
    event = AuditInput(
        action=action,
        actor_kind="user",
        actor_id=auth.ctx.user_id,
        target_type="assignmentSubmission",
        target_id=row.id,
        changes=changes(*fields, sensitive=("text", "linkUrl")),
    )
    await record_audit(db, auth.ctx.tenant, event)
    return await _unseal(AssignmentSubmissionOut, row, cipher, SUBMISSION_TEXT)
