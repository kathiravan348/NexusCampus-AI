"""M58 vendors, requisitions, quotes and comparisons (NEX-447)."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0082_procurement"
down_revision = "0081_inventory_audits"
branch_labels = None
depends_on = None

TABLES = ("vendors", "purchase_requisitions", "vendor_quotes", "procurement_quote_comparisons")
_WHITESPACE = (
    r"U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005"
    r"\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'"
)


def _trimmed(column: str) -> str:
    return f"{column} <> '' AND {column} = btrim({column}, {_WHITESPACE})"


def _comparison_check(rule: str, name: str) -> sa.CheckConstraint:
    return sa.CheckConstraint(rule, name=op.f(f"ck_procurement_quote_comparisons_{name}"))


def upgrade() -> None:
    op.execute("""
        CREATE FUNCTION m58_ranked_quotes_ok(ids text[]) RETURNS boolean
        LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
        SET search_path TO pg_catalog
        AS $$
            SELECT array_ndims(ids) = 1 AND array_lower(ids, 1) = 1 AND cardinality(ids) BETWEEN 2 AND 10
                AND (SELECT count(DISTINCT id) = cardinality(ids) FROM unnest(ids) AS id)
                AND NOT EXISTS (SELECT 1 FROM unnest(ids) AS id WHERE length(id) NOT BETWEEN 1 AND 128)
        $$
        """)
    op.execute(f"""
        CREATE FUNCTION m58_reasons_ok(reasons text[]) RETURNS boolean
        LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
        SET search_path TO pg_catalog
        AS $$
            SELECT array_ndims(reasons) = 1 AND cardinality(reasons) BETWEEN 1 AND 5
                AND NOT EXISTS (
                    SELECT 1 FROM unnest(reasons) AS reason
                    WHERE reason IS NULL OR length(reason) NOT BETWEEN 1 AND 300
                        OR reason <> btrim(reason, {_WHITESPACE})
                )
        $$
        """)
    op.create_table(
        "vendors",
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("code", sa.String(length=20), nullable=False),
        sa.Column("contact_name", sa.String(length=200), nullable=True),
        sa.Column("contact_email", sa.String(length=254), nullable=True),
        sa.Column("phone", sa.String(length=30), nullable=True),
        sa.Column("tax_id_last4", sa.String(length=4), nullable=True),
        sa.Column("bank_account_last4", sa.String(length=4), nullable=True),
        sa.Column("einvoice_provider_key", sa.String(length=40), nullable=True),
        sa.Column("external_ref", sa.String(length=100), nullable=True),
        sa.Column("status", sa.String(length=7), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint(_trimmed("contact_name"), name=op.f("ck_vendors_contact_name_valid")),
        sa.CheckConstraint(
            'contact_email COLLATE "C" ~ '
            r"'^(?:[A-Za-z0-9_''+-]+\.)*"
            r"[A-Za-z0-9_''+-]*[A-Za-z0-9_+-]@(?:[A-Za-z0-9][A-Za-z0-9-]*\.)+[A-Za-z]{2,}$'",
            name=op.f("ck_vendors_contact_email_valid"),
        ),
        sa.CheckConstraint(_trimmed("external_ref"), name=op.f("ck_vendors_external_ref_valid")),
        sa.CheckConstraint(_trimmed("name"), name=op.f("ck_vendors_name_valid")),
        sa.CheckConstraint(
            f"phone = btrim(phone, {_WHITESPACE})",
            name=op.f("ck_vendors_phone_valid"),
        ),
        sa.CheckConstraint("status IN ('active', 'blocked')", name=op.f("ck_vendors_status_valid")),
        sa.CheckConstraint(
            "bank_account_last4 COLLATE \"C\" ~ '^[0-9]{4}$'", name=op.f("ck_vendors_bank_account_last4_valid")
        ),
        sa.CheckConstraint("code COLLATE \"C\" ~ '^[A-Z0-9-]{2,20}$'", name=op.f("ck_vendors_code_valid")),
        sa.CheckConstraint(
            "einvoice_provider_key COLLATE \"C\" ~ '^[a-z0-9_]{2,40}$'",
            name=op.f("ck_vendors_einvoice_provider_key_valid"),
        ),
        sa.CheckConstraint("tax_id_last4 COLLATE \"C\" ~ '^[A-Z0-9]{4}$'", name=op.f("ck_vendors_tax_id_last4_valid")),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_vendors_updated_at_valid")),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f("fk_vendors_tenant_id_tenants")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_vendors")),
        sa.UniqueConstraint("id", "tenant_id", name="uq_vendors_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "code", name="uq_vendors_tenant_code"),
    )
    op.create_table(
        "purchase_requisitions",
        sa.Column("institution_id", sa.String(length=128), nullable=False),
        sa.Column("number", sa.String(length=30), nullable=False),
        sa.Column("requested_by_staff_profile_id", sa.String(length=128), nullable=False),
        sa.Column("purpose", sa.String(length=500), nullable=False),
        sa.Column("currency", sa.String(length=3), nullable=False),
        sa.Column("status", sa.String(length=9), nullable=False),
        sa.Column("lines", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("decided_by_staff_profile_id", sa.String(length=128), nullable=True),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("decision_note", sa.String(length=500), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint(
            f"(status <> 'rejected' OR decision_note IS NOT NULL) AND ({_trimmed('decision_note')})",
            name=op.f("ck_purchase_requisitions_decision_note_valid"),
        ),
        sa.CheckConstraint(
            "(status = 'draft') = (submitted_at IS NULL)", name=op.f("ck_purchase_requisitions_submitted_valid")
        ),
        sa.CheckConstraint(
            "(status IN ('approved', 'rejected')) = (decided_at IS NOT NULL) AND decided_at >= submitted_at",
            name=op.f("ck_purchase_requisitions_decided_valid"),
        ),
        sa.CheckConstraint(
            "(status IN ('approved', 'rejected')) = (decided_by_staff_profile_id IS NOT NULL)",
            name=op.f("ck_purchase_requisitions_decider_valid"),
        ),
        sa.CheckConstraint(
            "CASE WHEN jsonb_typeof(lines) = 'array' THEN jsonb_array_length(lines) BETWEEN 1 AND 50 ELSE false END",
            name=op.f("ck_purchase_requisitions_lines_valid"),
        ),
        sa.CheckConstraint(_trimmed("purpose"), name=op.f("ck_purchase_requisitions_purpose_valid")),
        sa.CheckConstraint(
            "status IN ('draft', 'submitted', 'approved', 'rejected', 'cancelled')",
            name=op.f("ck_purchase_requisitions_status_valid"),
        ),
        sa.CheckConstraint(
            "currency COLLATE \"C\" ~ '^[A-Z]{3}$'", name=op.f("ck_purchase_requisitions_currency_valid")
        ),
        sa.CheckConstraint(
            "decided_by_staff_profile_id <> requested_by_staff_profile_id",
            name=op.f("ck_purchase_requisitions_separate_decider"),
        ),
        sa.CheckConstraint(
            "number COLLATE \"C\" ~ '^[A-Z0-9-]{3,30}$'", name=op.f("ck_purchase_requisitions_number_valid")
        ),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_purchase_requisitions_updated_at_valid")),
        sa.ForeignKeyConstraint(
            ["decided_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
            name=op.f("fk_purchase_requisitions_decided_by_staff_profile_id_tenant_id_role_profiles"),
        ),
        sa.ForeignKeyConstraint(
            ["institution_id", "tenant_id"],
            ["institutions.id", "institutions.tenant_id"],
            name=op.f("fk_purchase_requisitions_institution_id_tenant_id_institutions"),
        ),
        sa.ForeignKeyConstraint(
            ["requested_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
            name=op.f("fk_purchase_requisitions_requested_by_staff_profile_id_tenant_id_role_profiles"),
        ),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f("fk_purchase_requisitions_tenant_id_tenants")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_purchase_requisitions")),
        sa.UniqueConstraint("id", "tenant_id", "currency", name="uq_purchase_requisitions_ref_currency"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_purchase_requisitions_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "number", name="uq_purchase_requisitions_tenant_number"),
    )
    op.create_index(
        "ix_purchase_requisitions_requester",
        "purchase_requisitions",
        ["tenant_id", "requested_by_staff_profile_id", "id"],
        unique=False,
    )
    op.create_table(
        "vendor_quotes",
        sa.Column("requisition_id", sa.String(length=128), nullable=False),
        sa.Column("vendor_id", sa.String(length=128), nullable=False),
        sa.Column("quote_ref", sa.String(length=60), nullable=False),
        sa.Column("currency", sa.String(length=3), nullable=False),
        sa.Column("valid_until", sa.Date(), nullable=False),
        sa.Column("lines", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("total_amount", sa.BigInteger(), nullable=False),
        sa.Column("file_id", sa.String(length=128), nullable=True),
        sa.Column("received_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint(
            "CASE WHEN jsonb_typeof(lines) = 'array' THEN jsonb_array_length(lines) BETWEEN 1 AND 50 ELSE false END",
            name=op.f("ck_vendor_quotes_lines_valid"),
        ),
        sa.CheckConstraint("file_id <> ''", name=op.f("ck_vendor_quotes_file_id_valid")),
        sa.CheckConstraint(_trimmed("quote_ref"), name=op.f("ck_vendor_quotes_quote_ref_valid")),
        sa.CheckConstraint("currency COLLATE \"C\" ~ '^[A-Z]{3}$'", name=op.f("ck_vendor_quotes_currency_valid")),
        sa.CheckConstraint("total_amount BETWEEN 0 AND 9007199254740991", name=op.f("ck_vendor_quotes_total_valid")),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_vendor_quotes_updated_at_valid")),
        sa.ForeignKeyConstraint(
            ["requisition_id", "tenant_id", "currency"],
            ["purchase_requisitions.id", "purchase_requisitions.tenant_id", "purchase_requisitions.currency"],
            name=op.f("fk_vendor_quotes_requisition_id_tenant_id_currency_purchase_requisitions"),
        ),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f("fk_vendor_quotes_tenant_id_tenants")),
        sa.ForeignKeyConstraint(
            ["vendor_id", "tenant_id"],
            ["vendors.id", "vendors.tenant_id"],
            name=op.f("fk_vendor_quotes_vendor_id_tenant_id_vendors"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_vendor_quotes")),
        sa.UniqueConstraint("id", "tenant_id", "requisition_id", name="uq_vendor_quotes_ref_requisition"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_vendor_quotes_ref_tenant"),
    )
    op.create_index(
        "ix_vendor_quotes_requisition", "vendor_quotes", ["tenant_id", "requisition_id", "id"], unique=False
    )
    op.create_table(
        "procurement_quote_comparisons",
        sa.Column("requisition_id", sa.String(length=128), nullable=False),
        sa.Column("ai_generated", sa.Boolean(), nullable=False),
        sa.Column("ranked_quote_ids", sa.ARRAY(sa.Text()), nullable=False),
        sa.Column("recommended_quote_id", sa.String(length=128), nullable=False),
        sa.Column("reasons", sa.ARRAY(sa.Text()), nullable=False),
        sa.Column("decision", sa.String(length=10), nullable=False),
        sa.Column("chosen_quote_id", sa.String(length=128), nullable=True),
        sa.Column("decided_by_staff_profile_id", sa.String(length=128), nullable=True),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        _comparison_check(
            "(decision <> 'pending') = (decided_at IS NOT NULL) AND decided_at >= created_at", "decided_valid"
        ),
        _comparison_check("(decision <> 'pending') = (decided_by_staff_profile_id IS NOT NULL)", "decider_valid"),
        _comparison_check("(decision = 'overridden') = (chosen_quote_id IS NOT NULL)", "chosen_present"),
        _comparison_check("decision IN ('pending', 'accepted', 'overridden', 'rejected')", "decision_valid"),
        _comparison_check("ai_generated", "ai_generated_valid"),
        _comparison_check(
            "chosen_quote_id <> recommended_quote_id AND chosen_quote_id = ANY(ranked_quote_ids)", "chosen_valid"
        ),
        _comparison_check("m58_ranked_quotes_ok(ranked_quote_ids)", "ranked_quotes_valid"),
        _comparison_check("m58_reasons_ok(reasons)", "reasons_valid"),
        _comparison_check("recommended_quote_id = ranked_quote_ids[1]", "recommendation_valid"),
        sa.ForeignKeyConstraint(
            ["chosen_quote_id", "tenant_id", "requisition_id"],
            ["vendor_quotes.id", "vendor_quotes.tenant_id", "vendor_quotes.requisition_id"],
            name=op.f("fk_procurement_quote_comparisons_chosen_quote_id_tenant_id_requisition_id_vendor_quotes"),
        ),
        sa.ForeignKeyConstraint(
            ["decided_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
            name=op.f("fk_procurement_quote_comparisons_decided_by_staff_profile_id_tenant_id_role_profiles"),
        ),
        sa.ForeignKeyConstraint(
            ["recommended_quote_id", "tenant_id", "requisition_id"],
            ["vendor_quotes.id", "vendor_quotes.tenant_id", "vendor_quotes.requisition_id"],
            name=op.f("fk_procurement_quote_comparisons_recommended_quote_id_tenant_id_requisition_id_vendor_quotes"),
        ),
        sa.ForeignKeyConstraint(
            ["requisition_id", "tenant_id"],
            ["purchase_requisitions.id", "purchase_requisitions.tenant_id"],
            name=op.f("fk_procurement_quote_comparisons_requisition_id_tenant_id_purchase_requisitions"),
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id"], ["tenants.id"], name=op.f("fk_procurement_quote_comparisons_tenant_id_tenants")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_procurement_quote_comparisons")),
    )
    op.create_index(
        "ix_procurement_quote_comparisons_requisition",
        "procurement_quote_comparisons",
        ["tenant_id", "requisition_id", "id"],
        unique=False,
    )
    for table in TABLES:
        op.create_index(op.f(f"ix_{table}_tenant_id"), table, ["tenant_id"], unique=False)
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON {table} "
            "USING (tenant_id = current_setting('app.tenant_id', true)) "
            "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
        )
        op.execute(f"GRANT SELECT ON {table} TO nexus_app")
    op.execute("GRANT INSERT, UPDATE ON purchase_requisitions TO nexus_app")
    op.execute("GRANT INSERT ON vendor_quotes TO nexus_app")
    op.execute("GRANT UPDATE ON procurement_quote_comparisons TO nexus_app")


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_table(table)
    op.execute("DROP FUNCTION m58_reasons_ok(text[])")
    op.execute("DROP FUNCTION m58_ranked_quotes_ok(text[])")
