"""M57 stock counts, asset audits and reorder suggestions (NEX-469)."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0081_inventory_audits"
down_revision = "0080_inventory"
branch_labels = None
depends_on = None

TABLES = ("stock_counts", "stock_count_lines", "asset_audits", "asset_audit_lines", "stock_reorder_suggestions")
_WHITESPACE = (
    r"U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005"
    r"\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'"
)
_NOTE = f"note IS NULL OR (note <> '' AND note = btrim(note, {_WHITESPACE}))"


def upgrade() -> None:
    op.execute(f"""
        CREATE FUNCTION m57_reasons_ok(reasons text[]) RETURNS boolean
        LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
        SET search_path TO pg_catalog
        AS $$
            SELECT cardinality(reasons) BETWEEN 1 AND 5
                AND array_ndims(reasons) = 1
                AND NOT EXISTS (
                    SELECT 1 FROM unnest(reasons) AS reason
                    WHERE reason IS NULL OR length(reason) NOT BETWEEN 1 AND 300
                        OR reason <> btrim(reason, {_WHITESPACE})
                )
        $$
        """)
    op.create_table(
        "stock_counts",
        sa.Column("store_id", sa.String(length=128), nullable=False),
        sa.Column("status", sa.String(length=9), nullable=False),
        sa.Column("scheduled_on", sa.Date(), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("submitted_by_staff_profile_id", sa.String(length=128), nullable=True),
        sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("approved_by_staff_profile_id", sa.String(length=128), nullable=True),
        sa.Column("approved_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint(
            "(status = 'approved') = (approved_by_staff_profile_id IS NOT NULL) AND (status = 'approved') = "
            "(approved_at IS NOT NULL) AND submitted_at <= approved_at AND (approved_by_staff_profile_id IS NULL "
            "OR approved_by_staff_profile_id <> submitted_by_staff_profile_id)",
            name=op.f("ck_stock_counts_approved_valid"),
        ),
        sa.CheckConstraint(
            "(status IN ('submitted', 'approved')) = (submitted_by_staff_profile_id IS NOT NULL) AND (status IN "
            "('submitted', 'approved')) = (submitted_at IS NOT NULL) AND started_at <= submitted_at",
            name=op.f("ck_stock_counts_submitted_valid"),
        ),
        sa.CheckConstraint(
            "status = 'cancelled' OR (status = 'planned') = (started_at IS NULL)",
            name=op.f("ck_stock_counts_started_valid"),
        ),
        sa.CheckConstraint(
            "status IN ('planned', 'counting', 'submitted', 'approved', 'cancelled')",
            name=op.f("ck_stock_counts_status_valid"),
        ),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_stock_counts_updated_at_valid")),
        sa.ForeignKeyConstraint(
            ["approved_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
            name=op.f("fk_stock_counts_approved_by_staff_profile_id_tenant_id_role_profiles"),
        ),
        sa.ForeignKeyConstraint(
            ["store_id", "tenant_id"],
            ["inventory_stores.id", "inventory_stores.tenant_id"],
            name=op.f("fk_stock_counts_store_id_tenant_id_inventory_stores"),
        ),
        sa.ForeignKeyConstraint(
            ["submitted_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
            name=op.f("fk_stock_counts_submitted_by_staff_profile_id_tenant_id_role_profiles"),
        ),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f("fk_stock_counts_tenant_id_tenants")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_stock_counts")),
        sa.UniqueConstraint("id", "tenant_id", name="uq_stock_counts_ref_tenant"),
    )
    op.create_index("ix_stock_counts_store", "stock_counts", ["tenant_id", "store_id", "id"], unique=False)
    op.create_index(op.f("ix_stock_counts_tenant_id"), "stock_counts", ["tenant_id"], unique=False)
    op.create_table(
        "stock_count_lines",
        sa.Column("client_id", sa.Uuid(), nullable=False),
        sa.Column("stock_count_id", sa.String(length=128), nullable=False),
        sa.Column("stock_item_id", sa.String(length=128), nullable=False),
        sa.Column("expected_quantity", sa.BigInteger(), nullable=False),
        sa.Column("counted_quantity", sa.BigInteger(), nullable=False),
        sa.Column("variance", sa.BigInteger(), nullable=False),
        sa.Column("note", sa.String(length=300), nullable=True),
        sa.Column("counted_by_staff_profile_id", sa.String(length=128), nullable=False),
        sa.Column("counted_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint(
            f"(variance = 0 OR note IS NOT NULL) AND ({_NOTE})",
            name=op.f("ck_stock_count_lines_note_valid"),
        ),
        sa.CheckConstraint("counted_at <= created_at", name=op.f("ck_stock_count_lines_counted_at_valid")),
        sa.CheckConstraint(
            "counted_quantity BETWEEN 0 AND 9007199254740991",
            name=op.f("ck_stock_count_lines_counted_valid"),
        ),
        sa.CheckConstraint(
            "expected_quantity BETWEEN 0 AND 9007199254740991",
            name=op.f("ck_stock_count_lines_expected_valid"),
        ),
        sa.CheckConstraint(
            "variance = counted_quantity - expected_quantity",
            name=op.f("ck_stock_count_lines_variance_valid"),
        ),
        sa.ForeignKeyConstraint(
            ["counted_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
            name=op.f("fk_stock_count_lines_counted_by_staff_profile_id_tenant_id_role_profiles"),
        ),
        sa.ForeignKeyConstraint(
            ["stock_count_id", "tenant_id"],
            ["stock_counts.id", "stock_counts.tenant_id"],
            name=op.f("fk_stock_count_lines_stock_count_id_tenant_id_stock_counts"),
        ),
        sa.ForeignKeyConstraint(
            ["stock_item_id", "tenant_id"],
            ["stock_items.id", "stock_items.tenant_id"],
            name=op.f("fk_stock_count_lines_stock_item_id_tenant_id_stock_items"),
        ),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f("fk_stock_count_lines_tenant_id_tenants")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_stock_count_lines")),
        sa.UniqueConstraint("stock_count_id", "stock_item_id", name="uq_stock_count_lines_count_item"),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_stock_count_lines_tenant_client"),
    )
    op.create_index(
        "ix_stock_count_lines_count", "stock_count_lines", ["tenant_id", "stock_count_id", "id"], unique=False
    )
    op.create_index(op.f("ix_stock_count_lines_tenant_id"), "stock_count_lines", ["tenant_id"], unique=False)
    op.create_table(
        "asset_audits",
        sa.Column("institution_id", sa.String(length=128), nullable=False),
        sa.Column("status", sa.String(length=6), nullable=False),
        sa.Column("started_on", sa.Date(), nullable=False),
        sa.Column("closed_on", sa.Date(), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint(
            "(status = 'closed') = (closed_on IS NOT NULL) AND closed_on >= started_on",
            name=op.f("ck_asset_audits_closed_valid"),
        ),
        sa.CheckConstraint("status IN ('open', 'closed')", name=op.f("ck_asset_audits_status_valid")),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_asset_audits_updated_at_valid")),
        sa.ForeignKeyConstraint(
            ["institution_id", "tenant_id"],
            ["institutions.id", "institutions.tenant_id"],
            name=op.f("fk_asset_audits_institution_id_tenant_id_institutions"),
        ),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f("fk_asset_audits_tenant_id_tenants")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_asset_audits")),
        sa.UniqueConstraint("id", "tenant_id", name="uq_asset_audits_ref_tenant"),
    )
    op.create_index(op.f("ix_asset_audits_tenant_id"), "asset_audits", ["tenant_id"], unique=False)
    op.create_table(
        "asset_audit_lines",
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("asset_audit_id", sa.String(length=128), nullable=False),
        sa.Column("asset_id", sa.String(length=128), nullable=False),
        sa.Column("result", sa.String(length=7), nullable=False),
        sa.Column("found_location_text", sa.String(length=200), nullable=True),
        sa.Column("note", sa.String(length=300), nullable=True),
        sa.Column("photo_file_id", sa.String(length=128), nullable=True),
        sa.Column("checked_by_staff_profile_id", sa.String(length=128), nullable=False),
        sa.Column("checked_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "(result = 'moved') = (found_location_text IS NOT NULL) AND found_location_text <> '' "
            f"AND found_location_text = btrim(found_location_text, {_WHITESPACE})",
            name=op.f("ck_asset_audit_lines_location_valid"),
        ),
        sa.CheckConstraint(
            f"(result NOT IN ('missing', 'damaged') OR note IS NOT NULL) AND ({_NOTE})",
            name=op.f("ck_asset_audit_lines_note_valid"),
        ),
        sa.CheckConstraint(
            "result IN ('found', 'missing', 'damaged', 'moved')",
            name=op.f("ck_asset_audit_lines_result_valid"),
        ),
        sa.CheckConstraint(
            "photo_file_id IS NULL OR length(photo_file_id) >= 1",
            name=op.f("ck_asset_audit_lines_photo_valid"),
        ),
        sa.ForeignKeyConstraint(
            ["asset_audit_id", "tenant_id"],
            ["asset_audits.id", "asset_audits.tenant_id"],
            name=op.f("fk_asset_audit_lines_asset_audit_id_tenant_id_asset_audits"),
        ),
        sa.ForeignKeyConstraint(
            ["asset_id", "tenant_id"],
            ["assets.id", "assets.tenant_id"],
            name=op.f("fk_asset_audit_lines_asset_id_tenant_id_assets"),
        ),
        sa.ForeignKeyConstraint(
            ["checked_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
            name=op.f("fk_asset_audit_lines_checked_by_staff_profile_id_tenant_id_role_profiles"),
        ),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f("fk_asset_audit_lines_tenant_id_tenants")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_asset_audit_lines")),
        sa.UniqueConstraint("asset_audit_id", "asset_id", name="uq_asset_audit_lines_audit_asset"),
    )
    op.create_index(
        "ix_asset_audit_lines_audit", "asset_audit_lines", ["tenant_id", "asset_audit_id", "id"], unique=False
    )
    op.create_index(op.f("ix_asset_audit_lines_tenant_id"), "asset_audit_lines", ["tenant_id"], unique=False)
    op.create_table(
        "stock_reorder_suggestions",
        sa.Column("store_id", sa.String(length=128), nullable=False),
        sa.Column("stock_item_id", sa.String(length=128), nullable=False),
        sa.Column("suggested_quantity", sa.Integer(), nullable=False),
        sa.Column("reasons", postgresql.ARRAY(sa.Text()), nullable=False),
        sa.Column("decision", sa.String(length=8), nullable=False),
        sa.Column("decided_quantity", sa.Integer(), nullable=True),
        sa.Column("decided_by_staff_profile_id", sa.String(length=128), nullable=True),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint(
            "(decision <> 'pending') = (decided_by_staff_profile_id IS NOT NULL) AND (decision <> 'pending') = "
            "(decided_at IS NOT NULL) AND decided_at >= created_at",
            name=op.f("ck_stock_reorder_suggestions_decided_valid"),
        ),
        sa.CheckConstraint(
            "(decision = 'edited') = (decided_quantity IS NOT NULL) AND decided_quantity BETWEEN 1 AND 100000",
            name=op.f("ck_stock_reorder_suggestions_decided_quantity_valid"),
        ),
        sa.CheckConstraint(
            "decision IN ('pending', 'accepted', 'edited', 'rejected')",
            name=op.f("ck_stock_reorder_suggestions_decision_valid"),
        ),
        sa.CheckConstraint("m57_reasons_ok(reasons)", name=op.f("ck_stock_reorder_suggestions_reasons_valid")),
        sa.CheckConstraint(
            "suggested_quantity BETWEEN 1 AND 100000",
            name=op.f("ck_stock_reorder_suggestions_quantity_valid"),
        ),
        sa.ForeignKeyConstraint(
            ["decided_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
            name=op.f("fk_stock_reorder_suggestions_decided_by_staff_profile_id_tenant_id_role_profiles"),
        ),
        sa.ForeignKeyConstraint(
            ["stock_item_id", "tenant_id"],
            ["stock_items.id", "stock_items.tenant_id"],
            name=op.f("fk_stock_reorder_suggestions_stock_item_id_tenant_id_stock_items"),
        ),
        sa.ForeignKeyConstraint(
            ["store_id", "tenant_id"],
            ["inventory_stores.id", "inventory_stores.tenant_id"],
            name=op.f("fk_stock_reorder_suggestions_store_id_tenant_id_inventory_stores"),
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id"], ["tenants.id"], name=op.f("fk_stock_reorder_suggestions_tenant_id_tenants")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_stock_reorder_suggestions")),
    )
    op.create_index(
        "ix_stock_reorder_suggestions_store", "stock_reorder_suggestions", ["tenant_id", "store_id", "id"], unique=False
    )
    op.create_index(
        op.f("ix_stock_reorder_suggestions_tenant_id"), "stock_reorder_suggestions", ["tenant_id"], unique=False
    )

    for table in TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON {table} "
            "USING (tenant_id = current_setting('app.tenant_id', true)) "
            "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
        )
        op.execute(f"GRANT SELECT ON {table} TO nexus_app")

    op.execute("GRANT INSERT, UPDATE ON stock_counts TO nexus_app")
    op.execute("GRANT INSERT ON stock_count_lines TO nexus_app")
    op.execute("GRANT UPDATE ON stock_reorder_suggestions TO nexus_app")


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_table(table)
    op.execute("DROP FUNCTION m57_reasons_ok(text[])")
