"""M48 statutory filings, bank payment files and AI anomaly flags with forced RLS (NEX-443).

Filings and bank files are produced for a person to download and submit (D140 rules 1 and 5; no storage key yet,
D176). A flag is AI-generated and resolved by a person; its `resolution_note` holds `v1:` ciphertext only
(`tenant_data` key; V-2, V-7). `payslips` gains `(id, tenant_id)` so a flag's payslip stays in its tenant.
"""

from collections.abc import Sequence
from typing import Any

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0077_payroll_outputs"
down_revision: str | None = "0076_payroll"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


TABLES = ("statutory_filings", "bank_payment_files", "payroll_anomaly_flags")
SUBMITTED = "status IN ('submitted', 'accepted', 'rejected')"
DOWNLOADED = "status IN ('downloaded', 'confirmed_paid')"


def _staff_ref(table: str, column: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(
        [column, "tenant_id"],
        ["role_profiles.id", "role_profiles.tenant_id"],
        name=op.f(f"fk_{table}_{column}_tenant_id_role_profiles"),
    )


def _pay_run_ref(table: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(
        ["pay_run_id", "tenant_id"],
        ["pay_runs.id", "pay_runs.tenant_id"],
        name=op.f(f"fk_{table}_pay_run_id_tenant_id_pay_runs"),
    )


def _base(table: str) -> list[Any]:
    return [
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f(f"fk_{table}_tenant_id_tenants")),
        sa.PrimaryKeyConstraint("id", name=op.f(f"pk_{table}")),
    ]


def upgrade() -> None:
    op.create_unique_constraint("uq_payslips_ref_tenant", "payslips", ["id", "tenant_id"])
    op.create_table(
        "statutory_filings",
        sa.Column("institution_id", sa.String(length=128), nullable=False),
        sa.Column("country_code", sa.String(length=2), nullable=False),
        sa.Column("kind", sa.String(length=32), nullable=False),
        sa.Column("rule_pack_id", sa.String(length=128), nullable=False),
        sa.Column("period_start", sa.Date(), nullable=False),
        sa.Column("period_end", sa.Date(), nullable=False),
        sa.Column("pay_run_ids", postgresql.ARRAY(sa.String(length=128)), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("file", sa.String(length=128), nullable=True),
        sa.Column("submitted_by_staff_profile_id", sa.String(length=128), nullable=True),
        sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("external_reference", sa.String(length=100), nullable=True),
        sa.Column("rejection_note", sa.String(length=500), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        *_base("statutory_filings"),
        sa.CheckConstraint(
            "(file IS NOT NULL) = (status <> 'draft') AND (file IS NULL OR file ~ '^[^:/\\\\[:space:]]+$')",
            name=op.f("ck_statutory_filings_file_valid"),
        ),
        sa.CheckConstraint(
            "(rejection_note IS NOT NULL) = (status = 'rejected') "
            "AND (rejection_note IS NULL OR length(btrim(rejection_note)) BETWEEN 1 AND 500)",
            name=op.f("ck_statutory_filings_rejection_note_valid"),
        ),
        sa.CheckConstraint(
            f"({SUBMITTED}) = (submitted_by_staff_profile_id IS NOT NULL) "
            f"AND ({SUBMITTED}) = (submitted_at IS NOT NULL)",
            name=op.f("ck_statutory_filings_submitted_valid"),
        ),
        sa.CheckConstraint("country_code ~ '^[A-Z]{2}$'", name=op.f("ck_statutory_filings_country_code_valid")),
        sa.CheckConstraint(
            f"external_reference IS NULL OR ({SUBMITTED} AND length(btrim(external_reference)) BETWEEN 1 AND 100)",
            name=op.f("ck_statutory_filings_external_reference_valid"),
        ),
        sa.CheckConstraint("kind ~ '^[a-z][a-z0-9_]{1,31}$'", name=op.f("ck_statutory_filings_kind_valid")),
        sa.CheckConstraint(
            "status IN ('draft', 'generated', 'submitted', 'accepted', 'rejected')",
            name=op.f("ck_statutory_filings_status_valid"),
        ),
        sa.CheckConstraint(
            "cardinality(pay_run_ids) >= 1 AND m29_ids_valid(pay_run_ids, 12)",
            name=op.f("ck_statutory_filings_pay_run_ids_valid"),
        ),
        sa.CheckConstraint("period_end >= period_start", name=op.f("ck_statutory_filings_period_valid")),
        sa.CheckConstraint(
            "submitted_at IS NULL OR submitted_at >= created_at", name=op.f("ck_statutory_filings_submitted_at_valid")
        ),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_statutory_filings_updated_at_valid")),
        sa.ForeignKeyConstraint(
            ["institution_id", "tenant_id"],
            ["institutions.id", "institutions.tenant_id"],
            name=op.f("fk_statutory_filings_institution_id_tenant_id_institutions"),
        ),
        sa.ForeignKeyConstraint(
            ["rule_pack_id"],
            ["payroll_rule_packs.id"],
            name=op.f("fk_statutory_filings_rule_pack_id_payroll_rule_packs"),
        ),
        _staff_ref("statutory_filings", "submitted_by_staff_profile_id"),
    )
    op.create_index(op.f("ix_statutory_filings_tenant_id"), "statutory_filings", ["tenant_id"], unique=False)
    op.create_table(
        "bank_payment_files",
        sa.Column("pay_run_id", sa.String(length=128), nullable=False),
        sa.Column("provider_key", sa.String(length=32), nullable=False),
        sa.Column("format", sa.String(length=16), nullable=False),
        sa.Column("currency", sa.String(length=3), nullable=False),
        sa.Column("line_count", sa.Integer(), nullable=False),
        sa.Column("total_amount", sa.BigInteger(), nullable=False),
        sa.Column("sha256", sa.String(length=64), nullable=False),
        sa.Column("file", sa.String(length=128), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("downloaded_by_staff_profile_id", sa.String(length=128), nullable=True),
        sa.Column("downloaded_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        *_base("bank_payment_files"),
        sa.CheckConstraint(
            f"({DOWNLOADED}) = (downloaded_by_staff_profile_id IS NOT NULL) "
            f"AND ({DOWNLOADED}) = (downloaded_at IS NOT NULL)",
            name=op.f("ck_bank_payment_files_downloaded_valid"),
        ),
        sa.CheckConstraint("currency ~ '^[A-Z]{3}$'", name=op.f("ck_bank_payment_files_currency_valid")),
        sa.CheckConstraint("file ~ '^[^:/\\\\[:space:]]+$'", name=op.f("ck_bank_payment_files_file_valid")),
        sa.CheckConstraint("format IN ('csv', 'fixed_width', 'xml')", name=op.f("ck_bank_payment_files_format_valid")),
        sa.CheckConstraint(
            "provider_key ~ '^[a-z][a-z0-9_]{1,31}$'", name=op.f("ck_bank_payment_files_provider_key_valid")
        ),
        sa.CheckConstraint("sha256 ~ '^[a-f0-9]{64}$'", name=op.f("ck_bank_payment_files_sha256_valid")),
        sa.CheckConstraint(
            "status IN ('generated', 'downloaded', 'confirmed_paid', 'cancelled')",
            name=op.f("ck_bank_payment_files_status_valid"),
        ),
        sa.CheckConstraint("line_count BETWEEN 1 AND 100000", name=op.f("ck_bank_payment_files_line_count_valid")),
        sa.CheckConstraint("total_amount >= 1", name=op.f("ck_bank_payment_files_total_amount_valid")),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_bank_payment_files_updated_at_valid")),
        _staff_ref("bank_payment_files", "downloaded_by_staff_profile_id"),
        _pay_run_ref("bank_payment_files"),
    )
    op.create_index("ix_bank_payment_files_pay_run", "bank_payment_files", ["pay_run_id"], unique=False)
    op.create_index(op.f("ix_bank_payment_files_tenant_id"), "bank_payment_files", ["tenant_id"], unique=False)
    op.create_table(
        "payroll_anomaly_flags",
        sa.Column("pay_run_id", sa.String(length=128), nullable=False),
        sa.Column("payslip_id", sa.String(length=128), nullable=True),
        sa.Column("ai_generated", sa.Boolean(), nullable=False),
        sa.Column("kind", sa.String(length=32), nullable=False),
        sa.Column("severity", sa.String(length=16), nullable=False),
        sa.Column("reasons", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("resolution", sa.String(length=16), nullable=False),
        sa.Column("resolved_by_staff_profile_id", sa.String(length=128), nullable=True),
        sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("resolution_note", sa.Text(), nullable=True),
        *_base("payroll_anomaly_flags"),
        sa.CheckConstraint(
            "(resolution <> 'open') = (resolved_by_staff_profile_id IS NOT NULL) "
            "AND (resolution <> 'open') = (resolved_at IS NOT NULL) "
            "AND (resolved_at IS NULL OR resolved_at >= created_at)",
            name=op.f("ck_payroll_anomaly_flags_resolved_valid"),
        ),
        sa.CheckConstraint(
            "(resolution_note IS NULL OR resolution_note LIKE 'v1:%%') "
            "AND (resolution <> 'dismissed' OR resolution_note IS NOT NULL)",
            name=op.f("ck_payroll_anomaly_flags_resolution_note_sealed"),
        ),
        sa.CheckConstraint(
            "jsonb_typeof(reasons) = 'array' AND jsonb_array_length(reasons) BETWEEN 1 AND 6",
            name=op.f("ck_payroll_anomaly_flags_reasons_valid"),
        ),
        sa.CheckConstraint(
            "kind IN ('pay_jump', 'negative_net_risk', 'duplicate_payee', 'missing_component', "
            "'statutory_mismatch', 'other')",
            name=op.f("ck_payroll_anomaly_flags_kind_valid"),
        ),
        sa.CheckConstraint(
            "resolution IN ('open', 'confirmed_issue', 'dismissed')",
            name=op.f("ck_payroll_anomaly_flags_resolution_valid"),
        ),
        sa.CheckConstraint(
            "severity IN ('info', 'warning', 'critical')", name=op.f("ck_payroll_anomaly_flags_severity_valid")
        ),
        sa.CheckConstraint("ai_generated", name=op.f("ck_payroll_anomaly_flags_ai_generated_valid")),
        _pay_run_ref("payroll_anomaly_flags"),
        sa.ForeignKeyConstraint(
            ["payslip_id", "tenant_id"],
            ["payslips.id", "payslips.tenant_id"],
            name=op.f("fk_payroll_anomaly_flags_payslip_id_tenant_id_payslips"),
        ),
        _staff_ref("payroll_anomaly_flags", "resolved_by_staff_profile_id"),
    )
    op.create_index("ix_payroll_anomaly_flags_pay_run", "payroll_anomaly_flags", ["pay_run_id"], unique=False)
    op.create_index(op.f("ix_payroll_anomaly_flags_tenant_id"), "payroll_anomaly_flags", ["tenant_id"], unique=False)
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
    op.drop_index(op.f("ix_payroll_anomaly_flags_tenant_id"), table_name="payroll_anomaly_flags")
    op.drop_index("ix_payroll_anomaly_flags_pay_run", table_name="payroll_anomaly_flags")
    op.drop_table("payroll_anomaly_flags")
    op.drop_index(op.f("ix_bank_payment_files_tenant_id"), table_name="bank_payment_files")
    op.drop_index("ix_bank_payment_files_pay_run", table_name="bank_payment_files")
    op.drop_table("bank_payment_files")
    op.drop_index(op.f("ix_statutory_filings_tenant_id"), table_name="statutory_filings")
    op.drop_table("statutory_filings")
    op.drop_constraint("uq_payslips_ref_tenant", "payslips", type_="unique")
