"""Seal M35 tutor messages and M34 proctoring flag text under the tenant's tenant_data key (D132)."""

import sqlalchemy as sa
from alembic import op

revision = "0067_seal_tutor_proctoring"
down_revision = "0066_seal_early_years"
branch_labels = None
depends_on = None

CIPHER = "'^v1:[0-9]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$'"
FIX = "Run nexus-seed --clear, then alembic upgrade head, then nexus-seed."
FIELDS = (
    (
        "tutor_messages",
        "text",
        "text_valid",
        "length(btrim(text)) >= 1 AND length(text) <= CASE WHEN role = 'learner' THEN 4000 ELSE 8000 END",
    ),
    ("proctoring_flags", "reason", "reason_valid", "length(btrim(reason)) BETWEEN 1 AND 300"),
    (
        "proctoring_flags",
        "review_note",
        "review_note_valid",
        "review_note IS NULL OR length(btrim(review_note)) BETWEEN 1 AND 1000",
    ),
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
        "proctoring_flags",
        "reason",
        existing_type=sa.String(300),
        type_=sa.Text(),
        existing_nullable=False,
    )
    for table, column, _, _ in FIELDS:
        op.create_check_constraint(
            op.f(f"ck_{table}_{column}_encrypted"), table, f"{column} IS NULL OR {column} ~ {CIPHER}"
        )
    op.execute("SET LOCAL row_security = on")


def downgrade() -> None:
    for table, column, _, _ in FIELDS:
        op.drop_constraint(op.f(f"ck_{table}_{column}_encrypted"), table, type_="check")
    for table, _, old_name, old_check in FIELDS:
        op.create_check_constraint(op.f(f"ck_{table}_{old_name}"), table, old_check, postgresql_not_valid=True)
