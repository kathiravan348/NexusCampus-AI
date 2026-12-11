"""M58 purchase orders, receipts, invoices and three-way matches (NEX-471)."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0083_procurement_orders"
down_revision = "0082_procurement"
branch_labels = None
depends_on = None

TABLES = ("purchase_orders", "goods_receipts", "vendor_invoices", "purchase_three_way_matches")
_WHITESPACE = (
    r"U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005"
    r"\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'"
)


def _trimmed(column: str) -> str:
    return f"{column} <> '' AND {column} = btrim({column}, {_WHITESPACE})"


def upgrade() -> None:
    op.execute("""
        CREATE FUNCTION m58_order_total_ok(lines jsonb, expected bigint) RETURNS boolean
        LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
        SET search_path TO pg_catalog
        AS $$
            SELECT CASE
                WHEN jsonb_typeof(lines) <> 'array' THEN false
                WHEN jsonb_array_length(lines) NOT BETWEEN 1 AND 50 THEN false
                ELSE (
                    SELECT count(amount) = count(*) AND sum(amount) = expected
                    FROM (
                        SELECT CASE
                            WHEN quantity BETWEEN 1 AND 100000 AND quantity = trunc(quantity)
                                AND price BETWEEN 0 AND 9007199254740991 AND price = trunc(price)
                            THEN quantity * price
                        END AS amount
                        FROM (
                            SELECT
                                CASE WHEN jsonb_typeof(line -> 'quantity') = 'number'
                                    THEN (line ->> 'quantity')::numeric END AS quantity,
                                CASE WHEN jsonb_typeof(line -> 'unitPrice') = 'number'
                                    THEN (line ->> 'unitPrice')::numeric END AS price
                            FROM jsonb_array_elements(lines) AS line
                        ) AS amounts
                    ) AS line_totals
                )
            END
        $$
        """)
    op.create_unique_constraint(
        "uq_vendor_quotes_ref_vendor", "vendor_quotes", ["id", "tenant_id", "requisition_id", "vendor_id"]
    )
    op.create_table(
        "purchase_orders",
        sa.Column("institution_id", sa.String(length=128), nullable=False),
        sa.Column("number", sa.String(length=30), nullable=False),
        sa.Column("requisition_id", sa.String(length=128), nullable=False),
        sa.Column("vendor_id", sa.String(length=128), nullable=False),
        sa.Column("vendor_quote_id", sa.String(length=128), nullable=True),
        sa.Column("currency", sa.String(length=3), nullable=False),
        sa.Column("status", sa.String(length=18), nullable=False),
        sa.Column("lines", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("total_amount", sa.BigInteger(), nullable=False),
        sa.Column("issued_by_staff_profile_id", sa.String(length=128), nullable=True),
        sa.Column("issued_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("cancel_reason", sa.String(length=300), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint(
            f"(status = 'cancelled') = (cancel_reason IS NOT NULL) AND ({_trimmed('cancel_reason')})",
            name=op.f("ck_purchase_orders_cancel_reason_valid"),
        ),
        sa.CheckConstraint(
            "CASE WHEN jsonb_typeof(lines) = 'array' THEN jsonb_array_length(lines) BETWEEN 1 AND 50 ELSE false END",
            name=op.f("ck_purchase_orders_lines_valid"),
        ),
        sa.CheckConstraint(
            "status = 'cancelled' OR (status = 'draft') = (issued_at IS NULL)",
            name=op.f("ck_purchase_orders_issued_valid"),
        ),
        sa.CheckConstraint(
            "status IN ('draft','issued','partially_received','received','closed','cancelled')",
            name=op.f("ck_purchase_orders_status_valid"),
        ),
        sa.CheckConstraint(
            "(issued_by_staff_profile_id IS NULL) = (issued_at IS NULL)", name=op.f("ck_purchase_orders_issuer_valid")
        ),
        sa.CheckConstraint("number COLLATE \"C\" ~ '^[A-Z0-9-]{3,30}$'", name=op.f("ck_purchase_orders_number_valid")),
        sa.CheckConstraint(
            "total_amount BETWEEN 0 AND 9007199254740991 AND m58_order_total_ok(lines, total_amount)",
            name=op.f("ck_purchase_orders_total_valid"),
        ),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_purchase_orders_updated_at_valid")),
        sa.ForeignKeyConstraint(
            ["institution_id", "tenant_id"],
            ["institutions.id", "institutions.tenant_id"],
            name=op.f("fk_purchase_orders_institution_id_tenant_id_institutions"),
        ),
        sa.ForeignKeyConstraint(
            ["issued_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
            name=op.f("fk_purchase_orders_issued_by_staff_profile_id_tenant_id_role_profiles"),
        ),
        sa.ForeignKeyConstraint(
            ["requisition_id", "tenant_id", "currency"],
            ["purchase_requisitions.id", "purchase_requisitions.tenant_id", "purchase_requisitions.currency"],
            name=op.f("fk_purchase_orders_requisition_id_tenant_id_currency_purchase_requisitions"),
        ),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f("fk_purchase_orders_tenant_id_tenants")),
        sa.ForeignKeyConstraint(
            ["vendor_id", "tenant_id"],
            ["vendors.id", "vendors.tenant_id"],
            name=op.f("fk_purchase_orders_vendor_id_tenant_id_vendors"),
        ),
        sa.ForeignKeyConstraint(
            ["vendor_quote_id", "tenant_id", "requisition_id", "vendor_id"],
            ["vendor_quotes.id", "vendor_quotes.tenant_id", "vendor_quotes.requisition_id", "vendor_quotes.vendor_id"],
            name=op.f("fk_purchase_orders_vendor_quote_id_tenant_id_requisition_id_vendor_id_vendor_quotes"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_purchase_orders")),
        sa.UniqueConstraint("id", "tenant_id", "vendor_id", "currency", name="uq_purchase_orders_ref_vendor"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_purchase_orders_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "number", name="uq_purchase_orders_tenant_number"),
    )
    op.create_index(op.f("ix_purchase_orders_tenant_id"), "purchase_orders", ["tenant_id"], unique=False)
    op.create_table(
        "goods_receipts",
        sa.Column("purchase_order_id", sa.String(length=128), nullable=False),
        sa.Column("store_id", sa.String(length=128), nullable=False),
        sa.Column("received_by_staff_profile_id", sa.String(length=128), nullable=False),
        sa.Column("received_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("lines", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("delivery_note_file_id", sa.String(length=128), nullable=True),
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint(
            "CASE WHEN jsonb_typeof(lines) = 'array' THEN jsonb_array_length(lines) BETWEEN 1 AND 50 ELSE false END",
            name=op.f("ck_goods_receipts_lines_valid"),
        ),
        sa.CheckConstraint("delivery_note_file_id <> ''", name=op.f("ck_goods_receipts_file_id_valid")),
        sa.CheckConstraint("created_at >= received_at", name=op.f("ck_goods_receipts_received_valid")),
        sa.ForeignKeyConstraint(
            ["purchase_order_id", "tenant_id"],
            ["purchase_orders.id", "purchase_orders.tenant_id"],
            name=op.f("fk_goods_receipts_purchase_order_id_tenant_id_purchase_orders"),
        ),
        sa.ForeignKeyConstraint(
            ["received_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
            name=op.f("fk_goods_receipts_received_by_staff_profile_id_tenant_id_role_profiles"),
        ),
        sa.ForeignKeyConstraint(
            ["store_id", "tenant_id"],
            ["inventory_stores.id", "inventory_stores.tenant_id"],
            name=op.f("fk_goods_receipts_store_id_tenant_id_inventory_stores"),
        ),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f("fk_goods_receipts_tenant_id_tenants")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_goods_receipts")),
    )
    op.create_index("ix_goods_receipts_order", "goods_receipts", ["tenant_id", "purchase_order_id", "id"], unique=False)
    op.create_index(op.f("ix_goods_receipts_tenant_id"), "goods_receipts", ["tenant_id"], unique=False)
    op.create_table(
        "vendor_invoices",
        sa.Column("vendor_id", sa.String(length=128), nullable=False),
        sa.Column("purchase_order_id", sa.String(length=128), nullable=False),
        sa.Column("invoice_number", sa.String(length=60), nullable=False),
        sa.Column("invoice_date", sa.Date(), nullable=False),
        sa.Column("due_date", sa.Date(), nullable=False),
        sa.Column("currency", sa.String(length=3), nullable=False),
        sa.Column("subtotal_amount", sa.BigInteger(), nullable=False),
        sa.Column("tax_amount", sa.BigInteger(), nullable=False),
        sa.Column("total_amount", sa.BigInteger(), nullable=False),
        sa.Column("file_id", sa.String(length=128), nullable=True),
        sa.Column("status", sa.String(length=8), nullable=False),
        sa.Column("approved_by_staff_profile_id", sa.String(length=128), nullable=True),
        sa.Column("approved_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("rejection_note", sa.String(length=300), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint(
            f"(status = 'rejected') = (rejection_note IS NOT NULL) AND ({_trimmed('rejection_note')})",
            name=op.f("ck_vendor_invoices_rejection_note_valid"),
        ),
        sa.CheckConstraint(
            "(status IN ('approved','paid')) = (approved_by_staff_profile_id IS NOT NULL) AND "
            "(status IN ('approved','paid')) = (approved_at IS NOT NULL)",
            name=op.f("ck_vendor_invoices_approval_valid"),
        ),
        sa.CheckConstraint("file_id <> ''", name=op.f("ck_vendor_invoices_file_id_valid")),
        sa.CheckConstraint(
            _trimmed("invoice_number"),
            name=op.f("ck_vendor_invoices_invoice_number_valid"),
        ),
        sa.CheckConstraint(
            "status IN ('received','matched','mismatch','approved','paid','rejected')",
            name=op.f("ck_vendor_invoices_status_valid"),
        ),
        sa.CheckConstraint("due_date >= invoice_date", name=op.f("ck_vendor_invoices_due_date_valid")),
        sa.CheckConstraint(
            "subtotal_amount >= 0 AND tax_amount >= 0 AND total_amount BETWEEN 0 AND 9007199254740991 "
            "AND total_amount = subtotal_amount::numeric + tax_amount",
            name=op.f("ck_vendor_invoices_amounts_valid"),
        ),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_vendor_invoices_updated_at_valid")),
        sa.ForeignKeyConstraint(
            ["approved_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
            name=op.f("fk_vendor_invoices_approved_by_staff_profile_id_tenant_id_role_profiles"),
        ),
        sa.ForeignKeyConstraint(
            ["purchase_order_id", "tenant_id", "vendor_id", "currency"],
            [
                "purchase_orders.id",
                "purchase_orders.tenant_id",
                "purchase_orders.vendor_id",
                "purchase_orders.currency",
            ],
            name=op.f("fk_vendor_invoices_purchase_order_id_tenant_id_vendor_id_currency_purchase_orders"),
        ),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f("fk_vendor_invoices_tenant_id_tenants")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_vendor_invoices")),
        sa.UniqueConstraint("id", "tenant_id", "purchase_order_id", name="uq_vendor_invoices_ref_order"),
    )
    op.create_index(
        "ix_vendor_invoices_order", "vendor_invoices", ["tenant_id", "purchase_order_id", "id"], unique=False
    )
    op.create_index(op.f("ix_vendor_invoices_tenant_id"), "vendor_invoices", ["tenant_id"], unique=False)
    op.create_table(
        "purchase_three_way_matches",
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("vendor_invoice_id", sa.String(length=128), nullable=False),
        sa.Column("purchase_order_id", sa.String(length=128), nullable=False),
        sa.Column("currency", sa.String(length=3), nullable=False),
        sa.Column("ordered_amount", sa.BigInteger(), nullable=False),
        sa.Column("received_amount", sa.BigInteger(), nullable=False),
        sa.Column("invoiced_amount", sa.BigInteger(), nullable=False),
        sa.Column("lines", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("result", sa.String(length=17), nullable=False),
        sa.Column("computed_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "CASE WHEN jsonb_typeof(lines) = 'array' THEN jsonb_array_length(lines) BETWEEN 1 AND 50 ELSE false END",
            name=op.f("ck_purchase_three_way_matches_lines_valid"),
        ),
        sa.CheckConstraint(
            "result <> 'match' OR invoiced_amount = ordered_amount",
            name=op.f("ck_purchase_three_way_matches_match_valid"),
        ),
        sa.CheckConstraint(
            "result IN ('match','quantity_mismatch','price_mismatch')",
            name=op.f("ck_purchase_three_way_matches_result_valid"),
        ),
        sa.CheckConstraint(
            "currency COLLATE \"C\" ~ '^[A-Z]{3}$'", name=op.f("ck_purchase_three_way_matches_currency_valid")
        ),
        sa.CheckConstraint(
            "ordered_amount BETWEEN 0 AND 9007199254740991 AND received_amount BETWEEN 0 AND 9007199254740991 "
            "AND invoiced_amount BETWEEN 0 AND 9007199254740991",
            name=op.f("ck_purchase_three_way_matches_amounts_valid"),
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id"], ["tenants.id"], name=op.f("fk_purchase_three_way_matches_tenant_id_tenants")
        ),
        sa.ForeignKeyConstraint(
            ["vendor_invoice_id", "tenant_id", "purchase_order_id"],
            ["vendor_invoices.id", "vendor_invoices.tenant_id", "vendor_invoices.purchase_order_id"],
            name=op.f("fk_purchase_three_way_matches_vendor_invoice_id_tenant_id_purchase_order_id_vendor_invoices"),
        ),
        sa.PrimaryKeyConstraint("tenant_id", "vendor_invoice_id", name=op.f("pk_purchase_three_way_matches")),
    )
    op.create_index(
        "ix_purchase_three_way_matches_order",
        "purchase_three_way_matches",
        ["tenant_id", "purchase_order_id", "vendor_invoice_id"],
        unique=False,
    )
    for table in TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON {table} "
            "USING (tenant_id = current_setting('app.tenant_id', true)) "
            "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
        )
        op.execute(f"GRANT SELECT, INSERT ON {table} TO nexus_app")
    op.execute("GRANT UPDATE ON purchase_orders, vendor_invoices TO nexus_app")


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_table(table)
    op.drop_constraint("uq_vendor_quotes_ref_vendor", "vendor_quotes", type_="unique")
    op.execute("DROP FUNCTION m58_order_total_ok(jsonb, bigint)")
