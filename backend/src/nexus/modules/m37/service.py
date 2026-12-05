"""M37 reads and the offline diary-entry write as `m37.ts` (NEX-288). No model is called: day summaries are read only
(generation and sending through the M11 gateway come later).

Visibility is the mock's `m37Scope`: holders of `m37.diary.record` or `m37.pickup.check` (staff) see every tenant
learner; everyone else sees only their own learner record and the learners they are a guardian of (`family_of`), and
of those only diary entries and observations shared with the family and summaries a person has sent. An observation of
several children reaches a family with the other children's ids removed. Pickup checks and ratios are staff only.
Notes and observation texts are never logged or audited."""

import json
import re
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

from pydantic import ValidationError
from pydantic.alias_generators import to_camel
from sqlalchemy import ColumnElement, Select, func, or_, select, true
from sqlalchemy.dialects.postgresql import array
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import InstrumentedAttribute

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.fieldcrypto import FieldCipher, FieldUnreadable
from nexus.core.ids import new_id
from nexus.core.pagination import Page, PageQuery
from nexus.core.permissions import Authorized
from nexus.core.schemas import Contract
from nexus.core.vault import key_name
from nexus.modules.m01.models import Institution
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m02.service import family_of
from nexus.modules.m13.models import Learner
from nexus.modules.m30.service import not_found
from nexus.modules.m34.service import require_key
from nexus.modules.m37.models import (
    DaySummary,
    DiaryEntry,
    MilestoneProgress,
    Observation,
    PickupCheck,
    RatioSnapshot,
)
from nexus.modules.m37.schemas import (
    DaySummaryOut,
    DiaryEntryIn,
    DiaryEntryOut,
    MilestoneProgressOut,
    ObservationOut,
    PickupCheckOut,
    RatioSnapshotOut,
)

READ = "m37.diary.read"
RECORD = "m37.diary.record"
PICKUP = "m37.pickup.check"
INVALID = "Invalid diary entry field"
ISO_DATE = re.compile(r"\d{4}-\d{2}-\d{2}")
AHEAD = timedelta(minutes=5)
BACK = timedelta(days=7)
DIARY_FIELDS = ("learnerId", "kind", "occurredAt", "amount", "napEndedAt", "nappyState", "note", "sharedWithFamily")
DIARY_NOTE = "diary_entries.note"
OBSERVATION_TEXT = "observations.text"
DAY_SUMMARY_TEXT = "day_summaries.text"
PICKUP_REASON = "pickup_checks.refused_reason"


def _forbidden() -> ApiError:
    return ApiError(403, "forbidden", "Your role does not allow this.")


def _invalid(*paths: str) -> ApiError:
    details = [ApiErrorDetail(path=path, message=INVALID) for path in paths]
    return ApiError(422, "invalid_request", "The request is not valid.", details)


def _now() -> datetime:
    # The clock behind "today" and the 5-minute / 7-day window; tests freeze it (D103).
    return datetime.now(UTC)


async def _zone(auth: Authorized) -> ZoneInfo:
    """The institution's time zone (D103), not the UTC or server zone."""
    zone = await auth.ctx.db.scalar(select(Institution.time_zone).order_by(Institution.id).limit(1))
    if zone is None:
        raise _forbidden()
    return ZoneInfo(zone)


@dataclass(frozen=True)
class Scope:
    """The mock's `m37Scope` for one caller: `learner_ids` is None for staff (every tenant learner)."""

    staff: bool
    learner_ids: list[str] | None

    def has(self, column: InstrumentedAttribute[str]) -> ColumnElement[bool]:
        return true() if self.learner_ids is None else column.in_(self.learner_ids)

    def shared(self, column: InstrumentedAttribute[bool]) -> ColumnElement[bool]:
        return true() if self.staff else column.is_(True)


async def scope(auth: Authorized) -> Scope:
    if auth.grants.has(RECORD) or auth.grants.has(PICKUP):
        return Scope(True, None)
    family = await family_of(auth.ctx.db, auth.ctx.person_id)
    own = await auth.ctx.db.scalars(select(Learner.id).where(Learner.person_id.in_(family)).order_by(Learner.id))
    return Scope(False, list(own))


async def _check_learner(auth: Authorized, view: Scope, learner_id: str | None) -> None:
    """`404` for an unknown, foreign (RLS) or inaccessible learner."""
    if learner_id is None:
        return
    if view.learner_ids is not None:
        if learner_id not in view.learner_ids:
            raise not_found()
    elif await auth.ctx.db.scalar(select(Learner.id).where(Learner.id == learner_id)) is None:
        raise not_found()


def _date(value: str | None) -> date | None:
    """`?date=` as `YYYY-MM-DD`, else `400` (the mock's `dateParam`)."""
    if value is None:
        return None
    try:
        if ISO_DATE.fullmatch(value) is None:
            raise ValueError(value)
        return date.fromisoformat(value)
    except ValueError:
        details = [ApiErrorDetail(path="date", message="must be YYYY-MM-DD")]
        raise ApiError(400, "invalid_request", "The request is not valid.", details) from None


async def _page_rows[Row](auth: Authorized, statement: Select[Row], page: PageQuery) -> tuple[list[Row], int]:
    db = auth.ctx.db
    total = (await db.execute(select(func.count()).select_from(statement.order_by(None).subquery()))).scalar_one()
    rows = list((await db.scalars(statement.limit(page.page_size).offset(page.offset))).all())
    return rows, int(total)


async def _unseal[Out: Contract](out: type[Out], row: object, cipher: FieldCipher, field: str) -> Out:
    values = {column: getattr(row, column) for column in out.model_fields}
    column = field.split(".")[1]
    try:
        if values[column] is not None:
            values[column] = await cipher.decrypt(key_name(values["tenant_id"], "tenant_data"), field, values[column])
        return out.model_validate(values)
    except (FieldUnreadable, ValidationError):
        raise ApiError(500, "internal", "Unable to read the early years record.") from None


async def _sensitive_read(auth: Authorized, action: str, target_type: str, target_id: str) -> None:
    event = AuditInput(
        action=action,
        actor_kind="user",
        actor_id=auth.ctx.user_id,
        target_type=target_type,
        target_id=target_id,
        changes=(),
    )
    await record_audit(auth.ctx.db, auth.ctx.tenant, event)


async def diary_entries(
    auth: Authorized, page: PageQuery, learner_id: str | None, day: str | None, cipher: FieldCipher
) -> Page[DiaryEntryOut]:
    view = await scope(auth)
    await _check_learner(auth, view, learner_id)
    on = _date(day)
    statement = select(DiaryEntry).where(view.has(DiaryEntry.learner_id), view.shared(DiaryEntry.shared_with_family))
    if learner_id is not None:
        statement = statement.where(DiaryEntry.learner_id == learner_id)
    if on is not None:
        statement = statement.where(DiaryEntry.date == on)
    rows, total = await _page_rows(auth, statement.order_by(DiaryEntry.id), page)
    return Page.of([await _unseal(DiaryEntryOut, row, cipher, DIARY_NOTE) for row in rows], total, page)


def _ids(values: list[str]) -> ColumnElement[list[str]]:
    return array(values, type_=Observation.learner_ids.type.item_type)


async def observations(
    auth: Authorized, page: PageQuery, learner_id: str | None, cipher: FieldCipher
) -> Page[ObservationOut]:
    view = await scope(auth)
    await _check_learner(auth, view, learner_id)
    statement = select(Observation).where(view.shared(Observation.shared_with_family))
    if view.learner_ids is not None:
        statement = statement.where(Observation.learner_ids.overlap(_ids(view.learner_ids)))
    if learner_id is not None:
        statement = statement.where(Observation.learner_ids.contains(_ids([learner_id])))
    own = view.learner_ids
    rows, total = await _page_rows(auth, statement.order_by(Observation.id), page)
    items: list[ObservationOut] = []
    for row in rows:
        found = await _unseal(ObservationOut, row, cipher, OBSERVATION_TEXT)
        if own is not None:
            found = found.model_copy(update={"learner_ids": [lid for lid in row.learner_ids if lid in own]})
        items.append(found)
    if items:
        await _sensitive_read(auth, "m37.observation.sensitiveRead", "observation", learner_id or "observationList")
    return Page.of(items, total, page)


async def milestone_progress(auth: Authorized, page: PageQuery, learner_id: str | None) -> Page[MilestoneProgressOut]:
    view = await scope(auth)
    await _check_learner(auth, view, learner_id)
    statement = select(MilestoneProgress).where(view.has(MilestoneProgress.learner_id))
    if learner_id is not None:
        statement = statement.where(MilestoneProgress.learner_id == learner_id)
    rows, total = await _page_rows(
        auth, statement.order_by(MilestoneProgress.learner_id, MilestoneProgress.outcome_id), page
    )
    return Page.of([MilestoneProgressOut.model_validate(row, from_attributes=True) for row in rows], total, page)


async def day_summaries(
    auth: Authorized, page: PageQuery, learner_id: str | None, cipher: FieldCipher
) -> Page[DaySummaryOut]:
    view = await scope(auth)
    await _check_learner(auth, view, learner_id)
    statement = select(DaySummary).where(view.has(DaySummary.learner_id))
    if not view.staff:
        statement = statement.where(DaySummary.status == "sent")
    if learner_id is not None:
        statement = statement.where(DaySummary.learner_id == learner_id)
    rows, total = await _page_rows(auth, statement.order_by(DaySummary.id), page)
    items = [await _unseal(DaySummaryOut, row, cipher, DAY_SUMMARY_TEXT) for row in rows]
    if items:
        await _sensitive_read(auth, "m37.daySummary.sensitiveRead", "daySummary", learner_id or "daySummaryList")
    return Page.of(items, total, page)


async def pickup_checks(
    auth: Authorized, page: PageQuery, learner_id: str | None, day: str | None, cipher: FieldCipher
) -> Page[PickupCheckOut]:
    """Staff only (`m37.pickup.check`): every tenant learner's checks."""
    await _check_learner(auth, Scope(True, None), learner_id)
    on = _date(day)
    statement = select(PickupCheck)
    if learner_id is not None:
        statement = statement.where(PickupCheck.learner_id == learner_id)
    if on is not None:
        statement = statement.where(PickupCheck.date == on)
    rows, total = await _page_rows(auth, statement.order_by(PickupCheck.id), page)
    return Page.of([await _unseal(PickupCheckOut, row, cipher, PICKUP_REASON) for row in rows], total, page)


async def ratio_snapshots(auth: Authorized, page: PageQuery) -> Page[RatioSnapshotOut]:
    rows, total = await _page_rows(
        auth, select(RatioSnapshot).order_by(RatioSnapshot.at, RatioSnapshot.class_group_id), page
    )
    return Page.of([RatioSnapshotOut.model_validate(row, from_attributes=True) for row in rows], total, page)


def parse(body: bytes) -> DiaryEntryIn:
    """`422` with field paths only (never the submitted values); a non-object body or unknown key reports `body`."""
    try:
        return DiaryEntryIn.model_validate_json(body or b"null")
    except ValidationError as exc:
        paths: list[str] = []
        for issue in exc.errors(include_input=False):
            loc = issue["loc"]
            if issue["type"] in {"extra_forbidden", "json_invalid", "model_type", "model_attributes_type"} or not loc:
                paths.append("body")
            else:
                paths.append(".".join(to_camel(part) if isinstance(part, str) else str(part) for part in loc))
        raise _invalid(*paths) from None


def _client_id(body: bytes) -> str | None:
    """The body's `clientId` before validation, for the outbox replay (the mock checks it first)."""
    try:
        raw = json.loads(body)
    except ValueError:
        return None
    value = raw.get("clientId") if isinstance(raw, dict) else None
    return value if isinstance(value, str) else None


async def _stored(auth: Authorized, client_id: str | None) -> DiaryEntry | None:
    if client_id is None:
        return None
    return await auth.ctx.db.scalar(select(DiaryEntry).where(DiaryEntry.client_id == client_id))


async def _staff_profile(auth: Authorized, today: date) -> str:
    """The caller's first active staff profile on the institution's date, else `403`."""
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


async def _seal_note(auth: Authorized, cipher: FieldCipher, note: str | None) -> str | None:
    if note is None:
        return None
    return await cipher.encrypt(key_name(auth.ctx.tenant.tenant_id, "tenant_data"), DIARY_NOTE, note)


async def record(auth: Authorized, key: str | None, body: bytes, cipher: FieldCipher) -> tuple[DiaryEntryOut, bool]:
    """`recordDiaryEntry`; returns the entry and whether it was created (`201`) or replayed by `clientId` (`200`)."""
    now = _now()
    zone = await _zone(auth)
    staff = await _staff_profile(auth, now.astimezone(zone).date())
    key = require_key(key)
    stored = await _stored(auth, _client_id(body))
    if stored is not None:
        return await _unseal(DiaryEntryOut, stored, cipher, DIARY_NOTE), False
    data = parse(body)
    await _check_learner(auth, Scope(True, None), data.learner_id)
    age = now - data.occurred_at
    if age < -AHEAD or age > BACK:
        raise _invalid("occurredAt")
    row = DiaryEntry(
        id=new_id("dia"),
        tenant_id=auth.ctx.tenant.tenant_id,
        client_id=data.client_id,
        device_id=data.device_id,
        learner_id=data.learner_id,
        kind=data.kind,
        occurred_at=data.occurred_at,
        amount=data.amount,
        nap_ended_at=data.nap_ended_at,
        nappy_state=data.nappy_state,
        note=await _seal_note(auth, cipher, data.note),
        shared_with_family=data.shared_with_family,
        date=data.occurred_at.astimezone(zone).date(),
        recorded_by_staff_profile_id=staff,
        created_at=now,
        request_key=key,
    )
    db = auth.ctx.db
    try:
        async with db.begin_nested():
            db.add(row)
            await db.flush()
    except IntegrityError:
        # The same `clientId` was recorded concurrently: answer as a replay.
        stored = await _stored(auth, data.client_id)
        if stored is None:
            raise
        return await _unseal(DiaryEntryOut, stored, cipher, DIARY_NOTE), False
    present = data.model_dump(by_alias=True, exclude_none=True)
    fields = [name for name in DIARY_FIELDS if name in present]  # names only: never the note or other values
    event = AuditInput(
        action="m37.diary.recorded",
        actor_kind="user",
        actor_id=auth.ctx.user_id,
        target_type="diaryEntry",
        target_id=row.id,
        changes=changes(*fields, sensitive=["note"]),
    )
    await record_audit(db, auth.ctx.tenant, event)
    return await _unseal(DiaryEntryOut, row, cipher, DIARY_NOTE), True
