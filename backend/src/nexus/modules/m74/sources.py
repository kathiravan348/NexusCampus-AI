"""The rows behind each report source (D287), under the row rules of the source module.

Every query names its columns as the fields in `datasets.py`, plus `row_place`: the id that `_reach` checks against the
places of the reader's right (NEX-858). `:own_rows` limits a person who sees only their own rows there. Row security
limits all of them to the tenant.
"""

from collections.abc import Callable
from typing import Any

from sqlalchemy import (
    BigInteger,
    ColumnElement,
    Date,
    Select,
    String,
    Subquery,
    bindparam,
    column,
    or_,
    select,
    text,
    true,
)
from sqlalchemy.dialects.postgresql import ARRAY

from nexus.core.errors import ApiError
from nexus.core.permissions import Authorized
from nexus.modules.m01.places import in_places
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m12.places import applications_at
from nexus.modules.m15.places import classes_at, learners_at, offerings_at
from nexus.modules.m17.latest import LATEST
from nexus.modules.m17.places import sessions_at
from nexus.modules.m17.service import family_learners, is_staff
from nexus.modules.m39.models import CatalogueRecord, LibraryCopy
from nexus.modules.m49.service import MANAGE as STAFF_MANAGE
from nexus.modules.m49.service import own_staff
from nexus.modules.m52.service import routes_at
from nexus.modules.m74.datasets import Dataset

TYPES: dict[str, Any] = {"date": Date(), "integer": BigInteger(), "minor_units": BigInteger()}

# One row per learner, day and class, from registers that were handed in.
ATTENDANCE = f"""
    SELECT s.date, c.name AS "classGroup",
        CASE WHEN m.status IN ('present', 'late', 'remote') THEN 1 ELSE 0 END AS "attendedCount",
        1 AS "learnerCount", coalesce(p.preferred_name, p.legal_name) AS "learnerDisplayName", s.id AS row_place
    FROM attendance_marks m
    JOIN attendance_sessions s ON s.id = m.session_id AND s.status IN ('submitted', 'locked')
    JOIN learners l ON l.id = m.learner_id
    JOIN people p ON p.id = l.person_id
    LEFT JOIN timetable_slots t ON t.id = s.timetable_slot_id AND t.published
    LEFT JOIN subject_offerings o ON o.id = t.subject_offering_id
    LEFT JOIN class_groups c ON c.id = coalesce(s.class_group_id, o.class_group_id)
    WHERE (CAST(:own_rows AS varchar[]) IS NULL OR m.learner_id = ANY(:own_rows)) AND {LATEST}
"""  # noqa: S608

ENROLMENT = """
    SELECT y.academic_year AS "academicYear", c.name AS "classGroup", c.capacity,
        (SELECT count(*) FROM enrolments e WHERE e.class_group_id = c.id AND e.status = 'active'
            AND (CAST(:own_rows AS varchar[]) IS NULL OR e.learner_id = ANY(:own_rows))) AS "learnerCount",
        c.id AS row_place
    FROM class_groups c JOIN academic_calendars y ON y.id = c.academic_year_id
    WHERE CAST(:own_rows AS varchar[]) IS NULL
"""

# One row per member of staff and working day.
STAFF = """
    SELECT d.date, job.department,
        CASE WHEN d.status IN ('present', 'late', 'half_day') THEN 1 ELSE 0 END AS "attendedCount", 1 AS "staffCount",
        d.staff_profile_id AS row_place
    FROM staff_attendance_days d
    LEFT JOIN LATERAL (
        SELECT p.department FROM staff_employments e JOIN positions p ON p.id = e.position_id
        WHERE e.staff_profile_id = d.staff_profile_id AND e.start_date <= d.date
            AND (e.end_date IS NULL OR e.end_date >= d.date)
        ORDER BY e.start_date DESC, e.id LIMIT 1
    ) job ON true
    WHERE d.status IN ('present', 'late', 'half_day', 'absent', 'on_leave')
        AND (CAST(:own_rows AS varchar[]) IS NULL OR d.staff_profile_id = ANY(:own_rows))
"""

# Money received fills the lines of an invoice in their order. What a payment gave to each invoice is on record since
# 0135; an older payment fills its invoices by due date, as the cashier rule does. The last line takes whatever is left
# over, so the sum is always the money received.
_LINES = """
    lines AS (
        SELECT i.id AS invoice_id, i.learner_id, i.currency, i.issued_on, i.paid, i.status, h.name AS head,
            sum(n.net) OVER w AS upto, sum(n.net) OVER w - n.net AS after,
            n.at = jsonb_array_length(i.lines) AS last
        FROM fee_invoices i
        CROSS JOIN LATERAL (
            SELECT line ->> 'feeHeadId' AS head_id, at,
                (line ->> 'amount')::bigint - (line ->> 'discount')::bigint + (line ->> 'tax')::bigint AS net
            FROM jsonb_array_elements(i.lines) WITH ORDINALITY AS x(line, at)
        ) n
        LEFT JOIN fee_heads h ON h.id = n.head_id
        WINDOW w AS (PARTITION BY i.id ORDER BY n.at)
    )"""
COLLECTED = f"""
    WITH split AS (
        SELECT payment_id, invoice_id, amount FROM fee_payment_allocations
        UNION ALL
        SELECT payment_id, invoice_id, least(amount - before, total) FROM (
            SELECT p.id AS payment_id, i.id AS invoice_id, p.amount, i.total,
                coalesce(sum(i.total) OVER (PARTITION BY p.id ORDER BY i.due_on, i.id
                    ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0) AS before
            FROM fee_payments p JOIN fee_invoices i ON i.id = ANY(p.invoice_ids)
            WHERE NOT EXISTS (SELECT 1 FROM fee_payment_allocations a WHERE a.payment_id = p.id)
        ) old WHERE amount > before
    ), paid AS (
        SELECT s.invoice_id, p.received_at, s.amount,
            sum(s.amount) OVER (PARTITION BY s.invoice_id ORDER BY p.received_at, p.id) AS upto
        FROM split s JOIN fee_payments p ON p.id = s.payment_id WHERE p.status = 'succeeded'
    ), {_LINES}
    SELECT (a.received_at AT TIME ZONE n.time_zone)::date AS date, l.head AS "feeHead", l.currency,
        CAST(CASE WHEN l.last THEN a.upto ELSE least(a.upto, l.upto) END - greatest(a.upto - a.amount, l.after)
            AS bigint) AS "collectedMinor",
        CAST(NULL AS bigint) AS "feesOutstandingMinor", l.learner_id AS row_place
    FROM paid a JOIN lines l ON l.invoice_id = a.invoice_id
    JOIN learners r ON r.id = l.learner_id JOIN institutions n ON n.id = r.institution_id
    WHERE a.upto > l.after AND (l.last OR a.upto - a.amount < l.upto)
"""  # noqa: S608
# Rows of open invoices are added only when a report asks for the open amount, which needs its own right.
OUTSTANDING = f"""
    UNION ALL (
        WITH {_LINES}
        SELECT issued_on, head, currency, CAST(NULL AS bigint), CAST(upto - greatest(after, paid) AS bigint),
            learner_id
        FROM lines WHERE status IN ('issued', 'part_paid') AND upto > paid AND upto > after
    )
"""  # noqa: S608


# One row per learner with an entry in an assessment. The mark is a whole percentage of the highest mark.
MARKS = """
    SELECT a.due_on AS date, c.name AS "classGroup", b.name AS subject,
        CASE WHEN m.marks IS NULL THEN 0 ELSE 1 END AS "markedCount",
        CASE WHEN m.absent THEN 1 ELSE 0 END AS "missedCount",
        CAST(round(m.marks * 100 / nullif(a.max_marks, 0)) AS bigint) AS "markPercent",
        a.subject_offering_id AS row_place
    FROM mark_entries m JOIN assessments a ON a.id = m.assessment_id
    JOIN subject_offerings o ON o.id = a.subject_offering_id
    JOIN subjects b ON b.id = o.subject_id JOIN class_groups c ON c.id = o.class_group_id
"""
EXAM_SEATS = """
    SELECT p.date, e.name AS exam, c.name AS "classGroup", b.name AS subject, 1 AS "seatCount",
        t.learner_id AS row_place
    FROM seat_assignments t JOIN exam_papers p ON p.id = t.exam_paper_id JOIN exams e ON e.id = p.exam_id
    JOIN subject_offerings o ON o.id = p.subject_offering_id
    JOIN subjects b ON b.id = o.subject_id JOIN class_groups c ON c.id = o.class_group_id
"""
# One row per application that was handed in, on the day it was handed in.
ADMISSIONS = """
    SELECT (a.submitted_at AT TIME ZONE n.time_zone)::date AS date, g.name AS program, 1 AS "applicationCount",
        CASE WHEN a.status IN ('offered', 'accepted', 'enrolled') THEN 1 ELSE 0 END AS "offeredCount",
        CASE WHEN a.status = 'enrolled' THEN 1 ELSE 0 END AS "enrolledCount",
        CASE WHEN a.status = 'rejected' THEN 1 ELSE 0 END AS "rejectedCount",
        CASE WHEN a.status = 'withdrawn' THEN 1 ELSE 0 END AS "withdrawnCount", a.id AS row_place
    FROM applications a JOIN programs g ON g.id = a.program_id JOIN institutions n ON n.id = a.institution_id
    WHERE a.submitted_at IS NOT NULL
"""
TRIPS = """
    SELECT t.date, r.name AS route, 1 AS "tripCount",
        CASE WHEN t.status = 'completed' THEN 1 ELSE 0 END AS "completedCount",
        CASE WHEN t.status = 'cancelled' THEN 1 ELSE 0 END AS "cancelledCount",
        CASE WHEN t.delay_minutes > 0 THEN 1 ELSE 0 END AS "lateCount",
        coalesce(t.delay_minutes, 0) AS "delayMinutes", t.route_id AS row_place
    FROM transport_trips t JOIN transport_routes r ON r.id = t.route_id
"""
# No borrower and no title: what a person reads is private.
LOANS = """
    SELECT (l.issued_at AT TIME ZONE n.time_zone)::date AS date, u.name AS campus, 1 AS "loanCount",
        CASE WHEN l.status = 'returned' THEN 1 ELSE 0 END AS "returnedCount",
        CASE WHEN l.status IN ('active', 'overdue') AND l.due_on < (now() AT TIME ZONE n.time_zone)::date
            THEN 1 ELSE 0 END AS "overdueCount", l.copy_id AS row_place
    FROM loans l JOIN library_copies k ON k.id = l.copy_id JOIN catalogue_records r ON r.id = k.record_id
    JOIN institutions n ON n.id = r.institution_id LEFT JOIN campuses u ON u.id = k.campus_id
"""
QUERIES = {
    "attendance_daily": ATTENDANCE,
    "enrolment_summary": ENROLMENT,
    "staff_attendance": STAFF,
    "fee_collections": COLLECTED,
    "assessment_marks": MARKS,
    "exam_seats": EXAM_SEATS,
    "admissions": ADMISSIONS,
    "transport_trips": TRIPS,
    "library_loans": LOANS,
}


async def _own_rows(auth: Authorized, dataset: Dataset) -> list[str] | None:
    """Ids this person is limited to in the source module; None when the places of their right decide."""
    if dataset.module == "M17" and not await is_staff(auth):
        try:
            return sorted(await family_learners(auth))
        except ApiError:
            return []
    if dataset.module == "M49" and not auth.grants.has(STAFF_MANAGE):
        own = await own_staff(auth)
        return [] if own is None else [own]
    return None


#: Rows at the places of a right, by the rule of the lists of the module.
ROWS_AT: dict[str, Callable[[Authorized, str], Select[str]]] = {
    "attendance_daily": sessions_at,
    "enrolment_summary": classes_at,
    "fee_collections": learners_at,
    "assessment_marks": offerings_at,
    "exam_seats": learners_at,
    "admissions": applications_at,
    "transport_trips": routes_at,
}


def _reach(auth: Authorized, dataset: Dataset, place: ColumnElement[Any]) -> ColumnElement[bool]:
    """Rows at the places of the right that opens the source, by the rule of the module's own lists."""
    right = dataset.permission
    if dataset.code == "staff_attendance":
        here = in_places(auth, STAFF_MANAGE, RoleProfile.institution_id, RoleProfile.campus_id)
        return place.in_(select(RoleProfile.id).where(here))
    if dataset.code == "library_loans":
        here = in_places(auth, right, CatalogueRecord.institution_id, LibraryCopy.campus_id)
        copies = select(LibraryCopy.id).join(CatalogueRecord, CatalogueRecord.id == LibraryCopy.record_id)
        return place.in_(copies.where(here))
    return place.in_(ROWS_AT[dataset.code](auth, right))


async def source(auth: Authorized, dataset: Dataset, used: set[str]) -> Subquery:
    sql, own = QUERIES[dataset.code], await _own_rows(auth, dataset)
    owed = "feesOutstandingMinor" in used
    query = text(f"({sql}){OUTSTANDING}" if owed else sql)
    if ":own_rows" in sql:
        query = query.bindparams(bindparam("own_rows", own, type_=ARRAY(String(128))))
    # Only fields that are open to this person exist for the report.
    columns = [column(field.key, TYPES.get(field.type, String())) for field in dataset.fields]
    rows = query.columns(*columns, column("row_place", String())).subquery("rows")
    here = true() if own is not None else _reach(auth, dataset, rows.c.row_place)
    if owed:  # the open amount follows the places of its own right too
        managed = rows.c.row_place.in_(learners_at(auth, "m18.fees.manage"))
        here = here & or_(rows.c.feesOutstandingMinor.is_(None), managed)
    return select(*(rows.c[field.key] for field in dataset.fields)).where(here).subquery("source")
