"""M48 payroll: global rule packs, salary structures, pay runs and payslips with forced RLS (NEX-442).

Rule packs are per country and have no tenant (D176); payslips keep only the last 4 bank digits (D140 rule 3).
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0076_payroll"
down_revision: str | None = "0075_staff_attendance"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


TABLES = ("salary_structures", "pay_runs", "payslips")


def upgrade() -> None:
    op.create_table(
        "payroll_rule_packs",
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("country_code", sa.String(length=2), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("effective_from", sa.Date(), nullable=False),
        sa.Column("effective_to", sa.Date(), nullable=True),
        sa.Column("source", sa.String(length=500), nullable=False),
        sa.Column("demo", sa.Boolean(), nullable=False),
        sa.Column("components", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("country_code ~ '^[A-Z]{2}$'", name=op.f("ck_payroll_rule_packs_country_code_valid")),
        sa.CheckConstraint(
            "jsonb_typeof(components) = 'array' AND jsonb_array_length(components) BETWEEN 1 AND 50",
            name=op.f("ck_payroll_rule_packs_components_valid"),
        ),
        sa.CheckConstraint(
            "effective_to IS NULL OR effective_to > effective_from", name=op.f("ck_payroll_rule_packs_dates_valid")
        ),
        sa.CheckConstraint("length(btrim(source)) BETWEEN 1 AND 500", name=op.f("ck_payroll_rule_packs_source_valid")),
        sa.CheckConstraint("version >= 1", name=op.f("ck_payroll_rule_packs_version_valid")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_payroll_rule_packs")),
        sa.UniqueConstraint("country_code", "version", name="uq_payroll_rule_packs_country_version"),
    )
    op.create_table(
        "pay_runs",
        sa.Column("institution_id", sa.String(length=128), nullable=False),
        sa.Column("period_start", sa.Date(), nullable=False),
        sa.Column("period_end", sa.Date(), nullable=False),
        sa.Column("pay_date", sa.Date(), nullable=False),
        sa.Column("currency", sa.String(length=3), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("staff_count", sa.Integer(), nullable=False),
        sa.Column("gross_total", sa.BigInteger(), nullable=False),
        sa.Column("deduction_total", sa.BigInteger(), nullable=False),
        sa.Column("net_total", sa.BigInteger(), nullable=False),
        sa.Column("approved_by_staff_profile_id", sa.String(length=128), nullable=True),
        sa.Column("approved_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint(
            "(status IN ('approved', 'paid')) = (approved_by_staff_profile_id IS NOT NULL) "
            "AND (status IN ('approved', 'paid')) = (approved_at IS NOT NULL)",
            name=op.f("ck_pay_runs_approved_valid"),
        ),
        sa.CheckConstraint("currency ~ '^[A-Z]{3}$'", name=op.f("ck_pay_runs_currency_valid")),
        sa.CheckConstraint(
            "period_end >= period_start AND date_trunc('month', period_end) = date_trunc('month', period_start)",
            name=op.f("ck_pay_runs_period_valid"),
        ),
        sa.CheckConstraint(
            "status IN ('draft', 'calculated', 'approved', 'paid', 'cancelled')", name=op.f("ck_pay_runs_status_valid")
        ),
        sa.CheckConstraint(
            "gross_total >= 0 AND deduction_total >= 0 AND net_total >= 0 "
            "AND net_total = gross_total - deduction_total",
            name=op.f("ck_pay_runs_totals_valid"),
        ),
        sa.CheckConstraint("pay_date >= period_end", name=op.f("ck_pay_runs_pay_date_valid")),
        sa.CheckConstraint("staff_count >= 0", name=op.f("ck_pay_runs_staff_count_valid")),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_pay_runs_updated_at_valid")),
        sa.ForeignKeyConstraint(
            ["approved_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
            name=op.f("fk_pay_runs_approved_by_staff_profile_id_tenant_id_role_profiles"),
        ),
        sa.ForeignKeyConstraint(
            ["institution_id", "tenant_id"],
            ["institutions.id", "institutions.tenant_id"],
            name=op.f("fk_pay_runs_institution_id_tenant_id_institutions"),
        ),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f("fk_pay_runs_tenant_id_tenants")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_pay_runs")),
        sa.UniqueConstraint("id", "tenant_id", name="uq_pay_runs_ref_tenant"),
    )
    op.create_index(op.f("ix_pay_runs_tenant_id"), "pay_runs", ["tenant_id"], unique=False)
    op.create_table(
        "payslips",
        sa.Column("pay_run_id", sa.String(length=128), nullable=False),
        sa.Column("staff_employment_id", sa.String(length=128), nullable=False),
        sa.Column("currency", sa.String(length=3), nullable=False),
        sa.Column("lines", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("gross", sa.BigInteger(), nullable=False),
        sa.Column("deductions", sa.BigInteger(), nullable=False),
        sa.Column("net", sa.BigInteger(), nullable=False),
        sa.Column("paid_days", sa.Numeric(precision=4, scale=1), nullable=False),
        sa.Column("loss_of_pay_days", sa.Numeric(precision=4, scale=1), nullable=False),
        sa.Column("bank_account_last4", sa.String(length=4), nullable=True),
        sa.Column("file", sa.String(length=128), nullable=True),
        sa.Column("storage_key", sa.String(length=300), nullable=True),
        sa.Column("published_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("bank_account_last4 ~ '^[0-9]{4}$'", name=op.f("ck_payslips_bank_account_last4_valid")),
        sa.CheckConstraint(
            "storage_key IS NULL OR (file IS NOT NULL AND storage_key LIKE 't/' || tenant_id || '/m48/obj\\_%')",
            name=op.f("ck_payslips_storage_key_valid"),
        ),
        sa.CheckConstraint("currency ~ '^[A-Z]{3}$'", name=op.f("ck_payslips_currency_valid")),
        sa.CheckConstraint("file IS NULL OR file ~ '^[^:/\\\\[:space:]]+$'", name=op.f("ck_payslips_file_valid")),
        sa.CheckConstraint(
            "jsonb_typeof(lines) = 'array' AND jsonb_array_length(lines) BETWEEN 1 AND 60",
            name=op.f("ck_payslips_lines_valid"),
        ),
        sa.CheckConstraint(
            "gross >= 0 AND deductions >= 0 AND net >= 0 AND net = gross - deductions",
            name=op.f("ck_payslips_totals_valid"),
        ),
        sa.CheckConstraint(
            "loss_of_pay_days BETWEEN 0 AND 31 AND loss_of_pay_days * 2 = trunc(loss_of_pay_days * 2)",
            name=op.f("ck_payslips_loss_of_pay_days_valid"),
        ),
        sa.CheckConstraint(
            "paid_days BETWEEN 0 AND 31 AND paid_days * 2 = trunc(paid_days * 2)",
            name=op.f("ck_payslips_paid_days_valid"),
        ),
        sa.ForeignKeyConstraint(
            ["pay_run_id", "tenant_id"],
            ["pay_runs.id", "pay_runs.tenant_id"],
            name=op.f("fk_payslips_pay_run_id_tenant_id_pay_runs"),
        ),
        sa.ForeignKeyConstraint(
            ["staff_employment_id", "tenant_id"],
            ["staff_employments.id", "staff_employments.tenant_id"],
            name=op.f("fk_payslips_staff_employment_id_tenant_id_staff_employments"),
        ),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f("fk_payslips_tenant_id_tenants")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_payslips")),
        sa.UniqueConstraint("pay_run_id", "staff_employment_id", name="uq_payslips_run_employment"),
    )
    op.create_index("ix_payslips_employment", "payslips", ["staff_employment_id"], unique=False)
    op.create_index(op.f("ix_payslips_tenant_id"), "payslips", ["tenant_id"], unique=False)
    op.create_table(
        "salary_structures",
        sa.Column("staff_employment_id", sa.String(length=128), nullable=False),
        sa.Column("rule_pack_id", sa.String(length=128), nullable=False),
        sa.Column("currency", sa.String(length=3), nullable=False),
        sa.Column("effective_from", sa.Date(), nullable=False),
        sa.Column("lines", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("currency ~ '^[A-Z]{3}$'", name=op.f("ck_salary_structures_currency_valid")),
        sa.CheckConstraint(
            "jsonb_typeof(lines) = 'array' AND jsonb_array_length(lines) BETWEEN 1 AND 50",
            name=op.f("ck_salary_structures_lines_valid"),
        ),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_salary_structures_updated_at_valid")),
        sa.ForeignKeyConstraint(
            ["rule_pack_id"],
            ["payroll_rule_packs.id"],
            name=op.f("fk_salary_structures_rule_pack_id_payroll_rule_packs"),
        ),
        sa.ForeignKeyConstraint(
            ["staff_employment_id", "tenant_id"],
            ["staff_employments.id", "staff_employments.tenant_id"],
            name=op.f("fk_salary_structures_staff_employment_id_tenant_id_staff_employments"),
        ),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f("fk_salary_structures_tenant_id_tenants")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_salary_structures")),
    )
    op.create_index("ix_salary_structures_employment", "salary_structures", ["staff_employment_id"], unique=False)
    op.create_index(op.f("ix_salary_structures_tenant_id"), "salary_structures", ["tenant_id"], unique=False)
    op.execute("GRANT SELECT ON payroll_rule_packs TO nexus_app")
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
    op.drop_index(op.f("ix_salary_structures_tenant_id"), table_name="salary_structures")
    op.drop_index("ix_salary_structures_employment", table_name="salary_structures")
    op.drop_table("salary_structures")
    op.drop_index(op.f("ix_payslips_tenant_id"), table_name="payslips")
    op.drop_index("ix_payslips_employment", table_name="payslips")
    op.drop_table("payslips")
    op.drop_index(op.f("ix_pay_runs_tenant_id"), table_name="pay_runs")
    op.drop_table("pay_runs")
    op.drop_table("payroll_rule_packs")
