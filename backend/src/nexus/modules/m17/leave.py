"""Learner leave (NEX-884, D345): a family asks, staff decide at the learner's place, the roll call gets a hint.

Reasons are sealed and stand in no audit row, message or error.
"""

from collections.abc import Set
from datetime import UTC, date, datetime, timedelta

from sqlalchemy import func, select

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.ids import new_id
from nexus.core.pagination import Page, PageQuery
from nexus.core.permissions import Authorized
from nexus.core.vault import key_name
from nexus.modules.m02.models import Person
from nexus.modules.m02.service import audit, family_of
from nexus.modules.m07.notices import tell
from nexus.modules.m13.models import Learner
from nexus.modules.m15.places import learners_at
from nexus.modules.m15.service import invalid
from nexus.modules.m15.writes import conflict
from nexus.modules.m17.models import LeaveRequest
from nexus.modules.m17.schemas import LeaveDecisionIn, LeaveRequestIn, LeaveRequestOut
from nexus.modules.m17.service import (
    DECIDE,
    active_staff,
    family_learners,
    forbidden,
    is_staff,
    not_found,
    sensitive_read,
    stored,
)
from nexus.modules.m60.service import tenant_today

REASON_FIELD = "leave_requests.reason"
MAX_DAYS = 60
BACK, AHEAD = timedelta(days=7), timedelta(days=366)
AT_SCHOOL = ("enrolled", "on_leave")
DECIDED = "m17.leave.decided"
MESSAGES = {
    "en": ("Leave request answered", "The school answered a leave request. Open NexusCampus to see it."),
    "hi": ("छुट्टी के अनुरोध का उत्तर", "स्कूल ने छुट्टी के एक अनुरोध का उत्तर दिया है। देखने के लिए NexusCampus खोलें।"),
    "ta": ("விடுப்புக் கோரிக்கைக்குப் பதில்", "விடுப்புக் கோரிக்கைக்குப் பள்ளி பதிலளித்துள்ளது. பார்க்க NexusCampus-ஐத் திறக்கவும்."),
}


async def _out(row: LeaveRequest, cipher: FieldCipher) -> LeaveRequestOut:
    reason = await cipher.decrypt(key_name(row.tenant_id, "tenant_data"), REASON_FIELD, row.reason)
    fields = {key: getattr(row, key) for key in LeaveRequestOut.model_fields if key != "reason"}
    return stored(LeaveRequestOut, {**fields, "reason": reason})


async def leave_page(
    auth: Authorized, page: PageQuery, cipher: FieldCipher, waiting: bool | None
) -> Page[LeaveRequestOut]:
    db = auth.ctx.db
    can_decide = auth.grants.has(DECIDE)
    # Staff need the decision permission even if they also have a family link.
    if not can_decide and await is_staff(auth):
        raise forbidden()
    reach = learners_at(auth, DECIDE) if can_decide else await family_learners(auth)
    query = select(LeaveRequest).where(LeaveRequest.learner_id.in_(reach))
    ordered = query
    if waiting is not None:
        query = query.where((LeaveRequest.status == "pending") == waiting)
        ordered = query.order_by(LeaveRequest.from_.asc() if waiting else LeaveRequest.from_.desc())
    total = await db.scalar(select(func.count()).select_from(query.subquery()))
    ordered = ordered.order_by(LeaveRequest.list_order, LeaveRequest.id).limit(page.page_size).offset(page.offset)
    rows = await db.scalars(ordered)
    items = [await _out(row, cipher) for row in rows]
    if items:
        await sensitive_read(auth, "m17.leaveRequest.sensitiveRead", "leaveRequest", "leaveRequestList", "reason")
    return Page.of(items, total or 0, page)


async def family_only(auth: Authorized) -> None:
    """`403` for staff and for people without a learner, before anything else is looked at."""
    if await is_staff(auth):
        raise forbidden()
    await family_learners(auth)


async def _may_ask(auth: Authorized, learner_id: str) -> None:
    """A current guardian, or the learner when they are an adult; anyone else's learner looks like none."""
    if learner_id not in await family_learners(auth):
        raise not_found()
    found = await auth.ctx.db.execute(
        select(Learner.person_id, Learner.status, Person.is_minor)
        .join(Person, Person.id == Learner.person_id)
        .where(Learner.id == learner_id)
    )
    person_id, status, is_minor = found.one()
    if person_id == auth.ctx.person_id and is_minor:
        raise forbidden()
    if status not in AT_SCHOOL:
        raise conflict("learnerId", "This learner has left")


async def ask(auth: Authorized, data: LeaveRequestIn, cipher: FieldCipher) -> LeaveRequestOut:
    await _may_ask(auth, data.learner_id)
    db, tenant = auth.ctx.db, auth.ctx.tenant.tenant_id
    today = await tenant_today(auth)
    if not today - BACK <= data.from_ <= today + AHEAD:
        raise invalid("from", "Choose a day from a week ago to a year ahead")
    if (data.to - data.from_).days >= MAX_DAYS:
        raise invalid("to", "Leave can last 60 days at most")
    await db.execute(select(func.pg_advisory_xact_lock(func.hashtext(f"m17-leave:{tenant}:{data.learner_id}"))))
    taken = select(LeaveRequest.id).where(
        LeaveRequest.learner_id == data.learner_id,
        LeaveRequest.status.in_(("pending", "approved")),
        LeaveRequest.from_ <= data.to,
        LeaveRequest.to >= data.from_,
    )
    if await db.scalar(taken.limit(1)):
        raise conflict("from", "There is already a request for these days")
    now = datetime.now(UTC)
    row = LeaveRequest(
        id=new_id("lvr"),
        tenant_id=tenant,
        learner_id=data.learner_id,
        requested_by_person_id=auth.ctx.person_id,
        from_=data.from_,
        to=data.to,
        reason=await cipher.encrypt(key_name(tenant, "tenant_data"), REASON_FIELD, data.reason),
        status="pending",
        created_at=now,
        updated_at=now,
    )
    db.add(row)
    await db.flush()
    fields = ["learnerId", "from", "to", "reason"]
    await audit(auth, "m17.leaveRequest.created", "leaveRequest", row.id, fields)
    return await _out(row, cipher)


async def _waiting(row: LeaveRequest | None) -> LeaveRequest:
    if row is None:
        raise not_found()
    if row.status != "pending":
        raise conflict("status", "This request is no longer waiting")
    return row


async def withdraw(auth: Authorized, request_id: str, cipher: FieldCipher) -> LeaveRequestOut:
    db = auth.ctx.db
    own = (LeaveRequest.id == request_id, LeaveRequest.requested_by_person_id == auth.ctx.person_id)
    row = await _waiting(await db.scalar(select(LeaveRequest).where(*own).with_for_update()))
    # Who is no longer a guardian does not get the request back either.
    if row.learner_id not in await family_learners(auth):
        raise not_found()
    row.status, row.updated_at = "cancelled", datetime.now(UTC)
    await db.flush()
    await audit(auth, "m17.leaveRequest.cancelled", "leaveRequest", row.id, ["status"])
    return await _out(row, cipher)


async def decide(auth: Authorized, request_id: str, data: LeaveDecisionIn, cipher: FieldCipher) -> LeaveRequestOut:
    db = auth.ctx.db
    staff = await active_staff(auth)
    here = LeaveRequest.learner_id.in_(learners_at(auth, DECIDE))
    row = await db.scalar(select(LeaveRequest).where(LeaveRequest.id == request_id, here).with_for_update())
    if row is None:
        raise not_found()
    learner_person = await db.scalar(select(Learner.person_id).where(Learner.id == row.learner_id))
    own = learner_person in await family_of(db, auth.ctx.person_id)
    if own or row.requested_by_person_id == auth.ctx.person_id:
        raise forbidden()
    await _waiting(row)
    now = datetime.now(UTC)
    row.status, row.decided_by_staff_profile_id = data.decision, staff
    row.decided_at = row.updated_at = now
    await db.flush()
    fields = ["status", "decidedByStaffProfileId", "decidedAt"]
    await audit(auth, f"m17.leaveRequest.{data.decision}", "leaveRequest", row.id, fields)
    await tell(db, auth.ctx.tenant, DECIDED, MESSAGES, [row.requested_by_person_id], f"m17-{row.id}", now)
    return await _out(row, cipher)


async def on_leave(auth: Authorized, day: date, roster: Set[str]) -> set[str]:
    """Learners of the roster with an approved leave on that day; not why."""
    query = select(LeaveRequest.learner_id).where(
        LeaveRequest.learner_id.in_(roster),
        LeaveRequest.status == "approved",
        LeaveRequest.from_ <= day,
        LeaveRequest.to >= day,
    )
    return set(await auth.ctx.db.scalars(query))
