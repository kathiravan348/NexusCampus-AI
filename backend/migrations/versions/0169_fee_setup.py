"""Allow fee staff to set up heads, plans and concessions (NEX-806). Nothing is ever deleted."""

from alembic import op

revision = "0169_fee_setup"
down_revision = "0168_session_setup"
branch_labels = None
depends_on = None

RIGHTS = (
    "INSERT (id,tenant_id,institution_id,code,name,tax_rate_basis_points,refundable,active), "
    "UPDATE (code,name,tax_rate_basis_points,refundable,active) ON fee_heads",
    "INSERT (id,tenant_id,institution_id,academic_year_id,program_id,year_level_id,name,currency,lines,instalments,"
    "created_at,updated_at), UPDATE (academic_year_id,program_id,year_level_id,name,currency,lines,instalments,"
    "updated_at) ON fee_plans",
    "INSERT (id,tenant_id,learner_id,fee_plan_id,kind,mode,value,reason,approved_by_staff_profile_id,valid_from,"
    "valid_to,created_at), UPDATE (valid_to) ON concessions",
)


def upgrade() -> None:
    for right in RIGHTS:
        op.execute(f"GRANT {right} TO nexus_app")


def downgrade() -> None:
    for right in RIGHTS:
        op.execute(f"REVOKE {right} FROM nexus_app")
