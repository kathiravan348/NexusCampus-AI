"""Add sensitive bus and reader duties (NEX-821)."""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0178_stage9_access"
down_revision: str | None = "0177_launch_signoffs"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

CATALOGUE = [
    ("m52.attendance.take", True, "m52.permission.attendanceTake"),
    ("m52.leader.mark", True, "m52.permission.leaderMark"),
    ("m80.reader.supervise", True, "m80.permission.readerSupervise"),
]


def upgrade() -> None:
    permissions = sa.table(
        "permissions",
        sa.column("code", sa.String),
        sa.column("module_id", sa.String),
        sa.column("sensitive", sa.Boolean),
        sa.column("description_key", sa.String),
    )
    op.bulk_insert(
        permissions,
        [{"code": c, "module_id": c[:3].upper(), "sensitive": s, "description_key": k} for c, s, k in CATALOGUE],
    )


def downgrade() -> None:
    codes = tuple(code for code, _, _ in CATALOGUE)
    conn = op.get_bind()
    for table, column in (("role_permissions", "permission_code"), ("permissions", "code")):
        rows = sa.table(table, sa.column(column, sa.String))
        conn.execute(rows.delete().where(rows.c[column].in_(codes)))
