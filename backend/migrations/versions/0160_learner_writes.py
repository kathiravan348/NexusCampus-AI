"""Learners can be created and corrected in the app (NEX-793)."""

from alembic import op

revision = "0160_learner_writes"
down_revision = "0159_go_live"
branch_labels = None
depends_on = None

GRANTS = ("INSERT", "UPDATE (campus_id, learner_number, admission_date)")


def upgrade() -> None:
    for grant in GRANTS:
        op.execute(f"GRANT {grant} ON learners TO nexus_app")


def downgrade() -> None:
    for grant in GRANTS:
        op.execute(f"REVOKE {grant} ON learners FROM nexus_app")
