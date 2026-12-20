"""Allow independent hostel roll call IDs and nullable trip device IDs (D211, D212)."""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0116_roll_call_id"
down_revision: str | None = "0115_alumni"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.drop_constraint(op.f("ck_roll_calls_rule_2"), "roll_calls", type_="check")
    op.alter_column("trip_roll_calls", "device_id", existing_type=sa.String(128), nullable=True)


def downgrade() -> None:
    op.alter_column("trip_roll_calls", "device_id", existing_type=sa.String(128), nullable=False)
    op.create_check_constraint(op.f("ck_roll_calls_rule_2"), "roll_calls", "id = client_id::text")
