"""M47 staff records: positions, employment and onboarding with tenant-bound references and forced RLS (NEX-439).

Only the last 4 digits of bank account and tax IDs are stored (D140 rule 3).
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0073_staff_records"
down_revision: str | None = "0072_stage5_access"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


TABLES = ("positions", "staff_employments", "onboarding_tasks")


def upgrade() -> None:
    op.create_table(
        "positions",
        sa.Column("institution_id", sa.String(length=128), nullable=False),
        sa.Column("campus_id", sa.String(length=128), nullable=True),
        sa.Column("code", sa.String(length=32), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("department", sa.String(length=100), nullable=False),
        sa.Column("employment_type", sa.String(length=16), nullable=False),
        sa.Column("headcount", sa.Integer(), nullable=False),
        sa.Column("filled_count", sa.Integer(), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("code ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$'", name=op.f("ck_positions_code_valid")),
        sa.CheckConstraint(
            "employment_type IN ('permanent', 'fixed_term', 'part_time', 'visiting', 'contract')",
            name=op.f("ck_positions_employment_type_valid"),
        ),
        sa.CheckConstraint("status IN ('open', 'frozen', 'closed')", name=op.f("ck_positions_status_valid")),
        sa.CheckConstraint("filled_count BETWEEN 0 AND headcount", name=op.f("ck_positions_filled_count_valid")),
        sa.CheckConstraint("headcount BETWEEN 1 AND 500", name=op.f("ck_positions_headcount_valid")),
        sa.CheckConstraint("length(btrim(department)) BETWEEN 1 AND 100", name=op.f("ck_positions_department_valid")),
        sa.CheckConstraint("length(btrim(title)) BETWEEN 1 AND 200", name=op.f("ck_positions_title_valid")),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_positions_updated_at_valid")),
        sa.ForeignKeyConstraint(
            ["campus_id", "tenant_id"],
            ["campuses.id", "campuses.tenant_id"],
            name=op.f("fk_positions_campus_id_tenant_id_campuses"),
        ),
        sa.ForeignKeyConstraint(
            ["institution_id", "tenant_id"],
            ["institutions.id", "institutions.tenant_id"],
            name=op.f("fk_positions_institution_id_tenant_id_institutions"),
        ),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f("fk_positions_tenant_id_tenants")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_positions")),
        sa.UniqueConstraint("id", "tenant_id", name="uq_positions_ref_tenant"),
        sa.UniqueConstraint("institution_id", "code", name="uq_positions_institution_code"),
    )
    op.create_index(op.f("ix_positions_tenant_id"), "positions", ["tenant_id"], unique=False)
    op.create_table(
        "staff_employments",
        sa.Column("staff_profile_id", sa.String(length=128), nullable=False),
        sa.Column("position_id", sa.String(length=128), nullable=True),
        sa.Column("employee_number", sa.String(length=32), nullable=False),
        sa.Column("employment_type", sa.String(length=16), nullable=False),
        sa.Column("start_date", sa.Date(), nullable=False),
        sa.Column("end_date", sa.Date(), nullable=True),
        sa.Column("probation_ends_on", sa.Date(), nullable=True),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("left_reason", sa.String(length=16), nullable=True),
        sa.Column("line_manager_staff_profile_id", sa.String(length=128), nullable=True),
        sa.Column("bank_account_last4", sa.String(length=4), nullable=True),
        sa.Column("tax_id_last4", sa.String(length=4), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint(
            "(status = 'left') = (left_reason IS NOT NULL)", name=op.f("ck_staff_employments_left_reason_iff_left")
        ),
        sa.CheckConstraint(
            "bank_account_last4 ~ '^[0-9]{4}$'", name=op.f("ck_staff_employments_bank_account_last4_valid")
        ),
        sa.CheckConstraint(
            "employee_number ~ '^[A-Z0-9][A-Z0-9-]{0,31}$'", name=op.f("ck_staff_employments_employee_number_valid")
        ),
        sa.CheckConstraint(
            "employment_type IN ('permanent', 'fixed_term', 'part_time', 'visiting', 'contract')",
            name=op.f("ck_staff_employments_employment_type_valid"),
        ),
        sa.CheckConstraint(
            "left_reason IN ('resigned', 'retired', 'contract_end', 'dismissed', 'other')",
            name=op.f("ck_staff_employments_left_reason_valid"),
        ),
        sa.CheckConstraint("status <> 'left' OR end_date IS NOT NULL", name=op.f("ck_staff_employments_left_end_date")),
        sa.CheckConstraint(
            "status IN ('onboarding', 'active', 'on_notice', 'left')", name=op.f("ck_staff_employments_status_valid")
        ),
        sa.CheckConstraint("tax_id_last4 ~ '^[0-9]{4}$'", name=op.f("ck_staff_employments_tax_id_last4_valid")),
        sa.CheckConstraint(
            "end_date IS NULL OR end_date >= start_date", name=op.f("ck_staff_employments_end_date_valid")
        ),
        sa.CheckConstraint(
            "line_manager_staff_profile_id IS NULL OR line_manager_staff_profile_id <> staff_profile_id",
            name=op.f("ck_staff_employments_line_manager_valid"),
        ),
        sa.CheckConstraint(
            "probation_ends_on IS NULL OR (probation_ends_on >= start_date "
            "AND (end_date IS NULL OR probation_ends_on <= end_date))",
            name=op.f("ck_staff_employments_probation_valid"),
        ),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_staff_employments_updated_at_valid")),
        sa.ForeignKeyConstraint(
            ["line_manager_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
            name=op.f("fk_staff_employments_line_manager_staff_profile_id_tenant_id_role_profiles"),
        ),
        sa.ForeignKeyConstraint(
            ["position_id", "tenant_id"],
            ["positions.id", "positions.tenant_id"],
            name=op.f("fk_staff_employments_position_id_tenant_id_positions"),
        ),
        sa.ForeignKeyConstraint(
            ["staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
            name=op.f("fk_staff_employments_staff_profile_id_tenant_id_role_profiles"),
        ),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f("fk_staff_employments_tenant_id_tenants")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_staff_employments")),
        sa.UniqueConstraint("id", "tenant_id", name="uq_staff_employments_ref_tenant"),
        sa.UniqueConstraint("staff_profile_id", name="uq_staff_employments_staff_profile_id"),
        sa.UniqueConstraint("tenant_id", "employee_number", name="uq_staff_employments_employee_number"),
    )
    op.create_index(op.f("ix_staff_employments_tenant_id"), "staff_employments", ["tenant_id"], unique=False)
    op.create_table(
        "onboarding_tasks",
        sa.Column("staff_employment_id", sa.String(length=128), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("kind", sa.String(length=16), nullable=False),
        sa.Column("owner_staff_profile_id", sa.String(length=128), nullable=True),
        sa.Column("due_on", sa.Date(), nullable=True),
        sa.Column("done_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("done_by_staff_profile_id", sa.String(length=128), nullable=True),
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint(
            "kind IN ('document', 'account', 'training', 'equipment', 'induction', 'other')",
            name=op.f("ck_onboarding_tasks_kind_valid"),
        ),
        sa.CheckConstraint(
            "(done_at IS NULL) = (done_by_staff_profile_id IS NULL)", name=op.f("ck_onboarding_tasks_done_pair_valid")
        ),
        sa.CheckConstraint("done_at IS NULL OR done_at >= created_at", name=op.f("ck_onboarding_tasks_done_at_valid")),
        sa.CheckConstraint("length(btrim(title)) BETWEEN 1 AND 200", name=op.f("ck_onboarding_tasks_title_valid")),
        sa.ForeignKeyConstraint(
            ["done_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
            name=op.f("fk_onboarding_tasks_done_by_staff_profile_id_tenant_id_role_profiles"),
        ),
        sa.ForeignKeyConstraint(
            ["owner_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
            name=op.f("fk_onboarding_tasks_owner_staff_profile_id_tenant_id_role_profiles"),
        ),
        sa.ForeignKeyConstraint(
            ["staff_employment_id", "tenant_id"],
            ["staff_employments.id", "staff_employments.tenant_id"],
            name=op.f("fk_onboarding_tasks_staff_employment_id_tenant_id_staff_employments"),
        ),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f("fk_onboarding_tasks_tenant_id_tenants")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_onboarding_tasks")),
    )
    op.create_index("ix_onboarding_tasks_employment", "onboarding_tasks", ["staff_employment_id"], unique=False)
    op.create_index(op.f("ix_onboarding_tasks_tenant_id"), "onboarding_tasks", ["tenant_id"], unique=False)
    for table in TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON {table} "
            "USING (tenant_id = current_setting('app.tenant_id', true)) "
            "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
        )
        op.execute(f"GRANT SELECT, UPDATE ON {table} TO nexus_app")


def downgrade() -> None:
    op.drop_index(op.f("ix_onboarding_tasks_tenant_id"), table_name="onboarding_tasks")
    op.drop_index("ix_onboarding_tasks_employment", table_name="onboarding_tasks")
    op.drop_table("onboarding_tasks")
    op.drop_index(op.f("ix_staff_employments_tenant_id"), table_name="staff_employments")
    op.drop_table("staff_employments")
    op.drop_index(op.f("ix_positions_tenant_id"), table_name="positions")
    op.drop_table("positions")
