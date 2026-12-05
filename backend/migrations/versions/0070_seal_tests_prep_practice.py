"""Seal M33 answers, M40 doubts and report comments, and M41 practice feedback (D136)."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0070_seal_tests_prep_practice"
down_revision = "0069_seal_live_surveys"
branch_labels = None
depends_on = None

CIPHER = "'^v1:[0-9]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$'"
FIX = "Run nexus-seed --clear, then alembic upgrade head, then nexus-seed."
FIELDS = (
    (
        "test_responses",
        "text_answer",
        "ck_test_responses_text_answer_valid",
        "text_answer IS NULL OR length(text_answer) <= 20000",
    ),
    ("doubts", "text", "doubts_text_check", "text = btrim(text) AND length(text) BETWEEN 1 AND 4000"),
    ("doubt_answers", "text", "doubt_answers_text_check", "text = btrim(text) AND length(text) BETWEEN 1 AND 8000"),
    (
        "parent_reports",
        "teacher_comment",
        "parent_reports_teacher_comment_check",
        "teacher_comment = btrim(teacher_comment) AND length(teacher_comment) BETWEEN 0 AND 2000",
    ),
    (
        "practice_feedback",
        "feedback",
        "ck_practice_feedback_feedback_valid",
        "feedback = btrim(feedback) AND length(feedback) > 0",
    ),
    ("practice_feedback", "focus_points", "ck_practice_feedback_focus_valid", None),
)


def upgrade() -> None:
    op.execute("SET LOCAL row_security = off")
    for table, column, _, _ in FIELDS:
        # The cast also handles focus_points, whose old array representation is always plaintext.
        op.execute(
            f"DO $$ BEGIN IF EXISTS (SELECT 1 FROM {table} WHERE {column} IS NOT NULL AND {column}::text !~ {CIPHER}) "
            f"THEN RAISE EXCEPTION 'Plaintext in {table}.{column}. {FIX}'; END IF; END $$"
        )
    for table, _, old_name, _ in FIELDS:
        op.drop_constraint(op.f(old_name), table, type_="check")
    op.alter_column(
        "practice_feedback",
        "feedback",
        existing_type=sa.String(3000),
        type_=sa.Text(),
        existing_nullable=False,
    )
    op.alter_column(
        "practice_feedback",
        "focus_points",
        existing_type=postgresql.ARRAY(sa.String(200)),
        type_=sa.Text(),
        existing_nullable=False,
        postgresql_using="focus_points::text",
    )
    for table, column, _, _ in FIELDS:
        op.create_check_constraint(
            op.f(f"ck_{table}_{column}_encrypted"), table, f"{column} IS NULL OR {column} ~ {CIPHER}"
        )
    op.execute("SET LOCAL row_security = on")


def downgrade() -> None:
    for table, column, old_name, old_check in FIELDS:
        op.drop_constraint(op.f(f"ck_{table}_{column}_encrypted"), table, type_="check")
        if old_check is not None:
            op.create_check_constraint(op.f(old_name), table, old_check, postgresql_not_valid=True)
