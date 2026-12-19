"""M69 international mobility."""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import ARRAY, JSONB

revision: str = "0114_international"
down_revision: str | None = "0113_internships"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_UTF16_LENGTH = r"(length({column}) + regexp_count({column}, U&'[\+010000-\+10FFFF]'))"
_WHITESPACE = (
    r"U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005"
    r"\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'"
)


def _label(column: str, limit: int) -> str:
    length = _UTF16_LENGTH.format(column=column)
    return f"{length} BETWEEN 1 AND {limit} AND {column} = btrim({column}, {_WHITESPACE})"


def upgrade() -> None:
    op.execute("""CREATE FUNCTION m69_file_ids(items text[]) RETURNS boolean
        LANGUAGE sql IMMUTABLE SET search_path TO pg_catalog AS $$
        SELECT cardinality(items) = count(DISTINCT item) AND coalesce(bool_and(
            item COLLATE "C" ~ '^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,127}$'), true)
        FROM unnest(items) AS item $$""")
    op.create_table(
        "international_files",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("purpose", sa.Text(), nullable=False),
        sa.Column("learner_id", sa.String(128), nullable=False),
        sa.Column("content_type", sa.Text(), nullable=False),
        sa.Column("size_bytes", sa.Integer(), nullable=False),
        sa.Column("sha256", sa.Text(), nullable=False),
        sa.Column("object_key", sa.Text(), nullable=False),
        sa.Column("uploaded_by_staff_profile_id", sa.String(128), nullable=False),
        sa.Column("uploaded_by_user_id", sa.String(128), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("id", "tenant_id", name="uq_international_files_ref_tenant"),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["uploaded_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
        ),
        sa.CheckConstraint(
            "purpose IN ('passport','visa','transfer_evidence')",
            name=op.f("ck_international_files_rule_1"),
        ),
        sa.CheckConstraint(
            "content_type IN ('application/pdf','image/jpeg','image/png')",
            name=op.f("ck_international_files_rule_2"),
        ),
        sa.CheckConstraint("size_bytes BETWEEN 1 AND 10485760", name=op.f("ck_international_files_rule_3")),
        sa.CheckConstraint("sha256 ~ '^[a-f0-9]{64}$'", name=op.f("ck_international_files_rule_4")),
        sa.CheckConstraint("id ~ '^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,127}$'", name=op.f("ck_international_files_rule_5")),
    )
    op.create_index("ix_international_files_tenant_learner_id", "international_files", ["tenant_id", "learner_id"])
    op.create_table(
        "international_profiles",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("learner_id", sa.String(128), nullable=False),
        sa.Column("nationality", sa.Text(), nullable=False),
        sa.Column("second_nationality", sa.Text(), nullable=True),
        sa.Column("passport_last4", sa.Text(), nullable=False),
        sa.Column("passport_expires_on", sa.Date(), nullable=False),
        sa.Column("passport_file_ids", ARRAY(sa.Text()), nullable=False),
        sa.Column("sponsor", sa.Text(), nullable=False),
        sa.Column("arrival_on", sa.Date(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("id", "tenant_id", name="uq_international_profiles_ref_tenant"),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.UniqueConstraint("tenant_id", "learner_id"),
        sa.CheckConstraint("nationality COLLATE \"C\" ~ '^[A-Z]{2}$'", name=op.f("ck_international_profiles_rule_1")),
        sa.CheckConstraint(
            "second_nationality COLLATE \"C\" ~ '^[A-Z]{2}$'",
            name=op.f("ck_international_profiles_rule_2"),
        ),
        sa.CheckConstraint("second_nationality <> nationality", name=op.f("ck_international_profiles_rule_3")),
        sa.CheckConstraint("passport_last4 ~ '^[A-Za-z0-9]{4}$'", name=op.f("ck_international_profiles_rule_4")),
        sa.CheckConstraint(
            "cardinality(passport_file_ids) <= 3 AND m69_file_ids(passport_file_ids)",
            name=op.f("ck_international_profiles_rule_5"),
        ),
        sa.CheckConstraint(
            "sponsor IN ('self','family','scholarship','employer','government')",
            name=op.f("ck_international_profiles_rule_6"),
        ),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_international_profiles_rule_7")),
    )
    op.create_index(
        "ix_international_profiles_tenant_learner_id", "international_profiles", ["tenant_id", "learner_id"]
    )
    op.create_table(
        "visa_records",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("learner_id", sa.String(128), nullable=False),
        sa.Column("country", sa.Text(), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("reference_last4", sa.Text(), nullable=True),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("issued_on", sa.Date(), nullable=True),
        sa.Column("expires_on", sa.Date(), nullable=True),
        sa.Column("conditions", sa.Text(), nullable=True),
        sa.Column("file_ids", ARRAY(sa.Text()), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("id", "tenant_id", name="uq_visa_records_ref_tenant"),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.CheckConstraint("country COLLATE \"C\" ~ '^[A-Z]{2}$'", name=op.f("ck_visa_records_rule_1")),
        sa.CheckConstraint(
            "kind IN ('student','exchange','dependant','work','other')",
            name=op.f("ck_visa_records_rule_2"),
        ),
        sa.CheckConstraint("reference_last4 ~ '^[A-Za-z0-9]{4}$'", name=op.f("ck_visa_records_rule_3")),
        sa.CheckConstraint(
            "status IN ('planned','applied','granted','refused','expired')",
            name=op.f("ck_visa_records_rule_4"),
        ),
        sa.CheckConstraint(
            "(status IN ('granted','expired')) = (issued_on IS NOT NULL)",
            name=op.f("ck_visa_records_rule_5"),
        ),
        sa.CheckConstraint(
            "(status IN ('granted','expired')) = (expires_on IS NOT NULL)",
            name=op.f("ck_visa_records_rule_6"),
        ),
        sa.CheckConstraint("expires_on > issued_on", name=op.f("ck_visa_records_rule_7")),
        sa.CheckConstraint(
            "conditions IS NULL OR m87_valid_ciphertext(conditions)",
            name=op.f("ck_visa_records_rule_8"),
        ),
        sa.CheckConstraint(
            "cardinality(file_ids) <= 5 AND m69_file_ids(file_ids)",
            name=op.f("ck_visa_records_rule_9"),
        ),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_visa_records_rule_10")),
    )
    op.create_index("ix_visa_records_tenant_learner_id", "visa_records", ["tenant_id", "learner_id"])
    op.create_table(
        "exchange_agreements",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("partner_name", sa.Text(), nullable=False),
        sa.Column("partner_country", sa.Text(), nullable=False),
        sa.Column("direction", sa.Text(), nullable=False),
        sa.Column("starts_on", sa.Date(), nullable=False),
        sa.Column("ends_on", sa.Date(), nullable=False),
        sa.Column("seats_per_year", sa.Integer(), nullable=False),
        sa.Column("credit_system", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("id", "tenant_id", name="uq_exchange_agreements_ref_tenant"),
        sa.CheckConstraint(_label("partner_name", 200), name=op.f("ck_exchange_agreements_rule_1")),
        sa.CheckConstraint("partner_country COLLATE \"C\" ~ '^[A-Z]{2}$'", name=op.f("ck_exchange_agreements_rule_2")),
        sa.CheckConstraint("direction IN ('inbound','outbound','both')", name=op.f("ck_exchange_agreements_rule_3")),
        sa.CheckConstraint("ends_on > starts_on", name=op.f("ck_exchange_agreements_rule_4")),
        sa.CheckConstraint("seats_per_year BETWEEN 1 AND 500", name=op.f("ck_exchange_agreements_rule_5")),
        sa.CheckConstraint(
            "credit_system IN ('ects','us_credit','cbcs','other')",
            name=op.f("ck_exchange_agreements_rule_6"),
        ),
        sa.CheckConstraint("status IN ('draft','active','expired')", name=op.f("ck_exchange_agreements_rule_7")),
    )
    op.create_index("ix_exchange_agreements_tenant_starts_on", "exchange_agreements", ["tenant_id", "starts_on"])
    op.create_table(
        "exchange_enrolments",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("agreement_id", sa.String(128), nullable=False),
        sa.Column("learner_id", sa.String(128), nullable=False),
        sa.Column("direction", sa.Text(), nullable=False),
        sa.Column("term", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("id", "tenant_id", name="uq_exchange_enrolments_ref_tenant"),
        sa.ForeignKeyConstraint(
            ["agreement_id", "tenant_id"],
            ["exchange_agreements.id", "exchange_agreements.tenant_id"],
        ),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.CheckConstraint("direction IN ('inbound','outbound')", name=op.f("ck_exchange_enrolments_rule_1")),
        sa.CheckConstraint(_label("term", 40), name=op.f("ck_exchange_enrolments_rule_2")),
        sa.CheckConstraint(
            "status IN ('nominated','accepted','in_progress','completed','withdrawn')",
            name=op.f("ck_exchange_enrolments_rule_3"),
        ),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_exchange_enrolments_rule_4")),
    )
    op.create_index("ix_exchange_enrolments_tenant_agreement_id", "exchange_enrolments", ["tenant_id", "agreement_id"])
    op.create_index(
        "uq_live_exchange_enrolment",
        "exchange_enrolments",
        ["tenant_id", "agreement_id", "learner_id"],
        unique=True,
        postgresql_where=sa.text("status NOT IN ('completed','withdrawn')"),
    )
    op.create_table(
        "credit_transfers",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("learner_id", sa.String(128), nullable=False),
        sa.Column("exchange_enrolment_id", sa.String(128), nullable=True),
        sa.Column("external_institution", sa.Text(), nullable=False),
        sa.Column("external_course", sa.Text(), nullable=False),
        sa.Column("external_credits", sa.Numeric(3, 1), nullable=False),
        sa.Column("mapped_course_id", sa.String(128), nullable=True),
        sa.Column("granted_credits", sa.Numeric(3, 1), nullable=True),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("decided_by_staff_profile_id", sa.String(128), nullable=True),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("reason", sa.Text(), nullable=True),
        sa.Column("evidence_file_ids", ARRAY(sa.Text()), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("id", "tenant_id", name="uq_credit_transfers_ref_tenant"),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["exchange_enrolment_id", "tenant_id"],
            ["exchange_enrolments.id", "exchange_enrolments.tenant_id"],
        ),
        sa.ForeignKeyConstraint(["mapped_course_id", "tenant_id"], ["subjects.id", "subjects.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["decided_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
        ),
        sa.CheckConstraint(_label("external_institution", 200), name=op.f("ck_credit_transfers_rule_1")),
        sa.CheckConstraint(_label("external_course", 120), name=op.f("ck_credit_transfers_rule_2")),
        sa.CheckConstraint(
            "external_credits BETWEEN 0 AND 60 AND mod(external_credits, 0.5) = 0",
            name=op.f("ck_credit_transfers_rule_3"),
        ),
        sa.CheckConstraint(
            "granted_credits BETWEEN 0 AND 60 AND mod(granted_credits, 0.5) = 0",
            name=op.f("ck_credit_transfers_rule_4"),
        ),
        sa.CheckConstraint("status IN ('requested','approved','rejected')", name=op.f("ck_credit_transfers_rule_5")),
        sa.CheckConstraint(
            "(status = 'approved') = (granted_credits IS NOT NULL)",
            name=op.f("ck_credit_transfers_rule_6"),
        ),
        sa.CheckConstraint(
            "(status <> 'requested') = (decided_at IS NOT NULL)",
            name=op.f("ck_credit_transfers_rule_7"),
        ),
        sa.CheckConstraint(
            "(status <> 'requested') = (decided_by_staff_profile_id IS NOT NULL)",
            name=op.f("ck_credit_transfers_rule_8"),
        ),
        sa.CheckConstraint("decided_at >= created_at", name=op.f("ck_credit_transfers_rule_9")),
        sa.CheckConstraint("reason IS NULL OR m87_valid_ciphertext(reason)", name=op.f("ck_credit_transfers_rule_10")),
        sa.CheckConstraint("status <> 'rejected' OR reason IS NOT NULL", name=op.f("ck_credit_transfers_rule_11")),
        sa.CheckConstraint(
            "cardinality(evidence_file_ids) BETWEEN 1 AND 5 AND m69_file_ids(evidence_file_ids)",
            name=op.f("ck_credit_transfers_rule_12"),
        ),
    )
    op.create_index("ix_credit_transfers_tenant_learner_id", "credit_transfers", ["tenant_id", "learner_id"])
    op.create_index("ix_credit_transfers_tenant_created_at", "credit_transfers", ["tenant_id", "created_at"])
    op.create_table(
        "mobility_checklists",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("learner_id", sa.String(128), nullable=False),
        sa.Column("destination_country", sa.Text(), nullable=False),
        sa.Column("items", JSONB(), nullable=False),
        sa.Column("reasons", ARRAY(sa.Text()), nullable=False),
        sa.Column("decision", sa.Text(), nullable=False),
        sa.Column("decided_by_staff_profile_id", sa.String(128), nullable=True),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("id", "tenant_id", name="uq_mobility_checklists_ref_tenant"),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["decided_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
        ),
        sa.CheckConstraint(
            "destination_country COLLATE \"C\" ~ '^[A-Z]{2}$'",
            name=op.f("ck_mobility_checklists_rule_1"),
        ),
        sa.CheckConstraint(
            "CASE WHEN jsonb_typeof(items) = 'array' THEN jsonb_array_length(items) BETWEEN 1 AND 20 ELSE false END",
            name=op.f("ck_mobility_checklists_rule_2"),
        ),
        sa.CheckConstraint(
            "cardinality(reasons) BETWEEN 1 AND 5 AND m53_valid_reasons(reasons)",
            name=op.f("ck_mobility_checklists_rule_3"),
        ),
        sa.CheckConstraint(
            "decision IN ('pending','accepted','dismissed')",
            name=op.f("ck_mobility_checklists_rule_4"),
        ),
        sa.CheckConstraint(
            "(decision <> 'pending') = (decided_at IS NOT NULL)",
            name=op.f("ck_mobility_checklists_rule_5"),
        ),
        sa.CheckConstraint(
            "(decision <> 'pending') = (decided_by_staff_profile_id IS NOT NULL)",
            name=op.f("ck_mobility_checklists_rule_6"),
        ),
        sa.CheckConstraint("decided_at >= created_at", name=op.f("ck_mobility_checklists_rule_7")),
    )
    op.create_index("ix_mobility_checklists_tenant_learner_id", "mobility_checklists", ["tenant_id", "learner_id"])
    op.create_index("ix_mobility_checklists_tenant_created_at", "mobility_checklists", ["tenant_id", "created_at"])
    for table in (
        "international_files",
        "international_profiles",
        "visa_records",
        "exchange_agreements",
        "exchange_enrolments",
        "credit_transfers",
        "mobility_checklists",
    ):
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON {table} USING (tenant_id = current_setting('app.tenant_id', true)) "
            "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
        )
        op.execute(f"GRANT SELECT ON {table} TO nexus_app")
        if table != "mobility_checklists":
            op.execute(f"GRANT INSERT ON {table} TO nexus_app")
    op.execute("GRANT UPDATE (completed_at) ON international_files TO nexus_app")
    op.execute(
        "GRANT UPDATE (nationality, second_nationality, passport_last4, passport_expires_on, "
        "passport_file_ids, sponsor, arrival_on, updated_at) ON international_profiles TO nexus_app",
    )
    op.execute(
        "GRANT UPDATE (reference_last4, status, issued_on, expires_on, conditions, file_ids, updated_at) "
        "ON visa_records TO nexus_app",
    )
    op.execute("GRANT UPDATE (status, seats_per_year, ends_on) ON exchange_agreements TO nexus_app")
    op.execute("GRANT UPDATE (status, updated_at) ON exchange_enrolments TO nexus_app")
    op.execute(
        "GRANT UPDATE (status, granted_credits, mapped_course_id, reason, decided_by_staff_profile_id, "
        "decided_at) ON credit_transfers TO nexus_app",
    )
    op.execute("GRANT UPDATE (decision, decided_by_staff_profile_id, decided_at) ON mobility_checklists TO nexus_app")


def downgrade() -> None:
    op.drop_table("mobility_checklists")
    op.drop_table("credit_transfers")
    op.drop_table("exchange_enrolments")
    op.drop_table("exchange_agreements")
    op.drop_table("visa_records")
    op.drop_table("international_profiles")
    op.drop_table("international_files")
    op.execute("DROP FUNCTION m69_file_ids(text[])")
