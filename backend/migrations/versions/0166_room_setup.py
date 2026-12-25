"""Allow named setup columns only, under the existing tenant policies."""

from alembic import op

revision = "0166_room_setup"
down_revision = "0165_import_apply"
branch_labels = None
depends_on = None
COLUMNS = {
    "rooms": "id,tenant_id,institution_id,campus_id,code,name,kind,capacity,active",
    "bell_schedules": "id,tenant_id,institution_id,name,periods",
}


def upgrade() -> None:
    for table, fields in COLUMNS.items():
        op.execute(f"GRANT INSERT ({fields}) ON {table} TO nexus_app")


def downgrade() -> None:
    for table, fields in COLUMNS.items():
        op.execute(f"REVOKE INSERT ({fields}) ON {table} FROM nexus_app")
