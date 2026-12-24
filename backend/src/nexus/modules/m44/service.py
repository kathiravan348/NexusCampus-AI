"""M44 read visibility, result suppression and atomic offline answering."""

import hashlib
import json
import secrets
from collections import Counter, defaultdict
from dataclasses import dataclass
from datetime import UTC, datetime, time
from uuid import UUID
from zoneinfo import ZoneInfo

from pydantic import ValidationError
from sqlalchemy import and_, func, or_, select, text

from nexus.core.audit import AuditInput, record_audit
from nexus.core.errors import ApiError
from nexus.core.fieldcrypto import FieldCipher, FieldUnreadable
from nexus.core.ids import new_id
from nexus.core.pagination import Page, PageQuery
from nexus.core.permissions import Authorized
from nexus.core.vault import KeyDestroyed
from nexus.core.vault import key_name as vault_key_name
from nexus.modules.m01.models import Institution
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m30.service import not_found
from nexus.modules.m34.service import require_key
from nexus.modules.m41.schemas import client_id_for_replay
from nexus.modules.m41.service import found
from nexus.modules.m44.models import (
    Survey,
    SurveyAnswer,
    SurveyAnsweredMarker,
    SurveyResponse,
    SurveyResultViewer,
)
from nexus.modules.m44.schemas import (
    QuestionResultOut,
    SurveyAnswerWire,
    SurveyResponseOut,
    answer_fits,
    parse_response,
)

READ = "m44.survey.read"
RESULTS = "m44.results.read"
MANAGE = "m44.survey.manage"
ANSWER_TEXT = "survey_answers.text"
AUDIENCES = {"learners": "learner", "guardians": "guardian", "staff": "staff"}
BASE32 = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"


def _now() -> datetime:
    return datetime.now(UTC)


def _day_id(midnight: datetime) -> str:
    value = (int(midnight.timestamp()) * 1000 << 80) | secrets.randbits(80)
    return "srp_" + "".join(BASE32[value >> shift & 31] for shift in range(125, -1, -5))


async def survey_for_results(auth: Authorized, survey_id: str) -> Survey:
    faculty_viewer = (
        select(SurveyResultViewer.staff_profile_id)
        .join(
            RoleProfile,
            and_(
                RoleProfile.id == SurveyResultViewer.staff_profile_id,
                RoleProfile.tenant_id == SurveyResultViewer.tenant_id,
            ),
        )
        .where(
            SurveyResultViewer.survey_id == Survey.id,
            SurveyResultViewer.tenant_id == Survey.tenant_id,
            RoleProfile.person_id == auth.ctx.person_id,
            RoleProfile.kind == "staff",
        )
        .exists()
    )
    return await found(
        auth.ctx.db,
        select(Survey).where(
            Survey.id == survey_id,
            Survey.tenant_id == auth.ctx.tenant.tenant_id,
            or_(Survey.kind != "faculty_feedback", faculty_viewer),
        ),
    )


async def results(auth: Authorized, survey_id: str, paging: PageQuery) -> Page[QuestionResultOut]:
    survey = await survey_for_results(auth, survey_id)
    questions = sorted(survey.questions, key=lambda question: question.id)
    visible = questions[paging.offset : paging.offset + paging.page_size]
    answer_groups = await auth.ctx.db.execute(
        select(SurveyAnswer.question_id, SurveyAnswer.rating, SurveyAnswer.option_indexes, func.count())
        .where(
            SurveyAnswer.tenant_id == survey.tenant_id,
            SurveyAnswer.survey_id == survey.id,
            SurveyAnswer.question_id.in_([question.id for question in visible]),
        )
        .group_by(SurveyAnswer.question_id, SurveyAnswer.rating, SurveyAnswer.option_indexes)
    )
    counts: Counter[str] = Counter()
    totals: Counter[str] = Counter()
    distributions: defaultdict[str, Counter[str]] = defaultdict(Counter)
    for question_id, rating, indexes, count in answer_groups:
        counts[question_id] += count
        if rating is not None:
            totals[question_id] += rating * count
        for value in [rating] if rating is not None else indexes:
            distributions[question_id][str(value)] += count
    minimum = survey.min_responses_to_show
    items = [
        QuestionResultOut(
            survey_id=survey.id,
            question_id=question.id,
            min_responses_to_show=minimum,
            response_count=counts[question.id],
            suppressed=counts[question.id] < minimum,
            distribution=dict(distributions[question.id]) if counts[question.id] >= minimum else None,
            average=totals[question.id] / counts[question.id]
            if counts[question.id] >= minimum and question.type == "rating"
            else None,
        )
        for question in visible
    ]
    return Page.of(items, len(questions), paging)


def _conflict() -> ApiError:
    return ApiError(409, "conflict", "The survey response cannot be recorded.")


@dataclass(frozen=True)
class Writer:
    auth: Authorized
    survey: Survey
    profile_id: str
    now: datetime
    midnight: datetime

    async def audit(self, anonymous: bool) -> None:
        ctx = self.auth.ctx
        await ctx.db.flush()
        await record_audit(
            ctx.db,
            ctx.tenant,
            AuditInput(
                action="m44.response.recorded",
                actor_kind="system" if anonymous else "user",
                actor_id=None if anonymous else ctx.user_id,
                target_type="survey",
                target_id=self.survey.id,
                changes=(),
            ),
        )


async def _writer(auth: Authorized, survey_id: str) -> Writer:
    ctx = auth.ctx
    if not await ctx.db.scalar(select(func.m44_lock_survey(survey_id))):
        raise not_found()
    survey = await found(ctx.db, select(Survey).where(Survey.id == survey_id, Survey.tenant_id == ctx.tenant.tenant_id))
    zone = await found(
        ctx.db,
        select(Institution.time_zone).where(
            Institution.id == survey.institution_id, Institution.tenant_id == survey.tenant_id
        ),
    )
    now = _now()
    today = now.astimezone(ZoneInfo(zone)).date()
    kind = AUDIENCES[survey.audience]
    profile_id = await ctx.db.scalar(
        select(RoleProfile.id)
        .where(
            RoleProfile.tenant_id == survey.tenant_id,
            RoleProfile.person_id == ctx.person_id,
            RoleProfile.kind == kind,
            RoleProfile.status == "active",
            RoleProfile.effective_from <= today,
            or_(RoleProfile.effective_to.is_(None), RoleProfile.effective_to >= today),
        )
        .order_by(RoleProfile.id)
        .limit(1)
    )
    if profile_id is None or (
        kind != "staff"
        and (survey.class_targets or survey.course_targets)
        and not await ctx.db.scalar(
            text("""
            SELECT EXISTS (
                SELECT 1 FROM learners l JOIN enrolments e ON e.learner_id = l.id AND e.tenant_id = l.tenant_id
                WHERE l.tenant_id = :tenant AND e.status = 'active'
                  AND e.effective_from <= :today AND (e.effective_to IS NULL OR e.effective_to >= :today)
                  AND (l.person_id = :person AND :kind = 'learner' OR :kind = 'guardian' AND EXISTS (
                      SELECT 1 FROM current_guardians g WHERE g.tenant_id = l.tenant_id
                        AND g.learner_person_id = l.person_id AND g.guardian_person_id = :person
                  ))
                  AND (EXISTS (
                      SELECT 1 FROM survey_class_groups t WHERE t.tenant_id = l.tenant_id
                        AND t.survey_id = :survey AND t.class_group_id = e.class_group_id
                  ) OR EXISTS (
                      SELECT 1 FROM survey_course_spaces t JOIN course_spaces c
                        ON c.id = t.course_space_id AND c.tenant_id = t.tenant_id
                      WHERE t.tenant_id = l.tenant_id AND t.survey_id = :survey
                        AND e.class_group_id = ANY(c.class_group_ids)
                  ))
            )
        """),
            {"tenant": survey.tenant_id, "today": today, "person": ctx.person_id, "kind": kind, "survey": survey.id},
        )
    ):
        raise ApiError(403, "forbidden", "Your role does not allow this.")
    if survey.status in ("draft", "archived"):
        raise not_found()
    return Writer(auth, survey, profile_id, now, datetime.combine(today, time.min, UTC))


async def _seal_text(tenant_id: str, cipher: FieldCipher, value: str | None) -> str | None:
    if value is None:
        return None
    try:
        return await cipher.encrypt(vault_key_name(tenant_id, "tenant_data"), ANSWER_TEXT, value)
    except KeyDestroyed:
        raise ApiError(500, "internal", "Unable to store the survey response.") from None


async def _answer_out(tenant_id: str, row: SurveyAnswer, cipher: FieldCipher) -> SurveyAnswerWire:
    plain = (
        None
        if row.text is None
        else await cipher.decrypt(vault_key_name(tenant_id, "tenant_data"), ANSWER_TEXT, row.text)
    )
    return SurveyAnswerWire(
        question_id=row.question_id,
        rating=row.rating,
        option_indexes=row.option_indexes,
        text=plain,
    )


async def _response_out(row: SurveyResponse, cipher: FieldCipher) -> SurveyResponseOut:
    try:
        answers = [await _answer_out(row.tenant_id, answer, cipher) for answer in row.answers]
        return SurveyResponseOut(
            id=row.id,
            tenant_id=row.tenant_id,
            survey_id=row.survey_id,
            respondent_profile_id=row.respondent_profile_id,
            anonymous=row.anonymous,
            submitted_at=row.submitted_at,
            client_id=row.client_id,
            device_id=row.device_id,
            answers=answers,
        )
    except (FieldUnreadable, ValidationError):
        raise ApiError(500, "internal", "Unable to read the survey response.") from None


async def respond(
    auth: Authorized, survey_id: str, path: str, header: str | None, body: bytes, cipher: FieldCipher
) -> tuple[SurveyResponseOut, bool]:
    w = await _writer(auth, survey_id)
    ctx, survey = w.auth.ctx, w.survey
    nonce = require_key(header.strip() if header else None)
    scope = json.dumps((survey.tenant_id, ctx.user_id, path, nonce), separators=(",", ":"))
    key = hashlib.sha256(scope.encode()).hexdigest()
    rows = select(SurveyResponse).where(
        SurveyResponse.tenant_id == survey.tenant_id, SurveyResponse.survey_id == survey.id
    )
    anonymous = survey.anonymity == "anonymous"
    if anonymous:
        # The outbox can use its stored client ID as the header. A public hash would expose the caller by enumeration.
        transit_key = await ctx.db.scalar(
            text("""
            SELECT vault_key_name FROM vault_keys WHERE tenant_id = :tenant AND purpose = 'tenant_data'
        """),
            {"tenant": survey.tenant_id},
        )
        if not isinstance(transit_key, str):
            raise ApiError(503, "internal", "The survey response cannot be recorded.")
        try:
            digest = await cipher.blind_index(transit_key, "survey_responses.request_key", key)
        except KeyDestroyed:
            raise ApiError(500, "internal", "Unable to store the survey response.") from None
        key = hashlib.sha256(digest.encode()).hexdigest()
    saved = await ctx.db.scalar(rows.where(SurveyResponse.request_key == key))
    if saved is not None:
        return await _response_out(saved, cipher), False
    client_id = client_id_for_replay(body)
    if client_id is not None:
        saved = await ctx.db.scalar(
            rows.where(
                SurveyResponse.client_id == client_id,
                or_(SurveyResponse.anonymous, SurveyResponse.request_user_id == ctx.user_id),
            )
        )
        if saved is not None:
            return await _response_out(saved, cipher), False
    data = parse_response(body)
    if survey.status != "open" or not survey.opens_at <= w.now < survey.closes_at:
        raise _conflict()
    marker = (survey.tenant_id, survey.id, ctx.person_id)
    if await ctx.db.get(SurveyAnsweredMarker, marker) or await ctx.db.scalar(
        rows.with_only_columns(SurveyResponse.id).where(SurveyResponse.client_id == UUID(data.client_id))
    ):
        raise _conflict()
    questions = {question.id: question for question in survey.questions}
    answered_ids = {answer.question_id for answer in data.answers}
    if any(question.required and question.id not in answered_ids for question in survey.questions) or any(
        answer.question_id not in questions or not answer_fits(questions[answer.question_id], answer)
        for answer in data.answers
    ):
        raise _conflict()
    sealed_answers = [
        SurveyAnswer(
            position=position,
            question_id=answer.question_id,
            rating=answer.rating,
            option_indexes=answer.option_indexes,
            text=await _seal_text(survey.tenant_id, cipher, answer.text),
        )
        for position, answer in enumerate(data.answers, start=1)
    ]
    row = SurveyResponse(
        id=_day_id(w.midnight) if anonymous else new_id("srp"),
        tenant_id=survey.tenant_id,
        survey_id=survey.id,
        respondent_profile_id=None if anonymous else w.profile_id,
        anonymous=anonymous,
        submitted_at=w.midnight if anonymous else w.now,
        client_id=UUID(data.client_id),
        device_id=None if anonymous else data.device_id,
        request_key=key,
        request_user_id=None if anonymous else ctx.user_id,
        answers=sealed_answers,
    )
    ctx.db.add(row)
    ctx.db.add(SurveyAnsweredMarker(tenant_id=survey.tenant_id, survey_id=survey.id, person_id=ctx.person_id))
    await w.audit(anonymous)
    return await _response_out(row, cipher), True
