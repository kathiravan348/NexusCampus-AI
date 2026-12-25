"""What each server reports about launches: counts and sign-off days per tenant (NEX-817, D326).

Revision ID: c0023_launch_reports
Revises: c0022_public_trust
Create Date: 2026-12-25
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

from nexus.control.settings import CONTROL_APP_ROLE

revision = "c0023_launch_reports"
down_revision = "c0022_public_trust"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "launch_reports",
        sa.Column("deployment_id", sa.String(64), sa.ForeignKey("deployments.id"), primary_key=True),
        sa.Column("tenant_id", sa.String(64), primary_key=True),
        sa.Column("account_id", sa.String(64), sa.ForeignKey("accounts.id"), nullable=False, index=True),
        sa.Column("institutions", sa.Integer(), nullable=False),
        sa.Column("live", sa.Integer(), nullable=False),
        sa.Column("steps", JSONB(), nullable=False),
        sa.Column("reported_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("institutions >= 1 AND live BETWEEN 0 AND institutions", name="launch_reports_counts"),
        sa.CheckConstraint("jsonb_array_length(steps) = 4", name="launch_reports_steps"),
    )
    op.execute(f"GRANT SELECT, INSERT, UPDATE, DELETE ON launch_reports TO {CONTROL_APP_ROLE}")


def downgrade() -> None:
    op.drop_table("launch_reports")
