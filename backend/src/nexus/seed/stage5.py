"""Stage 5 demo fixtures, written under the caller's tenant scope."""

from sqlalchemy import Connection, column, table
from sqlalchemy.dialects.postgresql import JSONB, insert

from nexus.seed.stage3 import _JSON, Row, Sealer, _columns, _snake, _upsert

# Parents first. Cover requests depend on leave requests and the Stage 3 timetable.
STAGE5_TABLES = (
    ("positions", "positions"),
    ("staffEmployments", "staff_employments"),
    ("onboardingTasks", "onboarding_tasks"),
    ("jobPosts", "job_posts"),
    ("applicants", "applicants"),
    ("cvScreeningSuggestions", "cv_screening_suggestions"),
    ("interviews", "interviews"),
    ("offers", "offers"),
    ("shifts", "shifts"),
    ("shiftAssignments", "shift_assignments"),
    ("staffClockEvents", "staff_clock_events"),
    ("staffAttendanceDays", "staff_attendance_days"),
    ("leaveTypes", "leave_types"),
    ("leavePolicies", "leave_policies"),
    ("leaveBalances", "leave_balances"),
    ("staffLeaveRequests", "staff_leave_requests"),
    ("salaryStructures", "salary_structures"),
    ("payRuns", "pay_runs"),
    ("payslips", "payslips"),
    ("statutoryFilings", "statutory_filings"),
    ("bankPaymentFiles", "bank_payment_files"),
    ("payrollAnomalyFlags", "payroll_anomaly_flags"),
    ("appraisalCycles", "appraisal_cycles"),
    ("staffGoals", "staff_goals"),
    ("staffObservations", "staff_observations"),
    ("appraisalReviews", "appraisal_reviews"),
    ("pdCourses", "pd_courses"),
    ("staffCertifications", "staff_certifications"),
    ("appraisalAiSuggestions", "appraisal_ai_suggestions"),
    ("coverRequests", "cover_requests"),
    ("coverProposals", "cover_proposals"),
    ("coverAssignments", "cover_assignments"),
    ("coverFairnessRules", "cover_fairness_rules"),
)
STAGE5_TABLES_CHILD_FIRST = tuple(table for _, table in reversed(STAGE5_TABLES))

_COMPOSITE_KEYS = {
    "staff_attendance_days": ("tenant_id", "staff_profile_id", "date"),
    "leave_balances": ("tenant_id", "staff_profile_id", "leave_type_id", "year"),
}


def seed_stage5_globals(conn: Connection, data: Row) -> dict[str, int]:
    rows = data.get("payrollRulePacks", [])
    if not rows:
        return {}
    table = "payroll_rule_packs"
    columns = _columns(conn, table)
    for row in rows:
        _upsert(conn, table, columns, {_snake(key): value for key, value in row.items()})
    return {table: len(rows)}


def seed_stage5(conn: Connection, data: Row, tenant_id: str, sealer: Sealer) -> dict[str, int]:
    """Upsert one tenant's demo rows and return the number written per table."""
    counts: dict[str, int] = {}
    for key, table_name in STAGE5_TABLES:
        rows = [row for row in data.get(key, []) if row["tenantId"] == tenant_id]
        if not rows:
            continue
        columns = _columns(conn, table_name)
        destination = table(
            table_name,
            *(column(name, JSONB(none_as_null=True) if kind in _JSON else None) for name, kind in columns.items()),
        )
        keys = _COMPOSITE_KEYS.get(table_name, ("id",))
        for row in rows:
            record = {
                name: sealer.seal(tenant_id, table_name, name, value)
                for name, value in ((_snake(field), value) for field, value in row.items())
                if name in columns
            }
            insertion = insert(destination).values(record)
            # The migration role can bypass RLS, so a conflicting row also has to match the tenant.
            statement = insertion.on_conflict_do_update(
                index_elements=keys,
                set_={name: insertion.excluded[name] for name in record if name not in (*keys, "tenant_id")},
                where=destination.c.tenant_id == insertion.excluded.tenant_id,
            ).returning(destination.c.tenant_id)
            if conn.scalar(statement) is None:
                raise ValueError(f"Cannot seed {table_name}: a fixture ID belongs to a different tenant")
        counts[table_name] = len(rows)
    return counts
