"""Seal personal futures notes and AI reasons (D213)."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import ARRAY

revision = "0118_seal_stage6_futures_notes"
down_revision = "0117_seal_stage6_care_notes"
branch_labels = None
depends_on = None

FIX = "Run nexus-seed --clear, then alembic upgrade head, then nexus-seed."
FIELDS: tuple[tuple[str, str, int, int | str], ...] = (
    ("guidance_sessions", "topic", 1, 120),
    ("resume_reviews", "reasons", 2, "m53_valid_reasons"),
    ("job_matches", "reasons", 2, "m53_valid_reasons"),
    ("internships", "terminated_reason", 14, 300),
    ("logbook_entries", "tasks", 2, 2000),
    ("logbook_entries", "learning", 3, 2000),
    ("logbook_entries", "supervisor_comment", 6, 500),
    ("employer_reviews", "comments", 3, 2000),
    ("logbook_summaries", "summary", 2, 2000),
    ("logbook_summaries", "reasons", 3, "m67_labels"),
    ("mobility_checklists", "reasons", 3, "m53_valid_reasons"),
)


def upgrade() -> None:
    op.execute("SET LOCAL row_security = off")
    for table, column, rule, limit in FIELDS:
        condition = (
            f"{column} IS NOT NULL AND NOT COALESCE(cardinality({column}) = 1 AND {column}[1] LIKE 'v1:%', false)"
            if isinstance(limit, str)
            else (f"{column} IS NOT NULL AND {column} NOT LIKE 'v1:%'")
        )
        op.execute(
            f"DO $$ BEGIN IF EXISTS (SELECT 1 FROM {table} WHERE {condition}) "
            f"THEN RAISE EXCEPTION 'Plaintext in {table}.{column}. {FIX}'; END IF; END $$"
        )
        op.drop_constraint(op.f(f"ck_{table}_rule_{rule}"), table, type_="check")
        if isinstance(limit, str):
            op.alter_column(table, column, type_=sa.Text(), postgresql_using=f"{column}[1]")
        op.create_check_constraint(
            op.f(f"ck_{table}_{column}_sealed"), table, f"{column} IS NULL OR {column} LIKE 'v1:%%'"
        )
    op.execute("SET LOCAL row_security = on")


def downgrade() -> None:
    for table, column, rule, limit in reversed(FIELDS):
        op.drop_constraint(op.f(f"ck_{table}_{column}_sealed"), table, type_="check")
        if isinstance(limit, str):
            op.alter_column(table, column, type_=ARRAY(sa.Text()), postgresql_using=f"ARRAY[{column}]")
            args = f"{column},300" if limit == "m67_labels" else column
            check = f"cardinality({column}) BETWEEN 1 AND 5 AND {limit}({args})"
        else:
            check = (
                rf"(length({column}) + regexp_count({column}, U&'[\+010000-\+10FFFF]')) BETWEEN 1 AND {limit} "
                rf"AND {column} = btrim({column}, U&'\0009\000A\000B\000C\000D\0020\00A0\1680"
                r"\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF')"
            )
        op.create_check_constraint(op.f(f"ck_{table}_rule_{rule}"), table, check, postgresql_not_valid=True)
