"""An institution starts in setup and is switched live by an administrator (NEX-792, D317).

`live_at` empty = in setup: nothing reaches its families. Institutions from before this migration are live."""

from alembic import op

revision = "0159_go_live"
down_revision = "0158_class_writes"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TABLE institutions ADD COLUMN live_at timestamptz")
    # Forced RLS hides every row from the owner too, so it is lifted for this one update.
    op.execute("ALTER TABLE institutions NO FORCE ROW LEVEL SECURITY")
    op.execute("UPDATE institutions SET live_at = created_at")
    op.execute("ALTER TABLE institutions FORCE ROW LEVEL SECURITY")


def downgrade() -> None:
    op.execute("ALTER TABLE institutions DROP COLUMN live_at")
