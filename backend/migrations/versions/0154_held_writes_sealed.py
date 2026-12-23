"""A refused campus-server change is stored sealed or not at all (NEX-710, D307)."""

from alembic import op

revision = "0154_held_writes_sealed"
down_revision = "0153_visitor_retention"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_check_constraint(
        op.f("ck_edge_sync_conflicts_held_write_sealed"),
        "edge_sync_conflicts",
        "held_write IS NULL OR m87_valid_ciphertext(held_write)",
    )


def downgrade() -> None:
    op.drop_constraint(op.f("ck_edge_sync_conflicts_held_write_sealed"), "edge_sync_conflicts", type_="check")
