"""Store who started and ended a trip, and the replay identity of both."""

import sqlalchemy as sa
from alembic import op

revision = "0130_m52_offline_trips"
down_revision = "0129_m66_trip_refunds"
branch_labels = None
depends_on = None

_TABLE = "transport_trips"
_STEPS = ("started", "ended")
_COLUMNS = ", ".join(f"{step}_{name}" for step in _STEPS for name in ("client_id", "device_id", "by_staff_profile_id"))


def upgrade() -> None:
    for step in _STEPS:
        op.add_column(_TABLE, sa.Column(f"{step}_client_id", sa.UUID(), nullable=True))
        op.add_column(_TABLE, sa.Column(f"{step}_device_id", sa.String(128), nullable=True))
        op.add_column(_TABLE, sa.Column(f"{step}_by_staff_profile_id", sa.String(128), nullable=True))
        op.create_unique_constraint(
            f"uq_transport_trips_tenant_{step}_client_id", _TABLE, ["tenant_id", f"{step}_client_id"]
        )
        op.create_foreign_key(
            None, _TABLE, "role_profiles", [f"{step}_by_staff_profile_id", "tenant_id"], ["id", "tenant_id"]
        )
    op.execute(f"GRANT UPDATE ({_COLUMNS}) ON {_TABLE} TO nexus_app")


def downgrade() -> None:
    op.execute(f"REVOKE UPDATE ({_COLUMNS}) ON {_TABLE} FROM nexus_app")
    for step in reversed(_STEPS):
        for name in ("by_staff_profile_id", "device_id", "client_id"):
            op.drop_column(_TABLE, f"{step}_{name}")
