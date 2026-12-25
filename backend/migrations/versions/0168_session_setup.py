"""Allow creation and forward transitions of attendance sessions."""

from alembic import op

revision = "0168_session_setup"
down_revision = "0167_timetable_publication"
branch_labels = None
depends_on = None

RIGHTS = (
    "INSERT (id,tenant_id,institution_id,mode,date,class_group_id,timetable_slot_id,event_label,"
    "taken_by_staff_profile_id,status,submitted_at), UPDATE (status,submitted_at,updated_at) ON attendance_sessions"
)


def upgrade() -> None:
    op.execute(f"GRANT {RIGHTS} TO nexus_app")


def downgrade() -> None:
    op.execute(f"REVOKE {RIGHTS} FROM nexus_app")
