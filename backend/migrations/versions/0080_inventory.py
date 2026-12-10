"""M57 inventory and assets (NEX-446)."""

import sqlalchemy as sa
from alembic import op

revision = "0080_inventory"
down_revision = "0079_cover"
branch_labels = None
depends_on = None

TABLES = ("inventory_stores", "stock_items", "stock_movements", "stock_levels", "assets")


def upgrade() -> None:
    op.create_table(
        "inventory_stores",
        sa.Column("institution_id", sa.String(length=128), nullable=False),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("code", sa.String(length=20), nullable=False),
        sa.Column("custodian_staff_profile_id", sa.String(length=128), nullable=True),
        sa.Column("active", sa.Boolean(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint(
            "name ~ '[^[:space:]]' AND name !~ '^[[:space:]]|[[:space:]]$'", name=op.f("ck_inventory_stores_name_valid")
        ),
        sa.CheckConstraint("code COLLATE \"C\" ~ '^[A-Z0-9-]{2,20}$'", name=op.f("ck_inventory_stores_code_valid")),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_inventory_stores_updated_at_valid")),
        sa.ForeignKeyConstraint(
            ["custodian_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
            name=op.f("fk_inventory_stores_custodian_staff_profile_id_tenant_id_role_profiles"),
        ),
        sa.ForeignKeyConstraint(
            ["institution_id", "tenant_id"],
            ["institutions.id", "institutions.tenant_id"],
            name=op.f("fk_inventory_stores_institution_id_tenant_id_institutions"),
        ),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f("fk_inventory_stores_tenant_id_tenants")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_inventory_stores")),
        sa.UniqueConstraint("id", "tenant_id", name="uq_inventory_stores_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "code", name="uq_inventory_stores_tenant_code"),
    )
    op.create_index(op.f("ix_inventory_stores_tenant_id"), "inventory_stores", ["tenant_id"], unique=False)
    op.create_table(
        "stock_items",
        sa.Column("sku", sa.String(length=40), nullable=False),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("unit", sa.String(length=5), nullable=False),
        sa.Column("reorder_level", sa.BigInteger(), nullable=False),
        sa.Column("reorder_quantity", sa.BigInteger(), nullable=False),
        sa.Column("unit_cost", sa.BigInteger(), nullable=False),
        sa.Column("currency", sa.String(length=3), nullable=False),
        sa.Column("active", sa.Boolean(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint(
            "name ~ '[^[:space:]]' AND name !~ '^[[:space:]]|[[:space:]]$'", name=op.f("ck_stock_items_name_valid")
        ),
        sa.CheckConstraint(
            "unit IN ('each', 'box', 'pack', 'kg', 'litre', 'metre', 'ream')", name=op.f("ck_stock_items_unit_valid")
        ),
        sa.CheckConstraint("currency COLLATE \"C\" ~ '^[A-Z]{3}$'", name=op.f("ck_stock_items_currency_valid")),
        sa.CheckConstraint(
            "reorder_level BETWEEN 0 AND 9007199254740991", name=op.f("ck_stock_items_reorder_level_valid")
        ),
        sa.CheckConstraint(
            "reorder_quantity BETWEEN 0 AND 9007199254740991", name=op.f("ck_stock_items_reorder_quantity_valid")
        ),
        sa.CheckConstraint("sku COLLATE \"C\" ~ '^[A-Z0-9-]{2,40}$'", name=op.f("ck_stock_items_sku_valid")),
        sa.CheckConstraint("unit_cost BETWEEN 0 AND 9007199254740991", name=op.f("ck_stock_items_unit_cost_valid")),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_stock_items_updated_at_valid")),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f("fk_stock_items_tenant_id_tenants")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_stock_items")),
        sa.UniqueConstraint("id", "tenant_id", name="uq_stock_items_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "sku", name="uq_stock_items_tenant_sku"),
    )
    op.create_index(op.f("ix_stock_items_tenant_id"), "stock_items", ["tenant_id"], unique=False)
    op.create_table(
        "stock_movements",
        sa.Column("client_id", sa.Uuid(), nullable=False),
        sa.Column("store_id", sa.String(length=128), nullable=False),
        sa.Column("stock_item_id", sa.String(length=128), nullable=False),
        sa.Column("kind", sa.String(length=16), nullable=False),
        sa.Column("quantity", sa.BigInteger(), nullable=False),
        sa.Column("counterpart_store_id", sa.String(length=128), nullable=True),
        sa.Column("issued_to_staff_profile_id", sa.String(length=128), nullable=True),
        sa.Column("reason", sa.String(length=300), nullable=True),
        sa.Column("recorded_by_staff_profile_id", sa.String(length=128), nullable=False),
        sa.Column("occurred_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint(
            "(NOT (kind IN ('adjustment', 'count_correction')) OR reason IS NOT NULL) AND "
            "(reason IS NULL OR (reason ~ '[^[:space:]]' AND reason !~ '^[[:space:]]|[[:space:]]$'))",
            name=op.f("ck_stock_movements_reason_valid"),
        ),
        sa.CheckConstraint(
            "(kind IN ('transfer_in', 'transfer_out')) = (counterpart_store_id IS NOT NULL) "
            "AND counterpart_store_id IS DISTINCT FROM store_id",
            name=op.f("ck_stock_movements_counterpart_valid"),
        ),
        sa.CheckConstraint(
            "issued_to_staff_profile_id IS NULL OR kind = 'issue'", name=op.f("ck_stock_movements_recipient_valid")
        ),
        sa.CheckConstraint(
            "kind IN ('receipt', 'issue', 'transfer_out', 'transfer_in', 'adjustment', 'count_correction')",
            name=op.f("ck_stock_movements_kind_valid"),
        ),
        sa.CheckConstraint(
            "quantity BETWEEN -9007199254740991 AND 9007199254740991 AND quantity <> 0 "
            "AND (kind IN ('adjustment', 'count_correction') OR quantity > 0)",
            name=op.f("ck_stock_movements_quantity_valid"),
        ),
        sa.CheckConstraint("occurred_at <= created_at", name=op.f("ck_stock_movements_occurred_at_valid")),
        sa.ForeignKeyConstraint(
            ["counterpart_store_id", "tenant_id"],
            ["inventory_stores.id", "inventory_stores.tenant_id"],
            name=op.f("fk_stock_movements_counterpart_store_id_tenant_id_inventory_stores"),
        ),
        sa.ForeignKeyConstraint(
            ["issued_to_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
            name=op.f("fk_stock_movements_issued_to_staff_profile_id_tenant_id_role_profiles"),
        ),
        sa.ForeignKeyConstraint(
            ["recorded_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
            name=op.f("fk_stock_movements_recorded_by_staff_profile_id_tenant_id_role_profiles"),
        ),
        sa.ForeignKeyConstraint(
            ["stock_item_id", "tenant_id"],
            ["stock_items.id", "stock_items.tenant_id"],
            name=op.f("fk_stock_movements_stock_item_id_tenant_id_stock_items"),
        ),
        sa.ForeignKeyConstraint(
            ["store_id", "tenant_id"],
            ["inventory_stores.id", "inventory_stores.tenant_id"],
            name=op.f("fk_stock_movements_store_id_tenant_id_inventory_stores"),
        ),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f("fk_stock_movements_tenant_id_tenants")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_stock_movements")),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_stock_movements_tenant_client"),
    )
    op.create_index("ix_stock_movements_item", "stock_movements", ["tenant_id", "stock_item_id", "id"], unique=False)
    op.create_index("ix_stock_movements_store", "stock_movements", ["tenant_id", "store_id", "id"], unique=False)
    op.create_index(op.f("ix_stock_movements_tenant_id"), "stock_movements", ["tenant_id"], unique=False)
    op.create_table(
        "stock_levels",
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("store_id", sa.String(length=128), nullable=False),
        sa.Column("stock_item_id", sa.String(length=128), nullable=False),
        sa.Column("on_hand", sa.BigInteger(), nullable=False),
        sa.CheckConstraint("on_hand BETWEEN 0 AND 9007199254740991", name=op.f("ck_stock_levels_on_hand_valid")),
        sa.ForeignKeyConstraint(
            ["stock_item_id", "tenant_id"],
            ["stock_items.id", "stock_items.tenant_id"],
            name=op.f("fk_stock_levels_stock_item_id_tenant_id_stock_items"),
        ),
        sa.ForeignKeyConstraint(
            ["store_id", "tenant_id"],
            ["inventory_stores.id", "inventory_stores.tenant_id"],
            name=op.f("fk_stock_levels_store_id_tenant_id_inventory_stores"),
        ),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f("fk_stock_levels_tenant_id_tenants")),
        sa.PrimaryKeyConstraint("tenant_id", "store_id", "stock_item_id", name=op.f("pk_stock_levels")),
    )
    op.create_table(
        "assets",
        sa.Column("institution_id", sa.String(length=128), nullable=False),
        sa.Column("tag", sa.String(length=30), nullable=False),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("category", sa.String(length=9), nullable=False),
        sa.Column("location_text", sa.String(length=200), nullable=True),
        sa.Column("custodian_staff_profile_id", sa.String(length=128), nullable=True),
        sa.Column("purchased_on", sa.Date(), nullable=False),
        sa.Column("purchase_cost", sa.BigInteger(), nullable=False),
        sa.Column("currency", sa.String(length=3), nullable=False),
        sa.Column("depreciation_method", sa.String(length=13), nullable=False),
        sa.Column("useful_life_months", sa.Integer(), nullable=True),
        sa.Column("residual_value", sa.BigInteger(), nullable=False),
        sa.Column("status", sa.String(length=12), nullable=False),
        sa.Column("disposed_on", sa.Date(), nullable=True),
        sa.Column("photo_file_id", sa.String(length=128), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint(
            "(depreciation_method = 'straight_line') = (useful_life_months IS NOT NULL) "
            "AND (useful_life_months IS NULL OR useful_life_months BETWEEN 1 AND 600)",
            name=op.f("ck_assets_life_valid"),
        ),
        sa.CheckConstraint(
            "(status = 'disposed') = (disposed_on IS NOT NULL) AND disposed_on >= purchased_on",
            name=op.f("ck_assets_disposed_on_valid"),
        ),
        sa.CheckConstraint(
            "category IN ('furniture', 'it', 'lab', 'vehicle', 'sports', 'building', 'other')",
            name=op.f("ck_assets_category_valid"),
        ),
        sa.CheckConstraint("depreciation_method IN ('straight_line', 'none')", name=op.f("ck_assets_method_valid")),
        sa.CheckConstraint(
            "location_text IS NULL OR (location_text ~ '[^[:space:]]' "
            "AND location_text !~ '^[[:space:]]|[[:space:]]$')",
            name=op.f("ck_assets_location_valid"),
        ),
        sa.CheckConstraint(
            "name ~ '[^[:space:]]' AND name !~ '^[[:space:]]|[[:space:]]$'", name=op.f("ck_assets_name_valid")
        ),
        sa.CheckConstraint(
            "status IN ('in_use', 'in_store', 'under_repair', 'disposed', 'lost')", name=op.f("ck_assets_status_valid")
        ),
        sa.CheckConstraint("currency COLLATE \"C\" ~ '^[A-Z]{3}$'", name=op.f("ck_assets_currency_valid")),
        sa.CheckConstraint("photo_file_id IS NULL OR length(photo_file_id) >= 1", name=op.f("ck_assets_photo_valid")),
        sa.CheckConstraint("purchase_cost BETWEEN 1 AND 9007199254740991", name=op.f("ck_assets_purchase_cost_valid")),
        sa.CheckConstraint("residual_value BETWEEN 0 AND purchase_cost", name=op.f("ck_assets_residual_value_valid")),
        sa.CheckConstraint("tag COLLATE \"C\" ~ '^[A-Z0-9-]{3,30}$'", name=op.f("ck_assets_tag_valid")),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_assets_updated_at_valid")),
        sa.ForeignKeyConstraint(
            ["custodian_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
            name=op.f("fk_assets_custodian_staff_profile_id_tenant_id_role_profiles"),
        ),
        sa.ForeignKeyConstraint(
            ["institution_id", "tenant_id"],
            ["institutions.id", "institutions.tenant_id"],
            name=op.f("fk_assets_institution_id_tenant_id_institutions"),
        ),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f("fk_assets_tenant_id_tenants")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_assets")),
        sa.UniqueConstraint("id", "tenant_id", name="uq_assets_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "tag", name="uq_assets_tenant_tag"),
    )
    op.create_index(op.f("ix_assets_tenant_id"), "assets", ["tenant_id"], unique=False)

    for table in TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON {table} "
            "USING (tenant_id = current_setting('app.tenant_id', true)) "
            "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
        )
        op.execute(f"GRANT SELECT ON {table} TO nexus_app")

    op.execute("GRANT INSERT ON stock_movements TO nexus_app")
    op.execute("GRANT INSERT, UPDATE ON stock_levels TO nexus_app")
    op.execute("GRANT UPDATE ON assets TO nexus_app")


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_table(table)
