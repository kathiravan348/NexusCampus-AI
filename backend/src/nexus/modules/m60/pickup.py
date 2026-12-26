"""A queued check is never a handover. Verify against current records at the gate."""

from datetime import UTC, date, datetime
from uuid import UUID, uuid4

import sqlalchemy as sa
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import Base
from nexus.core.pagination import Page, PageQuery
from nexus.core.permissions import Authorized, Resource
from nexus.core.schemas import Contract
from nexus.modules.m17.latest import LATEST
from nexus.modules.m47.service import conflict, not_found, own_active_staff
from nexus.modules.m60.service import PICKUP_VERIFY
from nexus.modules.m60.write_router import ClientId, Day, RecordId, WriteInput
from nexus.modules.m60.writes import Writer


class Handover(Base):
    __tablename__ = "gate_pickups"
    __table_args__ = (
        *(
            sa.ForeignKeyConstraint([key + "_id", "tenant_id"], [table + ".id", table + ".tenant_id"])
            for key, table in (("staff", "role_profiles"), ("learner", "learners"), ("guardian", "people"))
        ),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_gate_pickup_client"),
        sa.Index(
            "uq_gate_pickup_release",
            "tenant_id",
            "learner_id",
            "day",
            unique=True,
            postgresql_where=sa.text("guardian_id IS NOT NULL"),
        ),
        sa.CheckConstraint("length(device_id)>0", name="device"),
    )
    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128))
    learner_id: Mapped[str] = mapped_column(sa.String(128))
    staff_id: Mapped[str] = mapped_column(sa.String(128))
    guardian_id: Mapped[str | None] = mapped_column(sa.String(128))
    device_id: Mapped[str] = mapped_column(sa.String(128))
    day: Mapped[date]
    dismissal: Mapped[str | None] = mapped_column(sa.String(5))
    client_id: Mapped[UUID]
    at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class Attempt(WriteInput):
    learner_id: RecordId
    day: Day
    device_id: RecordId
    client_id: ClientId


class Release(Attempt):
    guardian_id: RecordId
    dismissal: str | None
    identity_confirmed: bool


class Collector(Contract):
    id: str
    name: str


class DeskRow(Contract):
    learner_id: str
    name: str
    day: date
    dismissal: str | None
    guardians: list[Collector]
    collected: bool
    overdue: bool
    missing_class: bool
    missing_pass: bool


class Receipt(Contract):
    released: bool
    collected: bool


_ROWS = sa.text(f"""
SELECT l.id AS learner_id,p.legal_name AS name,l.campus_id,l.institution_id,i.group_id,
 d.today AS day, bell.finish AS dismissal, bell.finish::time < d.local_time AS overdue,
 EXISTS(SELECT FROM gate_pickups h WHERE h.learner_id=l.id AND h.day=d.today AND h.guardian_id IS NOT NULL)
 OR EXISTS(SELECT FROM pickup_checks h WHERE h.learner_id=l.id AND h.date=d.today AND h.kind='pick_up'
 AND h.outcome='released') AS collected,
 EXISTS(SELECT FROM gate_restrictions r WHERE r.learner_id=l.id AND d.today BETWEEN r.active_from
 AND coalesce(r.active_to,'infinity'::date)) AS blocked,
 EXISTS(SELECT FROM gate_log_entries x WHERE x.subject_kind='learner' AND x.subject_ref_id=l.role_profile_id
 AND x.direction='out' AND (x.at AT TIME ZONE i.time_zone)::date=d.today
 AND NOT EXISTS(SELECT FROM gate_log_entries y WHERE y.corrects_entry_id=x.id)
 AND NOT EXISTS(SELECT FROM out_passes op WHERE op.learner_id=l.id AND op.left_at=x.at)) AS missing_pass,
 EXISTS(SELECT FROM gate_log_entries x WHERE x.subject_kind='learner' AND x.subject_ref_id=l.role_profile_id
 AND x.direction='in' AND (x.at AT TIME ZONE i.time_zone)::date=d.today
 AND NOT EXISTS(SELECT FROM gate_log_entries y WHERE y.corrects_entry_id=x.id))
 AND NOT EXISTS(SELECT FROM attendance_marks m JOIN attendance_sessions s ON m.session_id=s.id
 WHERE m.learner_id=l.id AND s.date=d.today AND s.status<>'open' AND m.status IN ('present','late')
 AND {LATEST}) AS missing_class,
 ARRAY(SELECT DISTINCT ARRAY[g.id,g.legal_name] FROM guardian_relationships r
 JOIN people g ON g.id=r.guardian_person_id WHERE r.learner_person_id=l.person_id
 AND r.parental_responsibility AND r.pickup_right='allowed'
 AND d.today BETWEEN r.effective_from AND coalesce(r.effective_to,'infinity'::date)
 AND NOT EXISTS(SELECT FROM guardian_relationships z WHERE z.learner_person_id=l.person_id
 AND z.guardian_person_id=g.id AND z.pickup_right<>'allowed'
 AND d.today BETWEEN z.effective_from AND coalesce(z.effective_to,'infinity'::date))) AS guardians
FROM learners l JOIN people p ON p.id=l.person_id JOIN institutions i ON i.id=l.institution_id
CROSS JOIN LATERAL (SELECT (now() AT TIME ZONE i.time_zone)::date AS today,
 (now() AT TIME ZONE i.time_zone)::time AS local_time) d
CROSS JOIN LATERAL (
 SELECT max(t."end") AS finish FROM enrolments e JOIN subject_offerings o ON o.class_group_id=e.class_group_id
 JOIN timetable_slots t ON t.subject_offering_id=o.id JOIN academic_calendars a ON a.id=t.academic_year_id
 WHERE e.learner_id=l.id AND e.status='active' AND t.published AND t.weekday=extract(isodow FROM d.today)
 AND d.today BETWEEN e.effective_from AND coalesce(e.effective_to,'infinity'::date)
 AND d.today BETWEEN t.effective_from AND coalesce(t.effective_to,'infinity'::date)
 AND d.today BETWEEN a.starts_on AND a.ends_on
 AND NOT EXISTS (SELECT FROM jsonb_array_elements(a.holidays) h WHERE h->>'date'=d.today::text)
 AND (t.period_id IS NULL OR EXISTS (SELECT FROM jsonb_array_elements(a.periods) b WHERE b->>'id'=t.period_id
 AND d.today BETWEEN (b->>'startsOn')::date AND (b->>'endsOn')::date))
) bell
WHERE l.status='enrolled' AND l.retention_state='active' AND l.id=ANY(CAST(:learners AS varchar[]))
ORDER BY p.legal_name,l.id
""")  # noqa: S608


async def visible(auth: Authorized, learners: list[str]) -> list[DeskRow]:
    rows = []
    for r in (await auth.ctx.db.execute(_ROWS, {"learners": learners})).mappings():
        resource = Resource(group_id=r["group_id"], institution_id=r["institution_id"], campus_id=r["campus_id"])
        if not auth.grants.allows(PICKUP_VERIFY, resource):
            continue
        guardians = [] if r["blocked"] or r["collected"] else [Collector(id=k, name=v) for k, v in r["guardians"]]
        rows.append(
            DeskRow(
                learner_id=r["learner_id"],
                name=r["name"],
                day=r["day"],
                dismissal=r["dismissal"],
                guardians=guardians,
                collected=r["collected"],
                overdue=bool(r["overdue"]) and not r["collected"],
                missing_pass=r["missing_pass"],
                missing_class=r["missing_class"],
            )
        )
    return rows


async def listing(auth: Authorized, page: PageQuery) -> Page[DeskRow]:
    await own_active_staff(auth)
    # Only calculate exceptions and read guardian data for the current authorised page.
    candidates = await auth.ctx.db.execute(
        sa.text("""
        SELECT l.id,l.campus_id,l.institution_id,i.group_id FROM learners l
        JOIN institutions i ON i.id=l.institution_id JOIN people p ON p.id=l.person_id
        WHERE l.status='enrolled' AND l.retention_state='active' ORDER BY p.legal_name,l.id
    """)
    )
    ids = [
        r.id
        for r in candidates
        if auth.grants.allows(
            PICKUP_VERIFY, Resource(group_id=r.group_id, institution_id=r.institution_id, campus_id=r.campus_id)
        )
    ]
    rows = await visible(auth, ids[page.offset : page.offset + page.page_size])
    return Page.of(rows, len(ids), page)


async def record(writer: Writer, data: Attempt) -> Receipt:
    ctx = writer.auth.ctx
    db = ctx.db
    release = isinstance(data, Release)
    rows = await visible(writer.auth, [data.learner_id])
    if not rows:
        raise not_found()
    row = rows[0]
    existing = await db.scalar(sa.select(Handover).where(Handover.client_id == data.client_id))
    if existing:
        if (
            release
            or existing.guardian_id
            or existing.staff_id != writer.staff_id
            or existing.device_id != data.device_id
            or existing.learner_id != data.learner_id
            or existing.day != data.day
        ):
            raise conflict()
        return Receipt(released=False, collected=row.collected)
    guardian = None
    if isinstance(data, Release):
        if (
            not data.identity_confirmed
            or row.day != data.day
            or data.dismissal != row.dismissal
            or row.collected
            or data.guardian_id not in {g.id for g in row.guardians}
        ):
            raise conflict()
        guardian = data.guardian_id
    elif data.day > row.day:
        raise conflict()
    action = Handover(
        id=str(uuid4()),
        tenant_id=ctx.tenant.tenant_id,
        learner_id=data.learner_id,
        staff_id=writer.staff_id,
        guardian_id=guardian,
        device_id=data.device_id,
        client_id=data.client_id,
        day=data.day,
        dismissal=row.dismissal if release else None,
        at=datetime.now(UTC),
    )
    db.add(action)
    try:
        await writer.audit(
            "gatePickup", "released" if release else "attempted", action.id, "learnerId", "day", "guardianId"
        )
    except IntegrityError:
        raise conflict() from None
    return Receipt(released=release, collected=row.collected or release)
