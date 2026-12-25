"""A year-end dry run can be thrown away (NEX-815, D324)."""

from alembic import op

revision = "0176_rollover_discard"
down_revision = "0175_certificates"
branch_labels = None
depends_on = None

STATUS = "ck_rollover_runs_status_valid"
OLD = "'draft','dry_run_ready','running','completed','rolled_back','failed'"


def upgrade() -> None:
    op.drop_constraint(op.f(STATUS), "rollover_runs", type_="check")
    op.create_check_constraint(op.f(STATUS), "rollover_runs", f"status IN ({OLD},'discarded')")


def downgrade() -> None:
    op.execute("UPDATE rollover_runs SET status = 'failed' WHERE status = 'discarded'")
    op.drop_constraint(op.f(STATUS), "rollover_runs", type_="check")
    op.create_check_constraint(op.f(STATUS), "rollover_runs", f"status IN ({OLD})")
