"""Existing timetables stay published. Drafts are explicitly created by M16."""

from alembic import op

revision = "0167_timetable_publication"
down_revision = "0166_room_setup"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TABLE timetable_slots ADD COLUMN published boolean NOT NULL DEFAULT true")
    op.execute("GRANT UPDATE (published,updated_at) ON timetable_slots TO nexus_app")


def downgrade() -> None:
    op.execute("REVOKE UPDATE (published,updated_at) ON timetable_slots FROM nexus_app")
    op.execute("ALTER TABLE timetable_slots DROP COLUMN published")
