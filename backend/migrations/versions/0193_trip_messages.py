"""M66 family messages about a completed trip count, once per learner and point (NEX-837)."""

import sqlalchemy as sa
from alembic import op

revision = "0193_trip_messages"
down_revision = "0192_trip_occasions"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "trip_messages",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("trip_id", sa.String(128), nullable=False),
        sa.Column("trip_version", sa.Integer(), nullable=False),
        sa.Column("checkpoint_id", sa.String(128), nullable=False),
        sa.Column("learner_id", sa.String(128), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("counted_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(
            ["tenant_id", "trip_id", "trip_version"],
            ["trip_versions.tenant_id", "trip_versions.trip_id", "trip_versions.version"],
        ),
        sa.ForeignKeyConstraint(
            ["checkpoint_id", "tenant_id"],
            ["trip_journey_checkpoints.id", "trip_journey_checkpoints.tenant_id"],
        ),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.UniqueConstraint("tenant_id", "checkpoint_id", "learner_id", name="uq_trip_messages_point_learner"),
        sa.CheckConstraint("kind IN ('left','arrived','returned')", name=op.f("ck_trip_messages_rule_1")),
    )
    op.create_index("ix_trip_messages_trip", "trip_messages", ["tenant_id", "trip_id", "learner_id", "counted_at"])
    op.execute("ALTER TABLE trip_messages ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE trip_messages FORCE ROW LEVEL SECURITY")
    op.execute(
        "CREATE POLICY tenant_policy ON trip_messages FOR ALL "
        "USING (tenant_id = current_setting('app.tenant_id', true)) "
        "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
    )
    op.execute(
        "CREATE TRIGGER trip_messages_append_only BEFORE UPDATE OR DELETE ON trip_messages "
        "FOR EACH ROW EXECUTE FUNCTION m66_append_only()"
    )
    op.execute(
        "CREATE TRIGGER trip_messages_no_truncate BEFORE TRUNCATE ON trip_messages "
        "FOR EACH STATEMENT EXECUTE FUNCTION m66_append_only()"
    )
    op.execute("GRANT SELECT, INSERT ON trip_messages TO nexus_app")


def downgrade() -> None:
    op.drop_table("trip_messages")
