"""Seal M30 discussion posts and M32 submission text, feedback and peer comments under tenant_data (D132)."""

from alembic import op

revision = "0068_seal_courses_assignments"
down_revision = "0067_seal_tutor_proctoring"
branch_labels = None
depends_on = None

CIPHER = "'^v1:[0-9]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$'"
FIX = "Run nexus-seed --clear, then alembic upgrade head, then nexus-seed."
FIELDS = (
    ("discussion_posts", "body", "body_valid", "length(btrim(body)) BETWEEN 1 AND 5000"),
    ("assignment_submissions", "text", "text_valid", "text IS NULL OR length(text) <= 20000"),
    ("submission_feedback", "comment", "comment_valid", "comment IS NULL OR length(comment) <= 5000"),
    ("peer_reviews", "comment", "comment_valid", "comment IS NULL OR length(comment) <= 2000"),
)


def upgrade() -> None:
    # Fail if the migration connection cannot inspect all rows under forced RLS.
    op.execute("SET LOCAL row_security = off")
    for table, column, _, _ in FIELDS:
        op.execute(
            f"DO $$ BEGIN IF EXISTS (SELECT 1 FROM {table} WHERE {column} IS NOT NULL AND {column} !~ {CIPHER}) "
            f"THEN RAISE EXCEPTION 'Plaintext in {table}.{column}. {FIX}'; END IF; END $$"
        )
    for table, column, old_name, _ in FIELDS:
        op.drop_constraint(op.f(f"ck_{table}_{old_name}"), table, type_="check")
        op.create_check_constraint(
            op.f(f"ck_{table}_{column}_encrypted"), table, f"{column} IS NULL OR {column} ~ {CIPHER}"
        )
    op.execute("SET LOCAL row_security = on")


def downgrade() -> None:
    for table, column, old_name, old_check in FIELDS:
        op.drop_constraint(op.f(f"ck_{table}_{column}_encrypted"), table, type_="check")
        op.create_check_constraint(op.f(f"ck_{table}_{old_name}"), table, old_check, postgresql_not_valid=True)
