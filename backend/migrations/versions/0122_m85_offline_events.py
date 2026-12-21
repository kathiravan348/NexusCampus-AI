"""Store emergency event start and finish replay identities."""

import sqlalchemy as sa
from alembic import op

revision = "0122_m85_offline_events"
down_revision = "0121_m61_medication_orders"
branch_labels = None
depends_on = None

_TABLE = "emergency_events"
_OLD = "status, ended_at, updated_at"
_NEW = "ended_client_id, ended_device_id, ended_by_staff_profile_id"


def upgrade() -> None:
    for name in ("client_id", "ended_client_id"):
        op.add_column(_TABLE, sa.Column(name, sa.UUID(), nullable=True))
        op.create_unique_constraint(f"uq_emergency_events_tenant_{name}", _TABLE, ["tenant_id", name])
    for name in ("device_id", "ended_device_id", "ended_by_staff_profile_id"):
        op.add_column(_TABLE, sa.Column(name, sa.String(128), nullable=True))
    op.create_foreign_key(
        None,
        _TABLE,
        "role_profiles",
        ["ended_by_staff_profile_id", "tenant_id"],
        ["id", "tenant_id"],
    )
    op.execute(f"REVOKE UPDATE ({_OLD}) ON {_TABLE} FROM nexus_app")
    op.execute(f"GRANT UPDATE ({_OLD}, {_NEW}) ON {_TABLE} TO nexus_app")


def downgrade() -> None:
    op.execute(f"REVOKE UPDATE ({_OLD}, {_NEW}) ON {_TABLE} FROM nexus_app")
    op.execute(f"GRANT UPDATE ({_OLD}) ON {_TABLE} TO nexus_app")
    for name in ("ended_by_staff_profile_id", "ended_device_id", "ended_client_id", "device_id", "client_id"):
        op.drop_column(_TABLE, name)
