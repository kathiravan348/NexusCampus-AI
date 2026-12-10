"""M49 shifts, assignments, clock events, attendance days and leave with forced RLS (NEX-441).

Staff leave reasons hold `v1:` ciphertext only, sealed under the tenant's `field_health` key (D175).
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0075_staff_attendance"
down_revision: str | None = "0074_recruitment"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


TABLES = (
    "shifts",
    "shift_assignments",
    "staff_clock_events",
    "staff_attendance_days",
    "leave_types",
    "leave_policies",
    "leave_balances",
    "staff_leave_requests",
)
INSERTED = ("staff_clock_events", "staff_leave_requests")  # NEX-465 writes


def upgrade() -> None:
    op.execute(
        """
        CREATE FUNCTION m49_weekdays_valid(days smallint[]) RETURNS boolean
        LANGUAGE sql IMMUTABLE AS $$
          SELECT cardinality(days) BETWEEN 1 AND 7 AND coalesce(array_ndims(days), 1) = 1
            AND days <@ ARRAY[1, 2, 3, 4, 5, 6, 7]::smallint[]
            AND cardinality(days) = (SELECT count(DISTINCT d) FROM unnest(days) AS ref(d))
        $$
        """
    )
    op.create_table(
        "leave_types",
        sa.Column("code", sa.String(length=32), nullable=False),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("paid", sa.Boolean(), nullable=False),
        sa.Column("requires_document", sa.Boolean(), nullable=False),
        sa.Column("sensitive", sa.Boolean(), nullable=False),
        sa.Column("half_day_allowed", sa.Boolean(), nullable=False),
        sa.Column("active", sa.Boolean(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("code ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$'", name=op.f("ck_leave_types_code_valid")),
        sa.CheckConstraint("length(btrim(name)) BETWEEN 1 AND 200", name=op.f("ck_leave_types_name_valid")),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_leave_types_updated_at_valid")),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f("fk_leave_types_tenant_id_tenants")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_leave_types")),
        sa.UniqueConstraint("id", "tenant_id", name="uq_leave_types_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "code", name="uq_leave_types_code"),
    )
    op.create_index(op.f("ix_leave_types_tenant_id"), "leave_types", ["tenant_id"], unique=False)
    op.create_table(
        "leave_policies",
        sa.Column("leave_type_id", sa.String(length=128), nullable=False),
        sa.Column("employment_types", postgresql.ARRAY(sa.String(length=16)), nullable=False),
        sa.Column("accrual", sa.String(length=16), nullable=False),
        sa.Column("days_per_year", sa.Numeric(precision=6, scale=1), nullable=False),
        sa.Column("carry_forward_max", sa.Numeric(precision=6, scale=1), nullable=False),
        sa.Column("effective_from", sa.Date(), nullable=False),
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("accrual IN ('annual_grant', 'monthly')", name=op.f("ck_leave_policies_accrual_valid")),
        sa.CheckConstraint(
            "cardinality(employment_types) >= 1 AND m29_ids_valid(employment_types, 5)"
            " AND employment_types <@ ARRAY['permanent', 'fixed_term', 'part_time', 'visiting', 'contract']::varchar[]",
            name=op.f("ck_leave_policies_employment_types_valid"),
        ),
        sa.CheckConstraint(
            "carry_forward_max >= 0 AND carry_forward_max <= 365"
            " AND carry_forward_max * 2 = trunc(carry_forward_max * 2)",
            name=op.f("ck_leave_policies_carry_forward_max_valid"),
        ),
        sa.CheckConstraint(
            "days_per_year >= 0 AND days_per_year <= 365 AND days_per_year * 2 = trunc(days_per_year * 2)",
            name=op.f("ck_leave_policies_days_per_year_valid"),
        ),
        sa.ForeignKeyConstraint(
            ["leave_type_id", "tenant_id"],
            ["leave_types.id", "leave_types.tenant_id"],
            name=op.f("fk_leave_policies_leave_type_id_tenant_id_leave_types"),
        ),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f("fk_leave_policies_tenant_id_tenants")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_leave_policies")),
    )
    op.create_index(op.f("ix_leave_policies_tenant_id"), "leave_policies", ["tenant_id"], unique=False)
    op.create_table(
        "leave_balances",
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("staff_profile_id", sa.String(length=128), nullable=False),
        sa.Column("leave_type_id", sa.String(length=128), nullable=False),
        sa.Column("year", sa.Integer(), nullable=False),
        sa.Column("granted", sa.Numeric(precision=6, scale=1), nullable=False),
        sa.Column("carried_forward", sa.Numeric(precision=6, scale=1), nullable=False),
        sa.Column("taken", sa.Numeric(precision=6, scale=1), nullable=False),
        sa.Column("pending", sa.Numeric(precision=6, scale=1), nullable=False),
        sa.Column("available", sa.Numeric(precision=7, scale=1), nullable=False),
        sa.CheckConstraint(
            "available = granted + carried_forward - taken - pending", name=op.f("ck_leave_balances_available_valid")
        ),
        sa.CheckConstraint(
            "carried_forward >= 0 AND carried_forward * 2 = trunc(carried_forward * 2)",
            name=op.f("ck_leave_balances_carried_forward_valid"),
        ),
        sa.CheckConstraint(
            "granted >= 0 AND granted * 2 = trunc(granted * 2)", name=op.f("ck_leave_balances_granted_valid")
        ),
        sa.CheckConstraint(
            "pending >= 0 AND pending * 2 = trunc(pending * 2)", name=op.f("ck_leave_balances_pending_valid")
        ),
        sa.CheckConstraint("taken >= 0 AND taken * 2 = trunc(taken * 2)", name=op.f("ck_leave_balances_taken_valid")),
        sa.CheckConstraint("year BETWEEN 2000 AND 2100", name=op.f("ck_leave_balances_year_valid")),
        sa.ForeignKeyConstraint(
            ["leave_type_id", "tenant_id"],
            ["leave_types.id", "leave_types.tenant_id"],
            name=op.f("fk_leave_balances_leave_type_id_tenant_id_leave_types"),
        ),
        sa.ForeignKeyConstraint(
            ["staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
            name=op.f("fk_leave_balances_staff_profile_id_tenant_id_role_profiles"),
        ),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f("fk_leave_balances_tenant_id_tenants")),
        sa.PrimaryKeyConstraint(
            "tenant_id", "staff_profile_id", "leave_type_id", "year", name=op.f("pk_leave_balances")
        ),
    )
    op.create_table(
        "shifts",
        sa.Column("institution_id", sa.String(length=128), nullable=False),
        sa.Column("campus_id", sa.String(length=128), nullable=True),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("starts_at", sa.String(length=5), nullable=False),
        sa.Column("ends_at", sa.String(length=5), nullable=False),
        sa.Column("break_minutes", sa.Integer(), nullable=False),
        sa.Column("grace_minutes", sa.Integer(), nullable=False),
        sa.Column("weekdays", postgresql.ARRAY(sa.SmallInteger()), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint(
            "starts_at ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND ends_at ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'"
            " AND starts_at <> ends_at",
            name=op.f("ck_shifts_times_valid"),
        ),
        sa.CheckConstraint("break_minutes BETWEEN 0 AND 240", name=op.f("ck_shifts_break_valid")),
        sa.CheckConstraint("grace_minutes BETWEEN 0 AND 60", name=op.f("ck_shifts_grace_valid")),
        sa.CheckConstraint("length(btrim(name)) BETWEEN 1 AND 200", name=op.f("ck_shifts_name_valid")),
        sa.CheckConstraint("m49_weekdays_valid(weekdays)", name=op.f("ck_shifts_weekdays_valid")),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_shifts_updated_at_valid")),
        sa.ForeignKeyConstraint(
            ["campus_id", "tenant_id"],
            ["campuses.id", "campuses.tenant_id"],
            name=op.f("fk_shifts_campus_id_tenant_id_campuses"),
        ),
        sa.ForeignKeyConstraint(
            ["institution_id", "tenant_id"],
            ["institutions.id", "institutions.tenant_id"],
            name=op.f("fk_shifts_institution_id_tenant_id_institutions"),
        ),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f("fk_shifts_tenant_id_tenants")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_shifts")),
        sa.UniqueConstraint("id", "tenant_id", name="uq_shifts_ref_tenant"),
    )
    op.create_index(op.f("ix_shifts_tenant_id"), "shifts", ["tenant_id"], unique=False)
    op.create_table(
        "staff_clock_events",
        sa.Column("client_id", sa.Uuid(), nullable=False),
        sa.Column("staff_profile_id", sa.String(length=128), nullable=False),
        sa.Column("kind", sa.String(length=8), nullable=False),
        sa.Column("at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("method", sa.String(length=16), nullable=False),
        sa.Column("device_id", sa.String(length=128), nullable=True),
        sa.Column("recorded_by_staff_profile_id", sa.String(length=128), nullable=True),
        sa.Column("manual_reason", sa.String(length=300), nullable=True),
        sa.Column("geofence", sa.String(length=16), nullable=False),
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint(
            "(method = 'manual') = (recorded_by_staff_profile_id IS NOT NULL)"
            " AND (method = 'manual') = (manual_reason IS NOT NULL)",
            name=op.f("ck_staff_clock_events_manual_valid"),
        ),
        sa.CheckConstraint(
            "geofence IN ('inside', 'outside', 'not_checked')", name=op.f("ck_staff_clock_events_geofence_valid")
        ),
        sa.CheckConstraint("kind IN ('in', 'out')", name=op.f("ck_staff_clock_events_kind_valid")),
        sa.CheckConstraint(
            "method IN ('app', 'kiosk_qr', 'nfc', 'manual')", name=op.f("ck_staff_clock_events_method_valid")
        ),
        sa.CheckConstraint(
            "manual_reason IS NULL OR length(btrim(manual_reason)) BETWEEN 1 AND 300",
            name=op.f("ck_staff_clock_events_reason_valid"),
        ),
        sa.ForeignKeyConstraint(
            ["recorded_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
            name=op.f("fk_staff_clock_events_recorded_by_staff_profile_id_tenant_id_role_profiles"),
        ),
        sa.ForeignKeyConstraint(
            ["staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
            name=op.f("fk_staff_clock_events_staff_profile_id_tenant_id_role_profiles"),
        ),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f("fk_staff_clock_events_tenant_id_tenants")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_staff_clock_events")),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_staff_clock_events_client"),
    )
    op.create_index("ix_staff_clock_events_staff", "staff_clock_events", ["staff_profile_id"], unique=False)
    op.create_index(op.f("ix_staff_clock_events_tenant_id"), "staff_clock_events", ["tenant_id"], unique=False)
    op.create_table(
        "staff_leave_requests",
        sa.Column("staff_profile_id", sa.String(length=128), nullable=False),
        sa.Column("leave_type_id", sa.String(length=128), nullable=False),
        sa.Column("from", sa.Date(), nullable=False),
        sa.Column("to", sa.Date(), nullable=False),
        sa.Column("half_day", sa.String(length=16), nullable=False),
        sa.Column("days", sa.Numeric(precision=6, scale=1), nullable=False),
        sa.Column("reason", sa.String(), nullable=True),
        sa.Column("cover_needed", sa.Boolean(), nullable=False),
        sa.Column("document", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("decided_by_staff_profile_id", sa.String(length=128), nullable=True),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("decision_note", sa.String(length=500), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint(
            "(status IN ('approved', 'rejected')) = (decided_by_staff_profile_id IS NOT NULL)"
            " AND (status IN ('approved', 'rejected')) = (decided_at IS NOT NULL)",
            name=op.f("ck_staff_leave_requests_decided_valid"),
        ),
        sa.CheckConstraint(
            "document IS NULL OR jsonb_typeof(document) = 'object'", name=op.f("ck_staff_leave_requests_document_valid")
        ),
        sa.CheckConstraint(
            "half_day IN ('none', 'first_half', 'second_half')", name=op.f("ck_staff_leave_requests_half_day_valid")
        ),
        sa.CheckConstraint("reason IS NULL OR reason LIKE 'v1:%%'", name=op.f("ck_staff_leave_requests_reason_sealed")),
        sa.CheckConstraint(
            "status <> 'rejected' OR length(btrim(coalesce(decision_note, ''))) > 0",
            name=op.f("ck_staff_leave_requests_rejection_note"),
        ),
        sa.CheckConstraint(
            "status IN ('pending', 'approved', 'rejected', 'cancelled')",
            name=op.f("ck_staff_leave_requests_status_valid"),
        ),
        sa.CheckConstraint('"to" >= "from"', name=op.f("ck_staff_leave_requests_dates_valid")),
        sa.CheckConstraint(
            "days >= 0.5 AND days <= 365 AND days * 2 = trunc(days * 2)",
            name=op.f("ck_staff_leave_requests_days_valid"),
        ),
        sa.CheckConstraint(
            "decision_note IS NULL OR length(decision_note) <= 500",
            name=op.f("ck_staff_leave_requests_decision_note_valid"),
        ),
        sa.CheckConstraint(
            'half_day = \'none\' OR "from" = "to"', name=op.f("ck_staff_leave_requests_half_day_one_date")
        ),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_staff_leave_requests_updated_at_valid")),
        sa.ForeignKeyConstraint(
            ["decided_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
            name=op.f("fk_staff_leave_requests_decided_by_staff_profile_id_tenant_id_role_profiles"),
        ),
        sa.ForeignKeyConstraint(
            ["leave_type_id", "tenant_id"],
            ["leave_types.id", "leave_types.tenant_id"],
            name=op.f("fk_staff_leave_requests_leave_type_id_tenant_id_leave_types"),
        ),
        sa.ForeignKeyConstraint(
            ["staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
            name=op.f("fk_staff_leave_requests_staff_profile_id_tenant_id_role_profiles"),
        ),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f("fk_staff_leave_requests_tenant_id_tenants")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_staff_leave_requests")),
    )
    op.create_index("ix_staff_leave_requests_staff", "staff_leave_requests", ["staff_profile_id"], unique=False)
    op.create_index(op.f("ix_staff_leave_requests_tenant_id"), "staff_leave_requests", ["tenant_id"], unique=False)
    op.create_table(
        "shift_assignments",
        sa.Column("staff_profile_id", sa.String(length=128), nullable=False),
        sa.Column("shift_id", sa.String(length=128), nullable=False),
        sa.Column("effective_from", sa.Date(), nullable=False),
        sa.Column("effective_to", sa.Date(), nullable=True),
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint(
            "effective_to IS NULL OR effective_to >= effective_from", name=op.f("ck_shift_assignments_dates_valid")
        ),
        sa.ForeignKeyConstraint(
            ["shift_id", "tenant_id"],
            ["shifts.id", "shifts.tenant_id"],
            name=op.f("fk_shift_assignments_shift_id_tenant_id_shifts"),
        ),
        sa.ForeignKeyConstraint(
            ["staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
            name=op.f("fk_shift_assignments_staff_profile_id_tenant_id_role_profiles"),
        ),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f("fk_shift_assignments_tenant_id_tenants")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_shift_assignments")),
    )
    op.create_index("ix_shift_assignments_staff", "shift_assignments", ["staff_profile_id"], unique=False)
    op.create_index(op.f("ix_shift_assignments_tenant_id"), "shift_assignments", ["tenant_id"], unique=False)
    op.create_table(
        "staff_attendance_days",
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("staff_profile_id", sa.String(length=128), nullable=False),
        sa.Column("date", sa.Date(), nullable=False),
        sa.Column("shift_id", sa.String(length=128), nullable=True),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("first_in_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_out_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("worked_minutes", sa.Integer(), nullable=False),
        sa.Column("late_minutes", sa.Integer(), nullable=False),
        sa.CheckConstraint(
            "late_minutes >= 0 AND (late_minutes = 0 OR status = 'late')",
            name=op.f("ck_staff_attendance_days_late_valid"),
        ),
        sa.CheckConstraint(
            "status IN ('present', 'late', 'half_day', 'absent', 'on_leave', 'holiday', 'weekly_off')",
            name=op.f("ck_staff_attendance_days_status_valid"),
        ),
        sa.CheckConstraint(
            "first_in_at IS NULL OR last_out_at IS NULL OR last_out_at >= first_in_at",
            name=op.f("ck_staff_attendance_days_times_valid"),
        ),
        sa.CheckConstraint("worked_minutes BETWEEN 0 AND 1440", name=op.f("ck_staff_attendance_days_worked_valid")),
        sa.ForeignKeyConstraint(
            ["shift_id", "tenant_id"],
            ["shifts.id", "shifts.tenant_id"],
            name=op.f("fk_staff_attendance_days_shift_id_tenant_id_shifts"),
        ),
        sa.ForeignKeyConstraint(
            ["staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
            name=op.f("fk_staff_attendance_days_staff_profile_id_tenant_id_role_profiles"),
        ),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f("fk_staff_attendance_days_tenant_id_tenants")),
        sa.PrimaryKeyConstraint("tenant_id", "staff_profile_id", "date", name=op.f("pk_staff_attendance_days")),
    )
    for table in TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON {table} "
            "USING (tenant_id = current_setting('app.tenant_id', true)) "
            "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
        )
        verbs = "SELECT, INSERT, UPDATE" if table in INSERTED else "SELECT, UPDATE"
        op.execute(f"GRANT {verbs} ON {table} TO nexus_app")


def downgrade() -> None:
    op.drop_table("staff_attendance_days")
    op.drop_index(op.f("ix_shift_assignments_tenant_id"), table_name="shift_assignments")
    op.drop_index("ix_shift_assignments_staff", table_name="shift_assignments")
    op.drop_table("shift_assignments")
    op.drop_index(op.f("ix_staff_leave_requests_tenant_id"), table_name="staff_leave_requests")
    op.drop_index("ix_staff_leave_requests_staff", table_name="staff_leave_requests")
    op.drop_table("staff_leave_requests")
    op.drop_index(op.f("ix_staff_clock_events_tenant_id"), table_name="staff_clock_events")
    op.drop_index("ix_staff_clock_events_staff", table_name="staff_clock_events")
    op.drop_table("staff_clock_events")
    op.drop_index(op.f("ix_shifts_tenant_id"), table_name="shifts")
    op.drop_table("shifts")
    op.drop_table("leave_balances")
    op.drop_index(op.f("ix_leave_policies_tenant_id"), table_name="leave_policies")
    op.drop_table("leave_policies")
    op.drop_index(op.f("ix_leave_types_tenant_id"), table_name="leave_types")
    op.drop_table("leave_types")
    op.execute("DROP FUNCTION m49_weekdays_valid(smallint[])")
