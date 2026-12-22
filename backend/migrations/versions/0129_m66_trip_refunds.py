"""Append-only wallet refunds of cancelled trips."""

import sqlalchemy as sa
from alembic import op

revision = "0129_m66_trip_refunds"
down_revision = "0128_m54_sale_refunds"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "trip_refunds",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("trip_id", sa.String(128), nullable=False),
        sa.Column("trip_payment_id", sa.String(128), nullable=False),
        sa.Column("learner_id", sa.String(128), nullable=False),
        sa.Column("amount", sa.BigInteger(), nullable=False),
        sa.Column("currency", sa.Text(), nullable=False),
        sa.Column("wallet_entry_id", sa.String(128), nullable=False),
        sa.Column("recorded_by_staff_profile_id", sa.String(128), nullable=False),
        sa.Column("at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["trip_id", "tenant_id"], ["trips.id", "trips.tenant_id"]),
        sa.ForeignKeyConstraint(["trip_payment_id", "tenant_id"], ["trip_payments.id", "trip_payments.tenant_id"]),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.ForeignKeyConstraint(["wallet_entry_id", "tenant_id"], ["wallet_entries.id", "wallet_entries.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["recorded_by_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_trip_refunds_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "trip_payment_id", name="uq_trip_refunds_1"),
        sa.UniqueConstraint("tenant_id", "wallet_entry_id", name="uq_trip_refunds_2"),
        sa.CheckConstraint("amount BETWEEN 1 AND 9007199254740991", name=op.f("ck_trip_refunds_rule_1")),
        sa.CheckConstraint("currency COLLATE \"C\" ~ '^[A-Z]{3}$'", name=op.f("ck_trip_refunds_rule_2")),
    )
    op.create_index("ix_trip_refunds_tenant_trip_id", "trip_refunds", ["tenant_id", "trip_id"])
    op.execute("ALTER TABLE trip_refunds ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE trip_refunds FORCE ROW LEVEL SECURITY")
    op.execute(
        "CREATE POLICY tenant_isolation ON trip_refunds USING (tenant_id = current_setting('app.tenant_id', true)) "
        "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
    )
    op.execute("GRANT SELECT, INSERT ON trip_refunds TO nexus_app")
    op.execute(
        "CREATE TRIGGER trip_refunds_append_only BEFORE UPDATE OR DELETE ON trip_refunds "
        "FOR EACH ROW EXECUTE FUNCTION m66_append_only()"
    )
    op.execute(
        "CREATE TRIGGER trip_refunds_no_truncate BEFORE TRUNCATE ON trip_refunds "
        "FOR EACH STATEMENT EXECUTE FUNCTION m66_append_only()"
    )


def downgrade() -> None:
    op.drop_table("trip_refunds")
