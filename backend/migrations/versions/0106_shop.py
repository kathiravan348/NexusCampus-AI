"""Campus shop and append-only till records."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import ARRAY, JSONB

revision = "0106_shop"
down_revision = "0105_canteen"
branch_labels = None
depends_on = None

_WHITESPACE = (
    r"U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005"
    r"\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'"
)


def _label(column: str, limit: int) -> str:
    length = rf"(length({column}) + regexp_count({column}, U&'[\+010000-\+10FFFF]'))"
    return f"{length} BETWEEN 1 AND {limit} AND {column} = btrim({column}, {_WHITESPACE})"


def upgrade() -> None:
    op.execute("""
        CREATE FUNCTION m55_unique_texts(items text[]) RETURNS boolean
        LANGUAGE sql IMMUTABLE SET search_path TO pg_catalog AS $$
        SELECT cardinality(items) = (SELECT count(DISTINCT item) FROM unnest(items) AS item)
        $$
    """)
    op.execute(r"""
        CREATE FUNCTION m55_valid_texts(items text[], max_length integer) RETURNS boolean
        LANGUAGE sql IMMUTABLE SET search_path TO pg_catalog AS $$
        SELECT NOT EXISTS (SELECT 1 FROM unnest(items) AS item WHERE item IS NULL
            OR length(item) + regexp_count(item, U&'[\+010000-\+10FFFF]') NOT BETWEEN 1 AND max_length
            OR item <> btrim(item, U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005'
                || U&'\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'))
        $$
    """)
    op.create_table(
        "shop_products",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("campus_id", sa.String(128), nullable=True),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("category", sa.Text(), nullable=False),
        sa.Column("grade_levels", ARRAY(sa.Text()), nullable=False),
        sa.Column("active", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("id", "tenant_id", name="uq_shop_products_ref_tenant"),
        sa.ForeignKeyConstraint(["campus_id", "tenant_id"], ["campuses.id", "campuses.tenant_id"]),
        sa.CheckConstraint(_label("name", 120), name=op.f("ck_shop_products_rule_1")),
        sa.CheckConstraint(
            "category IN ('uniform','books','stationery','kit','sports','other')",
            name=op.f("ck_shop_products_rule_2"),
        ),
        sa.CheckConstraint(
            "cardinality(grade_levels) <= 20 AND m55_valid_texts(grade_levels,20) AND m55_unique_texts(grade_levels)",
            name=op.f("ck_shop_products_rule_3"),
        ),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_shop_products_rule_4")),
    )
    op.create_index("ix_shop_products_tenant_id", "shop_products", ["tenant_id"])
    op.create_index("ix_shop_products_tenant_name", "shop_products", ["tenant_id", "name"])
    op.create_table(
        "shop_variants",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("product_id", sa.String(128), nullable=False),
        sa.Column("label", sa.Text(), nullable=False),
        sa.Column("sku", sa.Text(), nullable=False),
        sa.Column("price", sa.BigInteger(), nullable=False),
        sa.Column("currency", sa.Text(), nullable=False),
        sa.Column("stock_item_id", sa.String(128), nullable=True),
        sa.Column("active", sa.Boolean(), nullable=False),
        sa.UniqueConstraint("id", "tenant_id", name="uq_shop_variants_ref_tenant"),
        sa.ForeignKeyConstraint(["product_id", "tenant_id"], ["shop_products.id", "shop_products.tenant_id"]),
        sa.ForeignKeyConstraint(["stock_item_id", "tenant_id"], ["stock_items.id", "stock_items.tenant_id"]),
        sa.UniqueConstraint("tenant_id", "sku", name="uq_shop_variants_sku"),
        sa.CheckConstraint(_label("label", 40), name=op.f("ck_shop_variants_rule_1")),
        sa.CheckConstraint("sku COLLATE \"C\" ~ '^[A-Z0-9][A-Z0-9-]{0,31}$'", name=op.f("ck_shop_variants_rule_2")),
        sa.CheckConstraint("price BETWEEN 0 AND 9007199254740991", name=op.f("ck_shop_variants_rule_3")),
        sa.CheckConstraint("currency ~ '^[A-Z]{3}$'", name=op.f("ck_shop_variants_rule_4")),
    )
    op.create_index("ix_shop_variants_tenant_id", "shop_variants", ["tenant_id"])
    op.create_index("ix_shop_variants_tenant_product_id", "shop_variants", ["tenant_id", "product_id"])
    op.create_table(
        "shop_orders",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("campus_id", sa.String(128), nullable=False),
        sa.Column("learner_id", sa.String(128), nullable=True),
        sa.Column("placed_by_person_id", sa.String(128), nullable=False),
        sa.Column("total", sa.BigInteger(), nullable=False),
        sa.Column("currency", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("payment", sa.Text(), nullable=False),
        sa.Column("wallet_entry_id", sa.String(128), nullable=True),
        sa.Column("provider_reference", sa.Text(), nullable=True),
        sa.Column("collected_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("id", "tenant_id", name="uq_shop_orders_ref_tenant"),
        sa.ForeignKeyConstraint(["campus_id", "tenant_id"], ["campuses.id", "campuses.tenant_id"]),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.ForeignKeyConstraint(["wallet_entry_id", "tenant_id"], ["wallet_entries.id", "wallet_entries.tenant_id"]),
        sa.UniqueConstraint("tenant_id", "wallet_entry_id", name="uq_shop_orders_wallet_entry_id"),
        sa.CheckConstraint("total BETWEEN 0 AND 9007199254740991", name=op.f("ck_shop_orders_rule_1")),
        sa.CheckConstraint("currency ~ '^[A-Z]{3}$'", name=op.f("ck_shop_orders_rule_2")),
        sa.CheckConstraint(
            "status IN ('placed','paid','ready','collected','cancelled')",
            name=op.f("ck_shop_orders_rule_3"),
        ),
        sa.CheckConstraint("payment IN ('wallet','online','cash_on_collection')", name=op.f("ck_shop_orders_rule_4")),
        sa.CheckConstraint(
            "(payment = 'wallet' AND status IN ('paid','ready','collected')) = (wallet_entry_id IS NOT NULL)",
            name=op.f("ck_shop_orders_rule_5"),
        ),
        sa.CheckConstraint(
            "(payment = 'online' AND status IN ('paid','ready','collected')) = (provider_reference IS NOT NULL)",
            name=op.f("ck_shop_orders_rule_6"),
        ),
        sa.CheckConstraint(_label("provider_reference", 100), name=op.f("ck_shop_orders_rule_7")),
        sa.CheckConstraint("(status = 'collected') = (collected_at IS NOT NULL)", name=op.f("ck_shop_orders_rule_8")),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_shop_orders_rule_9")),
    )
    op.create_index("ix_shop_orders_tenant_id", "shop_orders", ["tenant_id"])
    op.create_index("ix_shop_orders_tenant_learner_id", "shop_orders", ["tenant_id", "learner_id"])
    op.create_index("ix_shop_orders_tenant_created_at", "shop_orders", ["tenant_id", "created_at"])
    op.create_table(
        "shop_order_lines",
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("order_id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("position", sa.Integer(), primary_key=True, nullable=False),
        sa.Column("variant_id", sa.String(128), nullable=False),
        sa.Column("quantity", sa.Integer(), nullable=False),
        sa.Column("unit_price", sa.BigInteger(), nullable=False),
        sa.ForeignKeyConstraint(["order_id", "tenant_id"], ["shop_orders.id", "shop_orders.tenant_id"]),
        sa.ForeignKeyConstraint(["variant_id", "tenant_id"], ["shop_variants.id", "shop_variants.tenant_id"]),
        sa.CheckConstraint("position BETWEEN 0 AND 29", name=op.f("ck_shop_order_lines_rule_1")),
        sa.CheckConstraint("quantity BETWEEN 1 AND 20", name=op.f("ck_shop_order_lines_rule_2")),
        sa.CheckConstraint("unit_price BETWEEN 0 AND 9007199254740991", name=op.f("ck_shop_order_lines_rule_3")),
    )
    op.create_index("ix_shop_order_lines_tenant_id", "shop_order_lines", ["tenant_id"])
    op.create_table(
        "shop_sales",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("campus_id", sa.String(128), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("returns_sale_id", sa.String(128), nullable=True),
        sa.Column("total", sa.BigInteger(), nullable=False),
        sa.Column("currency", sa.Text(), nullable=False),
        sa.Column("payment", sa.Text(), nullable=False),
        sa.Column("wallet_entry_id", sa.String(128), nullable=True),
        sa.Column("at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("client_id", sa.UUID(as_uuid=True), nullable=False),
        sa.Column("device_id", sa.String(128), nullable=True),
        sa.Column("recorded_by_staff_profile_id", sa.String(128), nullable=False),
        sa.UniqueConstraint("id", "tenant_id", name="uq_shop_sales_ref_tenant"),
        sa.ForeignKeyConstraint(["campus_id", "tenant_id"], ["campuses.id", "campuses.tenant_id"]),
        sa.ForeignKeyConstraint(["returns_sale_id", "tenant_id"], ["shop_sales.id", "shop_sales.tenant_id"]),
        sa.ForeignKeyConstraint(["wallet_entry_id", "tenant_id"], ["wallet_entries.id", "wallet_entries.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["recorded_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
        ),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_shop_sales_client_id"),
        sa.UniqueConstraint("tenant_id", "wallet_entry_id", name="uq_shop_sales_wallet_entry_id"),
        sa.CheckConstraint("kind IN ('sale','return')", name=op.f("ck_shop_sales_rule_1")),
        sa.CheckConstraint("(kind = 'return') = (returns_sale_id IS NOT NULL)", name=op.f("ck_shop_sales_rule_2")),
        sa.CheckConstraint("returns_sale_id <> id", name=op.f("ck_shop_sales_rule_3")),
        sa.CheckConstraint(
            "(kind = 'sale' AND total BETWEEN 0 AND 9007199254740991) OR (kind = 'return' AND total BETWEEN "
            "-9007199254740991 AND 0)",
            name=op.f("ck_shop_sales_rule_4"),
        ),
        sa.CheckConstraint("currency ~ '^[A-Z]{3}$'", name=op.f("ck_shop_sales_rule_5")),
        sa.CheckConstraint("payment IN ('wallet','cash')", name=op.f("ck_shop_sales_rule_6")),
        sa.CheckConstraint("(payment = 'wallet') = (wallet_entry_id IS NOT NULL)", name=op.f("ck_shop_sales_rule_7")),
    )
    op.create_index("ix_shop_sales_tenant_id", "shop_sales", ["tenant_id"])
    op.create_index("ix_shop_sales_tenant_at", "shop_sales", ["tenant_id", "at"])
    op.create_index("ix_shop_sales_tenant_returns_sale_id", "shop_sales", ["tenant_id", "returns_sale_id"])
    op.create_table(
        "shop_sale_lines",
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("sale_id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("position", sa.Integer(), primary_key=True, nullable=False),
        sa.Column("variant_id", sa.String(128), nullable=False),
        sa.Column("quantity", sa.Integer(), nullable=False),
        sa.Column("unit_price", sa.BigInteger(), nullable=False),
        sa.ForeignKeyConstraint(["sale_id", "tenant_id"], ["shop_sales.id", "shop_sales.tenant_id"]),
        sa.ForeignKeyConstraint(["variant_id", "tenant_id"], ["shop_variants.id", "shop_variants.tenant_id"]),
        sa.CheckConstraint("position BETWEEN 0 AND 29", name=op.f("ck_shop_sale_lines_rule_1")),
        sa.CheckConstraint("quantity BETWEEN -20 AND 20 AND quantity <> 0", name=op.f("ck_shop_sale_lines_rule_2")),
        sa.CheckConstraint("unit_price BETWEEN 0 AND 9007199254740991", name=op.f("ck_shop_sale_lines_rule_3")),
    )
    op.create_index("ix_shop_sale_lines_tenant_id", "shop_sale_lines", ["tenant_id"])
    op.create_table(
        "restock_suggestions",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("campus_id", sa.String(128), nullable=False),
        sa.Column("lines", JSONB(), nullable=False),
        sa.Column("reasons", ARRAY(sa.Text()), nullable=False),
        sa.Column("decision", sa.Text(), nullable=False),
        sa.Column("decided_by_staff_profile_id", sa.String(128), nullable=True),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("id", "tenant_id", name="uq_restock_suggestions_ref_tenant"),
        sa.ForeignKeyConstraint(["campus_id", "tenant_id"], ["campuses.id", "campuses.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["decided_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
        ),
        sa.CheckConstraint("jsonb_typeof(lines) = 'array'", name=op.f("ck_restock_suggestions_rule_1")),
        sa.CheckConstraint(
            "cardinality(reasons) BETWEEN 1 AND 5 AND m55_valid_texts(reasons,300)",
            name=op.f("ck_restock_suggestions_rule_2"),
        ),
        sa.CheckConstraint(
            "decision IN ('pending','accepted','edited','rejected')",
            name=op.f("ck_restock_suggestions_rule_3"),
        ),
        sa.CheckConstraint("(decision = 'pending') = (decided_at IS NULL)", name=op.f("ck_restock_suggestions_rule_4")),
        sa.CheckConstraint(
            "(decision = 'pending') = (decided_by_staff_profile_id IS NULL)",
            name=op.f("ck_restock_suggestions_rule_5"),
        ),
        sa.CheckConstraint("decided_at >= created_at", name=op.f("ck_restock_suggestions_rule_6")),
    )
    op.create_index("ix_restock_suggestions_tenant_id", "restock_suggestions", ["tenant_id"])
    op.create_index("ix_restock_suggestions_tenant_created_at", "restock_suggestions", ["tenant_id", "created_at"])
    for table in (
        "shop_products",
        "shop_variants",
        "shop_orders",
        "shop_order_lines",
        "shop_sales",
        "shop_sale_lines",
        "restock_suggestions",
    ):
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON {table} USING (tenant_id = current_setting('app.tenant_id', true)) "
            "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
        )
        op.execute(f"GRANT SELECT ON {table} TO nexus_app")
        if table != "restock_suggestions":
            op.execute(f"GRANT INSERT ON {table} TO nexus_app")
    op.execute(
        "GRANT UPDATE (campus_id, name, category, grade_levels, active, updated_at) ON shop_products TO nexus_app"
    )
    op.execute("GRANT UPDATE (label, price, active) ON shop_variants TO nexus_app")
    op.execute(
        "GRANT UPDATE (status, wallet_entry_id, provider_reference, collected_at, updated_at) ON shop_orders "
        "TO nexus_app"
    )
    op.execute(
        "GRANT UPDATE (decision, lines, decided_by_staff_profile_id, decided_at) ON restock_suggestions TO nexus_app"
    )
    op.execute("""
        CREATE FUNCTION m55_append_only() RETURNS trigger LANGUAGE plpgsql SET search_path TO pg_catalog AS $$
        BEGIN
            RAISE EXCEPTION 'Record is append-only' USING ERRCODE = 'insufficient_privilege';
        END $$
    """)
    for table in ("shop_sales", "shop_sale_lines"):
        op.execute(
            f"CREATE TRIGGER {table}_append_only BEFORE UPDATE OR DELETE ON {table} "
            "FOR EACH ROW EXECUTE FUNCTION m55_append_only()"
        )
        op.execute(
            f"CREATE TRIGGER {table}_no_truncate BEFORE TRUNCATE ON {table} "
            "FOR EACH STATEMENT EXECUTE FUNCTION m55_append_only()"
        )
    op.execute("""
        CREATE FUNCTION m55_sale_line_sign() RETURNS trigger LANGUAGE plpgsql
        SET search_path TO pg_catalog AS $$
        BEGIN
            IF EXISTS (SELECT 1 FROM public.shop_sales
                WHERE id = NEW.sale_id AND tenant_id = NEW.tenant_id
                AND ((kind = 'return') <> (NEW.quantity < 0))) THEN
                RAISE EXCEPTION 'Invalid sale line sign' USING ERRCODE = 'check_violation';
            END IF;
            RETURN NEW;
        END $$
    """)
    op.execute(
        "CREATE TRIGGER shop_sale_line_sign BEFORE INSERT ON shop_sale_lines "
        "FOR EACH ROW EXECUTE FUNCTION m55_sale_line_sign()"
    )


def downgrade() -> None:
    for table in (
        "restock_suggestions",
        "shop_sale_lines",
        "shop_sales",
        "shop_order_lines",
        "shop_orders",
        "shop_variants",
        "shop_products",
    ):
        op.drop_table(table)
    op.execute("DROP FUNCTION m55_append_only()")
    op.execute("DROP FUNCTION m55_sale_line_sign()")
    op.execute("DROP FUNCTION m55_valid_texts(text[], integer)")
    op.execute("DROP FUNCTION m55_unique_texts(text[])")
