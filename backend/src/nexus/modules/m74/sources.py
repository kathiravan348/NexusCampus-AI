"""The rows behind each report source (D287), under the row rules of the source module.

Every query names its columns as the fields in `datasets.py`. `:own_rows` limits a person who sees only their own rows
there. Row security limits all of them to the tenant.
"""

from typing import Any

from sqlalchemy import BigInteger, Date, String, Subquery, bindparam, column, text
from sqlalchemy.dialects.postgresql import ARRAY

from nexus.core.errors import ApiError
from nexus.core.permissions import Authorized
from nexus.modules.m17.service import family_learners, is_staff
from nexus.modules.m49.service import MANAGE as STAFF_MANAGE
from nexus.modules.m49.service import own_staff
from nexus.modules.m74.datasets import Dataset

TYPES: dict[str, Any] = {"date": Date(), "integer": BigInteger(), "minor_units": BigInteger()}

# One row per learner, day and class, from registers that were handed in.
ATTENDANCE = """
    SELECT s.date, c.name AS "classGroup",
        CASE WHEN m.status IN ('present', 'late', 'remote') THEN 1 ELSE 0 END AS "attendedCount",
        1 AS "learnerCount", coalesce(p.preferred_name, p.legal_name) AS "learnerDisplayName"
    FROM attendance_marks m
    JOIN attendance_sessions s ON s.id = m.session_id AND s.status IN ('submitted', 'locked')
    JOIN learners l ON l.id = m.learner_id
    JOIN people p ON p.id = l.person_id
    LEFT JOIN timetable_slots t ON t.id = s.timetable_slot_id AND t.published
    LEFT JOIN subject_offerings o ON o.id = t.subject_offering_id
    LEFT JOIN class_groups c ON c.id = coalesce(s.class_group_id, o.class_group_id)
    WHERE CAST(:own_rows AS varchar[]) IS NULL OR m.learner_id = ANY(:own_rows)
"""

ENROLMENT = """
    SELECT y.academic_year AS "academicYear", c.name AS "classGroup", c.capacity,
        (SELECT count(*) FROM enrolments e WHERE e.class_group_id = c.id AND e.status = 'active'
            AND (CAST(:own_rows AS varchar[]) IS NULL OR e.learner_id = ANY(:own_rows))) AS "learnerCount"
    FROM class_groups c JOIN academic_calendars y ON y.id = c.academic_year_id
    WHERE CAST(:own_rows AS varchar[]) IS NULL
"""

# One row per member of staff and working day.
STAFF = """
    SELECT d.date, job.department,
        CASE WHEN d.status IN ('present', 'late', 'half_day') THEN 1 ELSE 0 END AS "attendedCount", 1 AS "staffCount"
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
        CAST(NULL AS bigint) AS "feesOutstandingMinor"
    FROM paid a JOIN lines l ON l.invoice_id = a.invoice_id
    JOIN learners r ON r.id = l.learner_id JOIN institutions n ON n.id = r.institution_id
    WHERE a.upto > l.after AND (l.last OR a.upto - a.amount < l.upto)
"""  # noqa: S608
# Rows of open invoices are added only when a report asks for the open amount, which needs its own right.
OUTSTANDING = f"""
    UNION ALL (
        WITH {_LINES}
        SELECT issued_on, head, currency, CAST(NULL AS bigint), CAST(upto - greatest(after, paid) AS bigint)
        FROM lines WHERE status IN ('issued', 'part_paid') AND upto > paid AND upto > after
    )
"""  # noqa: S608


async def _own_rows(auth: Authorized, dataset: Dataset) -> list[str] | None:
    """Ids this person is limited to in the source module; None when they see every row there."""
    if dataset.module == "M17" and not await is_staff(auth):
        try:
            return sorted(await family_learners(auth))
        except ApiError:
            return []
    if dataset.module == "M49" and not auth.grants.has(STAFF_MANAGE):
        own = await own_staff(auth)
        return [] if own is None else [own]
    return None


async def source(auth: Authorized, dataset: Dataset, used: set[str]) -> Subquery:
    sql = {"attendance_daily": ATTENDANCE, "enrolment_summary": ENROLMENT, "staff_attendance": STAFF}.get(dataset.code)
    if sql is None:
        sql = f"({COLLECTED}){OUTSTANDING}" if "feesOutstandingMinor" in used else COLLECTED
        query = text(sql)
    else:
        query = text(sql).bindparams(
            bindparam("own_rows", await _own_rows(auth, dataset), type_=ARRAY(String(128))),
        )
    # Only fields that are open to this person exist for the report.
    columns = [column(field.key, TYPES.get(field.type, String())) for field in dataset.fields]
    return query.columns(*columns).subquery("source")
