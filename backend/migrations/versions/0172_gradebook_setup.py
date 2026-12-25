"""Allow staff to set up assessments and grading schemes (NEX-810). Nothing is ever deleted."""

from alembic import op

revision = "0172_gradebook_setup"
down_revision = "0171_financial_years"
branch_labels = None
depends_on = None

RIGHTS = (
    "INSERT (id,tenant_id,institution_id,name,kind,bands,created_at,updated_at), "
    "UPDATE (name,kind,bands,updated_at) ON grading_schemes",
    "INSERT (id,tenant_id,subject_offering_id,name,kind,max_marks,weight_percent,rubric_id,due_on,status,created_at,"
    "updated_at), UPDATE (name,kind,max_marks,weight_percent,rubric_id,due_on,status,updated_at) ON assessments",
)


def upgrade() -> None:
    for right in RIGHTS:
        op.execute(f"GRANT {right} TO nexus_app")


def downgrade() -> None:
    for right in RIGHTS:
        op.execute(f"REVOKE {right} FROM nexus_app")
