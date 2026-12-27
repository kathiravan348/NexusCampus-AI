"""Indexes for the figures of a large institution (NEX-908, D361): roll calls by day, marks by learner, fees by date."""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0208_figure_indexes"
down_revision: str | None = "0207_camera_incidents"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_index("ix_attendance_sessions_date", "attendance_sessions", ["tenant_id", "date"])
    op.create_index("ix_attendance_marks_learner", "attendance_marks", ["tenant_id", "learner_id"])
    op.create_index("ix_fee_payments_received", "fee_payments", ["tenant_id", "received_at"])
    op.create_index(
        "ix_fee_invoices_open",
        "fee_invoices",
        ["tenant_id", "due_on"],
        postgresql_where=sa.text("status IN ('issued', 'part_paid')"),
    )


def downgrade() -> None:
    op.drop_index("ix_fee_invoices_open", "fee_invoices")
    op.drop_index("ix_fee_payments_received", "fee_payments")
    op.drop_index("ix_attendance_marks_learner", "attendance_marks")
    op.drop_index("ix_attendance_sessions_date", "attendance_sessions")
