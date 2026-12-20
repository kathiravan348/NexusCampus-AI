"""Allow independent demo roll call IDs (D211)."""

from collections.abc import Sequence

from alembic import op

revision: str = "0116_roll_call_id"
down_revision: str | None = "0115_alumni"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.drop_constraint(op.f("ck_roll_calls_rule_2"), "roll_calls", type_="check")


def downgrade() -> None:
    op.create_check_constraint(op.f("ck_roll_calls_rule_2"), "roll_calls", "id = client_id::text")
