"""Report cards know their class and the card they replace, and staff may make them (NEX-813, D322)."""

import sqlalchemy as sa
from alembic import op

revision = "0174_report_cards"
down_revision = "0173_exam_setup"
branch_labels = None
depends_on = None

STATUS = "ck_report_cards_status_valid"
OLD, NEW = "'draft','approved','published','withdrawn'", "'draft','approved','published','withdrawn','superseded'"
RIGHTS = (
    "INSERT (id,tenant_id,learner_id,academic_year_id,period_id,class_group_id,template_id,lines,line_remarks,"
    "overall_remark,status,replaces_id,created_at,updated_at)",
    "UPDATE (class_group_id,lines,line_remarks,overall_remark)",
)
# One card in work and one published card per learner, year and term.
ONE = (
    ("uq_report_cards_open", "status IN ('draft','approved')"),
    ("uq_report_cards_published", "status = 'published'"),
)


def upgrade() -> None:
    op.add_column("report_cards", sa.Column("class_group_id", sa.String(128), nullable=True))
    op.add_column("report_cards", sa.Column("replaces_id", sa.String(128), nullable=True))
    op.create_unique_constraint("uq_report_cards_ref_tenant", "report_cards", ["id", "tenant_id"])
    op.create_foreign_key(
        "fk_report_cards_class", "report_cards", "class_groups", ["class_group_id", "tenant_id"], ["id", "tenant_id"]
    )
    op.create_foreign_key(
        "fk_report_cards_replaces", "report_cards", "report_cards", ["replaces_id", "tenant_id"], ["id", "tenant_id"]
    )
    op.drop_constraint(op.f(STATUS), "report_cards", type_="check")
    op.create_check_constraint(op.f(STATUS), "report_cards", f"status IN ({NEW})")
    for name, where in ONE:
        op.create_index(
            name,
            "report_cards",
            ["tenant_id", "learner_id", "academic_year_id", "period_id"],
            unique=True,
            postgresql_nulls_not_distinct=True,
            postgresql_where=sa.text(where),
        )
    for right in RIGHTS:
        op.execute(f"GRANT {right} ON report_cards TO nexus_app")


def downgrade() -> None:
    for right in RIGHTS:
        op.execute(f"REVOKE {right} ON report_cards FROM nexus_app")
    for name, _ in reversed(ONE):
        op.drop_index(name, table_name="report_cards")
    op.execute("UPDATE report_cards SET status = 'withdrawn' WHERE status = 'superseded'")
    op.drop_constraint(op.f(STATUS), "report_cards", type_="check")
    op.create_check_constraint(op.f(STATUS), "report_cards", f"status IN ({OLD})")
    op.drop_constraint("fk_report_cards_replaces", "report_cards", type_="foreignkey")
    op.drop_constraint("fk_report_cards_class", "report_cards", type_="foreignkey")
    op.drop_constraint("uq_report_cards_ref_tenant", "report_cards", type_="unique")
    op.drop_column("report_cards", "replaces_id")
    op.drop_column("report_cards", "class_group_id")
