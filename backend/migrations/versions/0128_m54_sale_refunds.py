"""Append-only refunds and voids of canteen till sales."""

import sqlalchemy as sa
from alembic import op

revision = "0128_m54_sale_refunds"
down_revision = "0127_m55_variant_stock_store"
branch_labels = None
depends_on = None

TABLES = ("pos_sale_refunds", "pos_sale_refund_lines")


def upgrade() -> None:
    op.create_table(
        "pos_sale_refunds",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("pos_sale_id", sa.String(128), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("total", sa.BigInteger(), nullable=False),
        sa.Column("currency", sa.Text(), nullable=False),
        sa.Column("reason", sa.Text(), nullable=False),
        sa.Column("wallet_entry_id", sa.String(128), nullable=True),
        sa.Column("recorded_by_staff_profile_id", sa.String(128), nullable=False),
        sa.Column("at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["pos_sale_id", "tenant_id"], ["pos_sales.id", "pos_sales.tenant_id"]),
        sa.ForeignKeyConstraint(["wallet_entry_id", "tenant_id"], ["wallet_entries.id", "wallet_entries.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["recorded_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_pos_sale_refunds_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "wallet_entry_id", name="uq_pos_sale_refunds_wallet_entry_id"),
        sa.CheckConstraint("kind IN ('refund','void')", name=op.f("ck_pos_sale_refunds_rule_1")),
        sa.CheckConstraint("total BETWEEN 0 AND 9007199254740991", name=op.f("ck_pos_sale_refunds_rule_2")),
        sa.CheckConstraint("currency ~ '^[A-Z]{3}$'", name=op.f("ck_pos_sale_refunds_rule_3")),
        sa.CheckConstraint(
            "reason IN ('wrong_item','quality','duplicate','other')", name=op.f("ck_pos_sale_refunds_rule_4")
        ),
    )
    op.create_index("ix_pos_sale_refunds_tenant_id", "pos_sale_refunds", ["tenant_id"])
    op.create_index("ix_pos_sale_refunds_tenant_sale", "pos_sale_refunds", ["tenant_id", "pos_sale_id"])
    op.create_index("ix_pos_sale_refunds_tenant_at", "pos_sale_refunds", ["tenant_id", "at"])
    op.create_index(
        "uq_pos_sale_refunds_void",
        "pos_sale_refunds",
        ["tenant_id", "pos_sale_id"],
        unique=True,
        postgresql_where=sa.text("kind = 'void'"),
    )
    op.create_table(
        "pos_sale_refund_lines",
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("refund_id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("position", sa.Integer(), primary_key=True, nullable=False),
        sa.Column("item_id", sa.String(128), nullable=False),
        sa.Column("quantity", sa.Integer(), nullable=False),
        sa.Column("unit_price", sa.BigInteger(), nullable=False),
        sa.ForeignKeyConstraint(["refund_id", "tenant_id"], ["pos_sale_refunds.id", "pos_sale_refunds.tenant_id"]),
        sa.ForeignKeyConstraint(["item_id", "tenant_id"], ["menu_items.id", "menu_items.tenant_id"]),
        sa.CheckConstraint("position BETWEEN 0 AND 19", name=op.f("ck_pos_sale_refund_lines_rule_1")),
        sa.CheckConstraint("quantity BETWEEN 1 AND 20", name=op.f("ck_pos_sale_refund_lines_rule_2")),
        sa.CheckConstraint("unit_price BETWEEN 0 AND 9007199254740991", name=op.f("ck_pos_sale_refund_lines_rule_3")),
    )
    op.create_index("ix_pos_sale_refund_lines_tenant_id", "pos_sale_refund_lines", ["tenant_id"])
    for table in TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON {table} USING (tenant_id = current_setting('app.tenant_id', true)) "
            "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
        )
        op.execute(f"GRANT SELECT, INSERT ON {table} TO nexus_app")
        op.execute(
            f"CREATE TRIGGER {table}_append_only BEFORE UPDATE OR DELETE ON {table} "
            "FOR EACH ROW EXECUTE FUNCTION m54_append_only()"
        )
        op.execute(
            f"CREATE TRIGGER {table}_no_truncate BEFORE TRUNCATE ON {table} "
            "FOR EACH STATEMENT EXECUTE FUNCTION m54_append_only()"
        )


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_table(table)
