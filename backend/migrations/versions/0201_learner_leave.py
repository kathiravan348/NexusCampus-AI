"""The app may ask for, withdraw and decide learner leave (NEX-884, D345)."""

from alembic import op

revision = "0201_learner_leave"
down_revision = "0200_home_views"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_index("ix_leave_requests_learner", "leave_requests", ["tenant_id", "learner_id", "from"])
    op.execute("GRANT INSERT ON leave_requests TO nexus_app")
    # What was asked for can never be changed, only its state.
    op.execute(
        "GRANT UPDATE (status, decided_by_staff_profile_id, decided_at, updated_at) ON leave_requests TO nexus_app"
    )


def downgrade() -> None:
    op.execute("REVOKE INSERT, UPDATE ON leave_requests FROM nexus_app")
    op.execute(
        "REVOKE UPDATE (status, decided_by_staff_profile_id, decided_at, updated_at) ON leave_requests FROM nexus_app"
    )
    op.drop_index("ix_leave_requests_learner", table_name="leave_requests")
