"""Seal M36 live-class summaries and M44 survey text answers under tenant_data (D132)."""

import sqlalchemy as sa
from alembic import op

revision = "0069_seal_live_surveys"
down_revision = "0068_seal_courses_assignments"
branch_labels = None
depends_on = None

CIPHER = "'^v1:[0-9]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$'"
FIX = "Run nexus-seed --clear, then alembic upgrade head, then nexus-seed."
FIELDS = (
    ("live_summaries", "summary", "summary_valid", "summary = btrim(summary) AND length(summary) BETWEEN 1 AND 5000"),
    ("survey_answers", "text", "text_valid", "text = btrim(text) AND length(text) BETWEEN 0 AND 2000"),
)


def upgrade() -> None:
    # Fail if the migration connection cannot inspect all rows under forced RLS.
    op.execute("SET LOCAL row_security = off")
    for table, column, _, _ in FIELDS:
        op.execute(
            f"DO $$ BEGIN IF EXISTS (SELECT 1 FROM {table} WHERE {column} IS NOT NULL AND {column} !~ {CIPHER}) "
            f"THEN RAISE EXCEPTION 'Plaintext in {table}.{column}. {FIX}'; END IF; END $$"
        )
    for table, _, old_name, _ in FIELDS:
        op.drop_constraint(op.f(f"ck_{table}_{old_name}"), table, type_="check")
    op.alter_column(
        "survey_answers",
        "text",
        existing_type=sa.String(2000),
        type_=sa.Text(),
        existing_nullable=True,
    )
    for table, column, _, _ in FIELDS:
        op.create_check_constraint(
            op.f(f"ck_{table}_{column}_encrypted"), table, f"{column} IS NULL OR {column} ~ {CIPHER}"
        )
    op.execute("SET LOCAL row_security = on")


def downgrade() -> None:
    for table, column, old_name, old_check in FIELDS:
        op.drop_constraint(op.f(f"ck_{table}_{column}_encrypted"), table, type_="check")
        op.create_check_constraint(op.f(f"ck_{table}_{old_name}"), table, old_check, postgresql_not_valid=True)
