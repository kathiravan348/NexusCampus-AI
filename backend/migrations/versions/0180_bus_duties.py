"""NEX-823: staff and backup attached to a single tenant trip."""

import sqlalchemy as sa
from alembic import op

revision = "0180_bus_duties"
down_revision = "0179_daily_trips"
branch_labels = None
depends_on = None


def upgrade() -> None:
    for key in ("taker_id", "backup_id"):
        op.add_column("transport_trips", sa.Column(key, sa.String(128)))
        op.create_foreign_key(
            f"fk_duty_{key}", "transport_trips", "role_profiles", [key, "tenant_id"], ["id", "tenant_id"]
        )
    op.create_check_constraint(
        "different_duty_staff",
        "transport_trips",
        "backup_id IS NULL OR (taker_id IS NOT NULL AND backup_id <> taker_id)",
    )
    op.execute("GRANT UPDATE (taker_id,backup_id) ON transport_trips TO nexus_app")


def downgrade() -> None:
    op.drop_constraint(op.f("ck_transport_trips_different_duty_staff"), "transport_trips", type_="check")
    for key in ("taker_id", "backup_id"):
        op.drop_constraint(f"fk_duty_{key}", "transport_trips", type_="foreignkey")
        op.drop_column("transport_trips", key)
