"""Link invoices to their plan instalment, and allow making invoices and handling refunds (NEX-807)."""

import sqlalchemy as sa
from alembic import op

revision = "0170_fee_work"
down_revision = "0169_fee_setup"
branch_labels = None
depends_on = None

RIGHTS = (
    "INSERT (id,tenant_id,learner_id,invoice_number,currency,issued_on,due_on,lines,total,paid,status,created_at,"
    "updated_at,fee_plan_id,instalment_code) ON fee_invoices",
    "INSERT (id,tenant_id,payment_id,amount,reason,status,created_at), "
    "UPDATE (status,decided_by_staff_profile_id,decided_at) ON fee_refunds",
)


def upgrade() -> None:
    op.add_column("fee_invoices", sa.Column("fee_plan_id", sa.String(128), nullable=True))
    op.add_column("fee_invoices", sa.Column("instalment_code", sa.String(32), nullable=True))
    op.create_foreign_key(
        "fk_fee_invoices_plan", "fee_invoices", "fee_plans", ["fee_plan_id", "tenant_id"], ["id", "tenant_id"]
    )
    op.create_check_constraint(
        op.f("ck_fee_invoices_instalment_of_plan"),
        "fee_invoices",
        "(fee_plan_id IS NULL) = (instalment_code IS NULL)",
    )
    # One invoice in force per learner and instalment; a void one makes room for the right one.
    op.execute(
        "CREATE UNIQUE INDEX uq_fee_invoices_instalment ON fee_invoices "
        "(tenant_id, learner_id, fee_plan_id, lower(instalment_code)) WHERE status <> 'void'"
    )
    for right in RIGHTS:
        op.execute(f"GRANT {right} TO nexus_app")


def downgrade() -> None:
    for right in RIGHTS:
        op.execute(f"REVOKE {right} FROM nexus_app")
    op.drop_index("uq_fee_invoices_instalment", table_name="fee_invoices")
    op.drop_constraint(op.f("ck_fee_invoices_instalment_of_plan"), "fee_invoices", type_="check")
    op.drop_constraint("fk_fee_invoices_plan", "fee_invoices", type_="foreignkey")
    op.drop_column("fee_invoices", "instalment_code")
    op.drop_column("fee_invoices", "fee_plan_id")
