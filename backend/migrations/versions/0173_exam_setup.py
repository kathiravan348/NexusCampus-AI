"""Allow staff to set up exams and papers and to issue hall tickets (NEX-812). Only planned papers are ever removed."""

from alembic import op

revision = "0173_exam_setup"
down_revision = "0172_gradebook_setup"
branch_labels = None
depends_on = None

RIGHTS = (
    "INSERT (id,tenant_id,institution_id,academic_year_id,name,starts_on,ends_on,status,created_at,updated_at), "
    "UPDATE (name,starts_on,ends_on,status,updated_at) ON exams",
    'INSERT (id,tenant_id,exam_id,subject_offering_id,date,start,"end",room_ids,max_marks), '
    'UPDATE (subject_offering_id,date,start,"end",room_ids,max_marks), DELETE ON exam_papers',
    "INSERT (id,tenant_id,exam_id,learner_id,ticket_number,issued_at,revoked), UPDATE (revoked) ON hall_tickets",
)


def upgrade() -> None:
    for right in RIGHTS:
        op.execute(f"GRANT {right} TO nexus_app")


def downgrade() -> None:
    for right in RIGHTS:
        op.execute(f"REVOKE {right} FROM nexus_app")
