"""Seal M87 aid decision, end, renewal and reversal notes under tenant_data (D190)."""

import sqlalchemy as sa
from alembic import op

revision = "0098_seal_aid_notes"
down_revision = "0097_seal_leave_decision_notes"
branch_labels = None
depends_on = None

FIX = "Run nexus-seed --clear, then alembic upgrade head, then nexus-seed."
_UTF16_LENGTH = r"(length({column}) + regexp_count({column}, U&'[\+010000-\+10FFFF]'))"
_WHITESPACE = (
    r"U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005"
    r"\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'"
)

# (table, column, old length limit)
FIELDS = (
    ("aid_applications", "decision_note", 500),
    ("aid_awards", "end_reason", 300),
    ("aid_renewal_checks", "note", 500),
    ("aid_disbursements", "reversal_reason", 300),
)


def _label(column: str, limit: int) -> str:
    length = _UTF16_LENGTH.format(column=column)
    return f"{length} BETWEEN 1 AND {limit} AND {column} = btrim({column}, {_WHITESPACE})"


def upgrade() -> None:
    # Fail if the migration connection cannot inspect all rows under forced RLS.
    op.execute("SET LOCAL row_security = off")
    for table, column, _ in FIELDS:
        op.execute(
            f"DO $$ BEGIN IF EXISTS (SELECT 1 FROM {table} WHERE {column} IS NOT NULL "
            f"AND NOT m87_valid_ciphertext({column})) THEN RAISE EXCEPTION 'Plaintext in {table}.{column}. {FIX}'; "
            "END IF; END $$"
        )
    for table, column, limit in FIELDS:
        op.drop_constraint(op.f(f"ck_{table}_{column}_valid"), table, type_="check")
        op.alter_column(table, column, existing_type=sa.String(limit), type_=sa.Text(), existing_nullable=True)
        op.create_check_constraint(op.f(f"ck_{table}_{column}_sealed"), table, f"m87_valid_ciphertext({column})")
    op.execute("SET LOCAL row_security = on")


def downgrade() -> None:
    for table, column, limit in FIELDS:
        op.drop_constraint(op.f(f"ck_{table}_{column}_sealed"), table, type_="check")
        op.create_check_constraint(
            op.f(f"ck_{table}_{column}_valid"), table, _label(column, limit), postgresql_not_valid=True
        )
