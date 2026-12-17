"""Seal M49 leave decision notes under field_health (D190)."""

import sqlalchemy as sa
from alembic import op

revision = "0097_seal_leave_decision_notes"
down_revision = "0096_accreditation"
branch_labels = None
depends_on = None

TABLE = "staff_leave_requests"
FIX = "Run nexus-seed --clear, then alembic upgrade head, then nexus-seed."


def upgrade() -> None:
    # Fail if the migration connection cannot inspect all rows under forced RLS.
    op.execute("SET LOCAL row_security = off")
    op.execute(
        f"DO $$ BEGIN IF EXISTS (SELECT 1 FROM {TABLE} WHERE decision_note IS NOT NULL "
        f"AND decision_note NOT LIKE 'v1:%') THEN RAISE EXCEPTION 'Plaintext in {TABLE}.decision_note. {FIX}'; "
        "END IF; END $$"
    )
    op.drop_constraint(op.f(f"ck_{TABLE}_decision_note_valid"), TABLE, type_="check")
    op.alter_column(TABLE, "decision_note", existing_type=sa.String(500), type_=sa.String(), existing_nullable=True)
    op.create_check_constraint(
        op.f(f"ck_{TABLE}_decision_note_sealed"), TABLE, "decision_note IS NULL OR decision_note LIKE 'v1:%%'"
    )
    op.execute("SET LOCAL row_security = on")


def downgrade() -> None:
    op.drop_constraint(op.f(f"ck_{TABLE}_decision_note_sealed"), TABLE, type_="check")
    op.create_check_constraint(
        op.f(f"ck_{TABLE}_decision_note_valid"),
        TABLE,
        "decision_note IS NULL OR length(decision_note) <= 500",
        postgresql_not_valid=True,
    )
