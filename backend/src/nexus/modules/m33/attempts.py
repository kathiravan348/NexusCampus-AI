"""M33 learner attempts: start, delivery, answers and submit with auto-scoring as `m33-attempts.ts` (NEX-303, D98-D100).

The delivered paper (learner-safe `QuestionDelivery` sections) and deadline are stored on the attempt (D99), so delivery
and scoring stay stable across restarts and replays. The answer key is read only here, at submit, and never returned.
"""

import json
import secrets
from datetime import UTC, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import Any

from pydantic import ValidationError
from pydantic.alias_generators import to_camel
from sqlalchemy import false, or_, select, true
from sqlalchemy import text as sa_text

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.fieldcrypto import FieldCipher
from nexus.core.ids import new_id
from nexus.core.permissions import Authorized
from nexus.modules.m13.models import Enrolment, Learner
from nexus.modules.m30.models import CourseSpace
from nexus.modules.m30.service import not_found
from nexus.modules.m33.models import OnlineTest, QuestionItem, TestAttempt, TestResponse
from nexus.modules.m33.schemas import (
    AttemptDeliveryOut,
    DeliverySectionOut,
    QuestionDeliveryOut,
    QuestionOptionDeliveryOut,
    StartAttemptIn,
    TestAnswerIn,
    TestAttemptOut,
    TestResponseOut,
)
from nexus.modules.m33.service import (
    learner_attempt,
    read_text_answer,
    response_view,
    results_released,
    results_visible,
    seal_text_answer,
)

CENT = Decimal("0.01")
ANSWER_FIELDS = ("selectedOptionIds", "textAnswer", "numericAnswer", "flagged")
_random = secrets.SystemRandom()


def _bad_request(paths: list[str] | None = None) -> ApiError:
    details = [ApiErrorDetail(path=path, message="Invalid field") for path in paths or []]
    return ApiError(400, "invalid_request", "The request is not valid.", details)


def _conflict(message: str) -> ApiError:
    return ApiError(409, "conflict", message)


def _paths(exc: ValidationError) -> list[str]:
    """Field paths only (never the submitted values, V-7); an unknown key reports the body (`""`), as the mock."""
    out: list[str] = []
    for issue in exc.errors(include_input=False):
        if issue["type"] == "extra_forbidden" or not issue["loc"]:
            out.append("")
            continue
        out.append(".".join(to_camel(part) if isinstance(part, str) else str(part) for part in issue["loc"]))
    return out


async def _learner_test(auth: Authorized, test_id: str, learner_id: str | None = None) -> tuple[OnlineTest, str]:
    """`learnerTest`: `404` without a learner record, for a draft test, an unpublished space or no enrolment."""
    db = auth.ctx.db
    row = (
        await db.execute(
            select(OnlineTest, CourseSpace)
            .join(CourseSpace, CourseSpace.id == OnlineTest.course_space_id)
            .where(OnlineTest.id == test_id, OnlineTest.status != "draft", CourseSpace.status == "published")
        )
    ).first()
    if row is None:
        raise not_found()
    test, space = row[0], row[1]
    found = await db.scalar(
        select(Enrolment.learner_id)
        .join(Learner, Learner.id == Enrolment.learner_id)
        .where(
            Learner.person_id == auth.ctx.person_id,
            true() if learner_id is None else Learner.id == learner_id,
            Enrolment.status == "active",
            Enrolment.class_group_id.in_(space.class_group_ids) if space.class_group_ids else false(),
            true() if space.academic_year_id is None else Enrolment.academic_year_id == space.academic_year_id,
        )
        .order_by(Enrolment.learner_id)
        .limit(1)
    )
    if found is None:
        raise not_found()
    return test, found


async def _own_attempt(auth: Authorized, attempt_id: str, *, lock: bool) -> tuple[TestAttempt, OnlineTest]:
    """`ownAttempt`: the caller's own attempt on a test they may still take, locked for a write."""
    stmt = (
        select(TestAttempt)
        .join(Learner, Learner.id == TestAttempt.learner_id)
        .where(TestAttempt.id == attempt_id, Learner.person_id == auth.ctx.person_id)
    )
    attempt = await auth.ctx.db.scalar(stmt.with_for_update(of=TestAttempt) if lock else stmt)
    if attempt is None:
        raise not_found()
    test, _ = await _learner_test(auth, attempt.test_id, attempt.learner_id)
    return attempt, test


async def _delivery(
    auth: Authorized, attempt: TestAttempt, test: OnlineTest, cipher: FieldCipher
) -> AttemptDeliveryOut:
    if attempt.delivery is None:  # an attempt that was never delivered by this API (seeded rows)
        raise _conflict("This attempt has no delivered paper.")
    rows = await auth.ctx.db.scalars(
        select(TestResponse)
        .where(TestResponse.attempt_id == attempt.id)
        .order_by(TestResponse.answered_at, TestResponse.id)
    )
    answers = [await response_view(row, cipher) for row in rows]
    if not results_released(test, attempt):
        hidden = {"auto_score": None, "manual_score": None, "marked_by_staff_profile_id": None}
        answers = [answer.model_copy(update=hidden) for answer in answers]
    return AttemptDeliveryOut(
        attempt=learner_attempt(attempt, test),
        deadline_at=attempt.deadline_at,
        sections=[DeliverySectionOut.model_validate(section) for section in attempt.delivery],
        answers=answers,
    )


def _deliver_item(item: QuestionItem, shuffle: bool) -> QuestionDeliveryOut:
    options = [QuestionOptionDeliveryOut(id=option["id"], text=option["text"]) for option in item.options]
    if shuffle or item.kind == "order":
        _random.shuffle(options)
    return QuestionDeliveryOut(
        id=item.id,
        kind=item.kind,  # type: ignore[arg-type]  # checked by the table
        stem=item.stem,
        language=item.language,
        options=options,
        max_points=float(item.max_points),
        negative_points=float(item.negative_points),
    )


async def _draw(auth: Authorized, test: OnlineTest) -> tuple[list[DeliverySectionOut], dict[str, QuestionItem]]:
    """Fixed items or a random pool draw from approved items; `409` when the paper cannot be built."""
    fixed = [item_id for section in test.sections for item_id in section["itemIds"]]
    banks = [bank for section in test.sections if section.get("pool") for bank in section["pool"]["bankIds"]]
    approved = list(
        await auth.ctx.db.scalars(
            select(QuestionItem)
            .where(
                QuestionItem.status == "approved",
                or_(QuestionItem.id.in_(fixed), QuestionItem.bank_id.in_(banks)),
            )
            .order_by(QuestionItem.id)
        )
    )
    by_id = {item.id: item for item in approved}
    used: dict[str, QuestionItem] = {}
    sections: list[DeliverySectionOut] = []
    for section in test.sections:
        pool = section.get("pool")
        if pool:
            outcomes = set(pool["outcomeIds"])
            candidates = [
                item
                for item in approved
                if item.bank_id in pool["bankIds"] and (not outcomes or outcomes.intersection(item.outcome_ids))
            ]
            if len(candidates) < pool["itemCount"]:
                raise _conflict("The question pool has too few approved items.")
            chosen = _random.sample(candidates, pool["itemCount"])
        else:
            if any(item_id not in by_id for item_id in section["itemIds"]):
                raise _conflict("This test has questions that are not approved.")
            chosen = [by_id[item_id] for item_id in section["itemIds"]]
        used.update((item.id, item) for item in chosen)
        items = [_deliver_item(item, test.shuffle_options) for item in chosen]
        sections.append(DeliverySectionOut(id=section["id"], title=section["title"], items=items))
    return sections, used


async def _audit(
    auth: Authorized, action: str, target: tuple[str, str], *fields: str, sensitive: tuple[str, ...] = ()
) -> None:
    event = AuditInput(
        action=action,
        actor_kind="user",
        actor_id=auth.ctx.user_id,
        target_type=target[0],
        target_id=target[1],
        changes=changes(*fields, sensitive=sensitive),
    )
    await record_audit(auth.ctx.db, auth.ctx.tenant, event)


async def start_attempt(
    auth: Authorized, test_id: str, body: bytes, cipher: FieldCipher
) -> tuple[int, AttemptDeliveryOut]:
    test, learner_id = await _learner_test(auth, test_id)
    try:
        data = StartAttemptIn.model_validate_json(body or b"null")
    except ValidationError as exc:
        raise _bad_request(_paths(exc)) from None
    db = auth.ctx.db
    # Serialise starts per learner and test: concurrent first starts would otherwise both pass the checks below.
    lock = "SELECT pg_advisory_xact_lock(hashtext('m33.attempt:' || :t || ':' || :x || ':' || :l))"
    await db.execute(sa_text(lock), {"t": auth.ctx.tenant.tenant_id, "x": test.id, "l": learner_id})
    own = list(
        await db.scalars(
            select(TestAttempt).where(TestAttempt.test_id == test.id, TestAttempt.learner_id == learner_id)
        )
    )
    retry = next((row for row in own if row.client_id == data.client_id), None)
    if retry is not None:
        return 200, await _delivery(auth, retry, test, cipher)
    now = datetime.now(UTC)
    if (
        test.status != "open"
        or not test.opens_at <= now < test.closes_at
        or (test.attempts_allowed is not None and len(own) >= test.attempts_allowed)
        or any(row.status == "in_progress" for row in own)
    ):
        raise _conflict("This test cannot be started now.")
    sections, items = await _draw(auth, test)
    limit = test.closes_at if test.time_limit_minutes is None else now + timedelta(minutes=test.time_limit_minutes)
    attempt = TestAttempt(
        id=new_id("att"),
        tenant_id=auth.ctx.tenant.tenant_id,
        test_id=test.id,
        learner_id=learner_id,
        attempt_number=max((row.attempt_number for row in own), default=0) + 1,
        status="in_progress",
        started_at=now,
        submitted_at=None,
        score_points=None,
        max_points=sum((item.max_points for item in items.values()), Decimal(0)),
        client_id=data.client_id,
        device_id=None,
        delivery=[section.model_dump(mode="json", by_alias=True) for section in sections],
        deadline_at=min(test.closes_at, limit),
    )
    db.add(attempt)
    await db.flush()
    await _audit(auth, "m33.attempt.started", ("testAttempt", attempt.id), "status", "startedAt", "clientId")
    return 201, await _delivery(auth, attempt, test, cipher)


async def delivery(auth: Authorized, attempt_id: str, cipher: FieldCipher) -> AttemptDeliveryOut:
    attempt, test = await _own_attempt(auth, attempt_id, lock=False)
    if attempt.status != "in_progress":
        raise not_found()
    return await _delivery(auth, attempt, test, cipher)


async def save_answer(
    auth: Authorized, attempt_id: str, item_id: str, body: bytes, key: str | None, cipher: FieldCipher
) -> TestResponseOut:
    attempt, _ = await _own_attempt(auth, attempt_id, lock=True)
    if attempt.status != "in_progress" or attempt.delivery is None or attempt.deadline_at is None:
        raise not_found()
    item = next((i for s in attempt.delivery for i in s["items"] if i["id"] == item_id), None)
    if item is None:
        raise not_found()
    if key is None:
        raise _bad_request(["Idempotency-Key"])
    db = auth.ctx.db
    existing = await db.scalar(
        select(TestResponse).where(TestResponse.attempt_id == attempt.id, TestResponse.item_id == item_id)
    )
    if existing is not None and existing.request_key == key:  # outbox replay after the 24 h key window (D99)
        return await response_view(existing, cipher)
    now = datetime.now(UTC)
    if now >= attempt.deadline_at:
        raise _conflict("The time for this attempt is over.")
    try:
        data = TestAnswerIn.model_validate_json(body or b"null")
    except ValidationError as exc:
        details = [ApiErrorDetail(path=path, message="Invalid answer field") for path in _paths(exc)]
        raise ApiError(422, "invalid_request", "The request is not valid.", details) from None
    if any(option not in {o["id"] for o in item["options"]} for option in data.selected_option_ids):
        details = [ApiErrorDetail(path="selectedOptionIds", message="Invalid option")]
        raise ApiError(422, "invalid_request", "The request is not valid.", details)
    row = existing or TestResponse(
        id=new_id("res"), tenant_id=auth.ctx.tenant.tenant_id, attempt_id=attempt.id, item_id=item_id
    )
    row.selected_option_ids = list(data.selected_option_ids)
    row.text_answer = await seal_text_answer(row.tenant_id, data.text_answer, cipher)
    row.numeric_answer, row.flagged, row.request_key = data.numeric_answer, data.flagged, key
    row.auto_score = row.manual_score = row.marked_by_staff_profile_id = None
    row.answered_at = now
    if existing is None:
        db.add(row)
    await db.flush()
    sensitive = ("selectedOptionIds", "textAnswer", "numericAnswer")
    await _audit(auth, "m33.response.saved", ("testResponse", row.id), *ANSWER_FIELDS, sensitive=sensitive)
    return await response_view(row, cipher)


def _cents(value: Decimal) -> Decimal:
    return value.quantize(CENT, rounding=ROUND_HALF_UP)


async def score(item: QuestionItem, answer: TestResponse, cipher: FieldCipher) -> Decimal | None:
    """The mock's `score`: exact choice set, numeric tolerance, trimmed lower-case text, partial `order` credit and
    `-negativePoints` for a wrong non-empty answer; essays wait for a person."""
    full, wrong = Decimal(item.max_points), -Decimal(item.negative_points)
    if item.kind == "essay":
        return None
    if item.kind == "numeric":
        target: dict[str, Any] = item.numeric_answer or {}
        if answer.numeric_answer is None:
            return Decimal(0)
        hit = abs(answer.numeric_answer - float(target["value"])) <= float(target["tolerance"])
        return full if hit else wrong
    if item.kind == "short_text":
        text = ((await read_text_answer(answer, cipher)) or "").strip()
        if not text:
            return Decimal(0)
        return full if any(value.strip().lower() == text.lower() for value in item.accepted_answers) else wrong
    chosen = answer.selected_option_ids
    if item.kind == "order":
        placed = sum(
            1 for index, option in enumerate(item.options) if index < len(chosen) and chosen[index] == option["id"]
        )
        return _cents(full * placed / len(item.options))
    if not chosen:
        return Decimal(0)
    correct = {option["id"] for option in item.options if option["correct"]}
    return full if len(chosen) == len(correct) and correct.issuperset(chosen) else wrong


async def submit_attempt(auth: Authorized, attempt_id: str, body: bytes, cipher: FieldCipher) -> TestAttemptOut:
    attempt, test = await _own_attempt(auth, attempt_id, lock=True)
    try:
        empty = json.loads(body) == {} if body else True
    except ValueError:
        empty = False
    if not empty:
        raise _bad_request()
    if attempt.status != "in_progress" or attempt.delivery is None or attempt.deadline_at is None:
        return learner_attempt(attempt, test)
    db = auth.ctx.db
    delivered = {i["id"]: i["kind"] for s in attempt.delivery for i in s["items"]}
    items = {i.id: i for i in await db.scalars(select(QuestionItem).where(QuestionItem.id.in_(list(delivered))))}
    rows = list(await db.scalars(select(TestResponse).where(TestResponse.attempt_id == attempt.id)))
    total = Decimal(0)
    for row in rows:
        row.auto_score = await score(items[row.item_id], row, cipher)
        total += row.auto_score or 0
    now = datetime.now(UTC)
    attempt.status = "auto_submitted" if now > attempt.deadline_at else "submitted"
    attempt.submitted_at = now
    visible = results_visible(test) and "essay" not in delivered.values()
    attempt.score_points = _cents(total) if visible else None
    await db.flush()
    await _audit(auth, "m33.attempt.submitted", ("testAttempt", attempt.id), "status", "submittedAt", "scorePoints")
    return TestAttemptOut.model_validate(attempt, from_attributes=True)
