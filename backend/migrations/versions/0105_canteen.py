"""Canteen records and append-only till sales."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import ARRAY, JSONB

revision = "0105_canteen"
down_revision = "0104_wallet"
branch_labels = None
depends_on = None


_UTF16_LENGTH = r"(length(name) + regexp_count(name, U&'[\+010000-\+10FFFF]'))"
_WHITESPACE = (
    r"U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005"
    r"\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'"
)


def _label(limit: int) -> str:
    return f"{_UTF16_LENGTH} BETWEEN 1 AND {limit} AND name = btrim(name, {_WHITESPACE})"


def upgrade() -> None:
    op.execute("""
        CREATE FUNCTION m54_unique_tags(tags text[]) RETURNS boolean
        LANGUAGE sql IMMUTABLE SET search_path TO pg_catalog AS $$
        SELECT cardinality(tags) = (SELECT count(DISTINCT tag) FROM unnest(tags) AS tag)
        $$
    """)
    op.execute(r"""
        CREATE FUNCTION m54_valid_reasons(reasons text[]) RETURNS boolean
        LANGUAGE sql IMMUTABLE SET search_path TO pg_catalog AS $$
        SELECT NOT EXISTS (SELECT 1 FROM unnest(reasons) AS reason
            WHERE reason IS NULL
            OR length(reason) + regexp_count(reason, U&'[\+010000-\+10FFFF]') NOT BETWEEN 1 AND 300
            OR reason <> btrim(reason, U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005'
                || U&'\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'))
        $$
    """)
    op.create_table(
        "menu_items",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("category", sa.Text(), nullable=False),
        sa.Column("price", sa.BigInteger(), nullable=False),
        sa.Column("currency", sa.Text(), nullable=False),
        sa.Column("allergen_tags", ARRAY(sa.Text()), nullable=False),
        sa.Column("diet_tags", ARRAY(sa.Text()), nullable=False),
        sa.Column("active", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("id", "tenant_id", name="uq_menu_items_ref_tenant"),
        sa.CheckConstraint(_label(120), name=op.f("ck_menu_items_rule_1")),
        sa.CheckConstraint("category IN ('main','side','snack','drink','dessert')", name=op.f("ck_menu_items_rule_2")),
        sa.CheckConstraint("price BETWEEN 0 AND 9007199254740991", name=op.f("ck_menu_items_rule_3")),
        sa.CheckConstraint("currency ~ '^[A-Z]{3}$'", name=op.f("ck_menu_items_rule_4")),
        sa.CheckConstraint(
            "cardinality(allergen_tags) BETWEEN 0 AND 14 AND allergen_tags <@ ARRAY['gluten',"
            "'crustaceans','eggs','fish','peanuts','soy','milk','tree_nuts','celery','mustard','sesame',"
            "'sulphites','lupin','molluscs'] AND m54_unique_tags(allergen_tags)",
            name=op.f("ck_menu_items_rule_5"),
        ),
        sa.CheckConstraint(
            "cardinality(diet_tags) BETWEEN 0 AND 6 AND diet_tags <@ ARRAY['vegetarian','vegan','halal',"
            "'kosher','jain','no_onion_garlic'] AND m54_unique_tags(diet_tags)",
            name=op.f("ck_menu_items_rule_6"),
        ),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_menu_items_rule_7")),
    )
    op.create_index("ix_menu_items_tenant_id", "menu_items", ["tenant_id"])
    op.create_table(
        "daily_menus",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("campus_id", sa.String(128), nullable=False),
        sa.Column("date", sa.Date(), nullable=False),
        sa.Column("service", sa.Text(), nullable=False),
        sa.Column("published_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(["campus_id", "tenant_id"], ["campuses.id", "campuses.tenant_id"]),
        sa.UniqueConstraint("id", "tenant_id", name="uq_daily_menus_ref_tenant"),
        sa.CheckConstraint("service IN ('breakfast','lunch','snack','dinner')", name=op.f("ck_daily_menus_rule_1")),
    )
    op.create_index("ix_daily_menus_tenant_date", "daily_menus", ["tenant_id", "date"])
    op.create_index("ix_daily_menus_tenant_id", "daily_menus", ["tenant_id"])
    op.create_table(
        "daily_menu_items",
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("daily_menu_id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("position", sa.Integer(), primary_key=True, nullable=False),
        sa.Column("item_id", sa.String(128), nullable=False),
        sa.ForeignKeyConstraint(["daily_menu_id", "tenant_id"], ["daily_menus.id", "daily_menus.tenant_id"]),
        sa.ForeignKeyConstraint(["item_id", "tenant_id"], ["menu_items.id", "menu_items.tenant_id"]),
        sa.UniqueConstraint("tenant_id", "daily_menu_id", "item_id", name="uq_daily_menu_items_daily_menu_id_item_id"),
        sa.CheckConstraint("position BETWEEN 0 AND 39", name=op.f("ck_daily_menu_items_rule_1")),
    )
    op.create_index("ix_daily_menu_items_tenant_id", "daily_menu_items", ["tenant_id"])
    op.create_table(
        "meal_plans",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("learner_id", sa.String(128), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("services", ARRAY(sa.Text()), nullable=False),
        sa.Column("starts_on", sa.Date(), nullable=False),
        sa.Column("ends_on", sa.Date(), nullable=False),
        sa.Column("price", sa.BigInteger(), nullable=False),
        sa.Column("currency", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.UniqueConstraint("id", "tenant_id", name="uq_meal_plans_ref_tenant"),
        sa.CheckConstraint(_label(80), name=op.f("ck_meal_plans_rule_1")),
        sa.CheckConstraint(
            "cardinality(services) BETWEEN 1 AND 4 AND services <@ ARRAY['breakfast','lunch','snack',"
            "'dinner'] AND m54_unique_tags(services)",
            name=op.f("ck_meal_plans_rule_2"),
        ),
        sa.CheckConstraint("ends_on >= starts_on", name=op.f("ck_meal_plans_rule_3")),
        sa.CheckConstraint("price BETWEEN 0 AND 9007199254740991", name=op.f("ck_meal_plans_rule_4")),
        sa.CheckConstraint("currency ~ '^[A-Z]{3}$'", name=op.f("ck_meal_plans_rule_5")),
        sa.CheckConstraint("status IN ('active','paused','ended')", name=op.f("ck_meal_plans_rule_6")),
    )
    op.create_index("ix_meal_plans_tenant_learner_id", "meal_plans", ["tenant_id", "learner_id"])
    op.create_index("ix_meal_plans_tenant_id", "meal_plans", ["tenant_id"])
    op.create_table(
        "pre_orders",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("learner_id", sa.String(128), nullable=False),
        sa.Column("daily_menu_id", sa.String(128), nullable=False),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("placed_by_person_id", sa.String(128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.ForeignKeyConstraint(["daily_menu_id", "tenant_id"], ["daily_menus.id", "daily_menus.tenant_id"]),
        sa.UniqueConstraint("id", "tenant_id", name="uq_pre_orders_ref_tenant"),
        sa.CheckConstraint(
            "status IN ('placed','collected','cancelled','refused_allergy')",
            name=op.f("ck_pre_orders_rule_1"),
        ),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_pre_orders_rule_2")),
    )
    op.create_index("ix_pre_orders_tenant_learner_id", "pre_orders", ["tenant_id", "learner_id"])
    op.create_index("ix_pre_orders_tenant_daily_menu_id", "pre_orders", ["tenant_id", "daily_menu_id"])
    op.create_index("ix_pre_orders_tenant_created_at", "pre_orders", ["tenant_id", "created_at"])
    op.create_index("ix_pre_orders_tenant_id", "pre_orders", ["tenant_id"])
    op.create_table(
        "pre_order_items",
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("pre_order_id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("position", sa.Integer(), primary_key=True, nullable=False),
        sa.Column("item_id", sa.String(128), nullable=False),
        sa.ForeignKeyConstraint(["pre_order_id", "tenant_id"], ["pre_orders.id", "pre_orders.tenant_id"]),
        sa.ForeignKeyConstraint(["item_id", "tenant_id"], ["menu_items.id", "menu_items.tenant_id"]),
        sa.CheckConstraint("position BETWEEN 0 AND 9", name=op.f("ck_pre_order_items_rule_1")),
    )
    op.create_index("ix_pre_order_items_tenant_id", "pre_order_items", ["tenant_id"])
    op.create_table(
        "pos_sales",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("campus_id", sa.String(128), nullable=False),
        sa.Column("buyer_kind", sa.Text(), nullable=False),
        sa.Column("buyer_ref_id", sa.String(128), nullable=True),
        sa.Column("total", sa.BigInteger(), nullable=False),
        sa.Column("currency", sa.Text(), nullable=False),
        sa.Column("payment", sa.Text(), nullable=False),
        sa.Column("wallet_entry_id", sa.String(128), nullable=True),
        sa.Column("override_reason", sa.Text(), nullable=True),
        sa.Column("override_by_staff_profile_id", sa.String(128), nullable=True),
        sa.Column("at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("client_id", sa.UUID(as_uuid=True), nullable=False),
        sa.Column("device_id", sa.String(128), nullable=True),
        sa.Column("recorded_by_staff_profile_id", sa.String(128), nullable=False),
        sa.ForeignKeyConstraint(["campus_id", "tenant_id"], ["campuses.id", "campuses.tenant_id"]),
        sa.ForeignKeyConstraint(["buyer_ref_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]),
        sa.ForeignKeyConstraint(["wallet_entry_id", "tenant_id"], ["wallet_entries.id", "wallet_entries.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["override_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
        ),
        sa.ForeignKeyConstraint(
            ["recorded_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_pos_sales_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_pos_sales_client_id"),
        sa.UniqueConstraint("tenant_id", "wallet_entry_id", name="uq_pos_sales_wallet_entry_id"),
        sa.CheckConstraint("buyer_kind IN ('learner','staff','guest')", name=op.f("ck_pos_sales_rule_1")),
        sa.CheckConstraint("(buyer_kind = 'guest') = (buyer_ref_id IS NULL)", name=op.f("ck_pos_sales_rule_2")),
        sa.CheckConstraint("total BETWEEN 0 AND 9007199254740991", name=op.f("ck_pos_sales_rule_3")),
        sa.CheckConstraint("currency ~ '^[A-Z]{3}$'", name=op.f("ck_pos_sales_rule_4")),
        sa.CheckConstraint("payment IN ('wallet','cash','meal_plan')", name=op.f("ck_pos_sales_rule_5")),
        sa.CheckConstraint("(payment = 'wallet') = (wallet_entry_id IS NOT NULL)", name=op.f("ck_pos_sales_rule_6")),
        sa.CheckConstraint(
            "(override_reason IS NULL) = (override_by_staff_profile_id IS NULL)",
            name=op.f("ck_pos_sales_rule_7"),
        ),
        sa.CheckConstraint("m87_valid_ciphertext(override_reason)", name=op.f("ck_pos_sales_rule_8")),
    )
    op.create_index("ix_pos_sales_tenant_at", "pos_sales", ["tenant_id", "at"])
    op.create_index("ix_pos_sales_tenant_id", "pos_sales", ["tenant_id"])
    op.create_table(
        "pos_sale_lines",
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("pos_sale_id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("position", sa.Integer(), primary_key=True, nullable=False),
        sa.Column("item_id", sa.String(128), nullable=False),
        sa.Column("quantity", sa.Integer(), nullable=False),
        sa.Column("unit_price", sa.BigInteger(), nullable=False),
        sa.ForeignKeyConstraint(["pos_sale_id", "tenant_id"], ["pos_sales.id", "pos_sales.tenant_id"]),
        sa.ForeignKeyConstraint(["item_id", "tenant_id"], ["menu_items.id", "menu_items.tenant_id"]),
        sa.CheckConstraint("position BETWEEN 0 AND 19", name=op.f("ck_pos_sale_lines_rule_1")),
        sa.CheckConstraint("quantity BETWEEN 1 AND 20", name=op.f("ck_pos_sale_lines_rule_2")),
        sa.CheckConstraint("unit_price BETWEEN 0 AND 9007199254740991", name=op.f("ck_pos_sale_lines_rule_3")),
    )
    op.create_index("ix_pos_sale_lines_tenant_id", "pos_sale_lines", ["tenant_id"])
    op.create_table(
        "demand_forecasts",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("daily_menu_id", sa.String(128), nullable=False),
        sa.Column("lines", JSONB(), nullable=False),
        sa.Column("expected_waste_portions", sa.BigInteger(), nullable=False),
        sa.Column("reasons", ARRAY(sa.Text()), nullable=False),
        sa.Column("decision", sa.Text(), nullable=False),
        sa.Column("decided_by_staff_profile_id", sa.String(128), nullable=True),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["daily_menu_id", "tenant_id"], ["daily_menus.id", "daily_menus.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["decided_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_demand_forecasts_ref_tenant"),
        sa.CheckConstraint("jsonb_typeof(lines) = 'array'", name=op.f("ck_demand_forecasts_rule_1")),
        sa.CheckConstraint(
            "expected_waste_portions BETWEEN 0 AND 9007199254740991",
            name=op.f("ck_demand_forecasts_rule_2"),
        ),
        sa.CheckConstraint(
            "cardinality(reasons) BETWEEN 1 AND 5 AND m54_valid_reasons(reasons)",
            name=op.f("ck_demand_forecasts_rule_3"),
        ),
        sa.CheckConstraint(
            "decision IN ('pending','accepted','edited','rejected')",
            name=op.f("ck_demand_forecasts_rule_4"),
        ),
        sa.CheckConstraint("(decision = 'pending') = (decided_at IS NULL)", name=op.f("ck_demand_forecasts_rule_5")),
        sa.CheckConstraint(
            "(decision = 'pending') = (decided_by_staff_profile_id IS NULL)",
            name=op.f("ck_demand_forecasts_rule_6"),
        ),
        sa.CheckConstraint("decided_at >= created_at", name=op.f("ck_demand_forecasts_rule_7")),
    )
    op.create_index("ix_demand_forecasts_tenant_daily_menu_id", "demand_forecasts", ["tenant_id", "daily_menu_id"])
    op.create_index("ix_demand_forecasts_tenant_created_at", "demand_forecasts", ["tenant_id", "created_at"])
    op.create_index("ix_demand_forecasts_tenant_id", "demand_forecasts", ["tenant_id"])
    for table in (
        "menu_items",
        "daily_menus",
        "daily_menu_items",
        "meal_plans",
        "pre_orders",
        "pre_order_items",
        "pos_sales",
        "pos_sale_lines",
        "demand_forecasts",
    ):
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON {table} USING (tenant_id = current_setting('app.tenant_id', true)) "
            "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
        )
        op.execute(f"GRANT SELECT ON {table} TO nexus_app")
        if table != "demand_forecasts":
            op.execute(f"GRANT INSERT ON {table} TO nexus_app")
    op.execute(
        "GRANT UPDATE (name, category, price, currency, allergen_tags, diet_tags, active, "
        "updated_at) ON menu_items TO nexus_app"
    )
    op.execute("GRANT UPDATE (published_at) ON daily_menus TO nexus_app")
    op.execute("GRANT UPDATE (status) ON meal_plans TO nexus_app")
    op.execute("GRANT UPDATE (status, updated_at) ON pre_orders TO nexus_app")
    op.execute(
        "GRANT UPDATE (decision, lines, decided_by_staff_profile_id, decided_at) ON demand_forecasts TO nexus_app"
    )
    op.execute("""
        CREATE FUNCTION m54_append_only() RETURNS trigger LANGUAGE plpgsql SET search_path TO pg_catalog AS $$
        BEGIN
            RAISE EXCEPTION 'Record is append-only' USING ERRCODE = 'insufficient_privilege';
        END $$
    """)
    for table in ("pos_sales", "pos_sale_lines"):
        op.execute(
            f"CREATE TRIGGER {table}_append_only BEFORE UPDATE OR DELETE ON {table} "
            "FOR EACH ROW EXECUTE FUNCTION m54_append_only()"
        )
        op.execute(
            f"CREATE TRIGGER {table}_no_truncate BEFORE TRUNCATE ON {table} "
            "FOR EACH STATEMENT EXECUTE FUNCTION m54_append_only()"
        )


def downgrade() -> None:
    for table in (
        "demand_forecasts",
        "pos_sale_lines",
        "pos_sales",
        "pre_order_items",
        "pre_orders",
        "meal_plans",
        "daily_menu_items",
        "daily_menus",
        "menu_items",
    ):
        op.drop_table(table)
    op.execute("DROP FUNCTION m54_append_only()")
    op.execute("DROP FUNCTION m54_unique_tags(text[])")
    op.execute("DROP FUNCTION m54_valid_reasons(text[])")
