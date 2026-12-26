"""Add the camera module M92: four sensitive rights, and its place in the Enterprise plan (NEX-865, D346)."""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0202_cameras_access"
down_revision: str | None = "0201_learner_leave"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

CATALOGUE = [
    ("m92.cameras.read", "m92.permission.camerasRead"),
    ("m92.cameras.manage", "m92.permission.camerasManage"),
    ("m92.viewers.manage", "m92.permission.viewersManage"),
    ("m92.viewings.read", "m92.permission.viewingsRead"),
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
        [{"code": c, "module_id": "M92", "sensitive": True, "description_key": k} for c, k in CATALOGUE],
    )
    # Our own full plan holds every module; plans made by somebody else are left as they are. Nothing is switched on.
    op.execute(
        "UPDATE plans SET modules = array_append(modules, 'M92') "
        "WHERE id = 'pln-enterprise' AND 'M91' = ANY(modules) AND NOT 'M92' = ANY(modules)"
    )


def downgrade() -> None:
    codes = tuple(code for code, _ in CATALOGUE)
    conn = op.get_bind()
    op.execute("UPDATE plans SET modules = array_remove(modules, 'M92') WHERE id = 'pln-enterprise'")
    for table, column in (("role_permissions", "permission_code"), ("permissions", "code")):
        rows = sa.table(table, sa.column(column, sa.String))
        conn.execute(rows.delete().where(rows.c[column].in_(codes)))
