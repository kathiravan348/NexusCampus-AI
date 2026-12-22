"""Link shop variants to their inventory store."""

import sqlalchemy as sa
from alembic import op

revision = "0127_m55_variant_stock_store"
down_revision = "0126_m56_wallet_open_grant"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("shop_variants", sa.Column("stock_store_id", sa.String(128), nullable=True))
    op.create_foreign_key(
        "fk_shop_variants_stock_store_id_inventory_stores",
        "shop_variants",
        "inventory_stores",
        ["stock_store_id", "tenant_id"],
        ["id", "tenant_id"],
    )
    op.create_check_constraint(
        op.f("ck_shop_variants_stock_store_requires_item"),
        "shop_variants",
        "stock_store_id IS NULL OR stock_item_id IS NOT NULL",
    )
    op.execute("GRANT UPDATE (stock_store_id) ON shop_variants TO nexus_app")


def downgrade() -> None:
    op.execute("REVOKE UPDATE (stock_store_id) ON shop_variants FROM nexus_app")
    op.drop_column("shop_variants", "stock_store_id")
