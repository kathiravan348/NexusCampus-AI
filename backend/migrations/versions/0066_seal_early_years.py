"""Seal M37 early-years free text under the tenant's tenant_data key (D132)."""

import sqlalchemy as sa
from alembic import op

revision = "0066_seal_early_years"
down_revision = "0065_idempotency_purge"
branch_labels = None
depends_on = None

CIPHER = "'^v1:[0-9]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$'"
FIX = "Run nexus-seed --clear, then alembic upgrade head, then nexus-seed."
REFUSED = "(outcome = 'refused') = (refused_reason IS NOT NULL)"
FIELDS = (
    ("diary_entries", "note", "note_valid", "note IS NULL OR (note = btrim(note) AND length(note) <= 500)"),
    ("observations", "text", "text_valid", "text = btrim(text) AND length(text) BETWEEN 1 AND 4000"),
    ("day_summaries", "text", "text_valid", "text = btrim(text) AND length(text) BETWEEN 1 AND 3000"),
    (
        "pickup_checks",
        "refused_reason",
        "refused_reason_valid",
        REFUSED + " AND (refused_reason IS NULL OR (refused_reason = btrim(refused_reason) "
        "AND length(refused_reason) BETWEEN 1 AND 300))",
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
        "pickup_checks",
        "refused_reason",
        existing_type=sa.String(300),
        type_=sa.Text(),
        existing_nullable=True,
    )
    for table, column, _, _ in FIELDS:
        op.create_check_constraint(
            op.f(f"ck_{table}_{column}_encrypted"), table, f"{column} IS NULL OR {column} ~ {CIPHER}"
        )
    op.create_check_constraint(op.f("ck_pickup_checks_refused_reason_valid"), "pickup_checks", REFUSED)
    op.execute("SET LOCAL row_security = on")


def downgrade() -> None:
    op.drop_constraint(op.f("ck_pickup_checks_refused_reason_valid"), "pickup_checks", type_="check")
    for table, column, _, _ in FIELDS:
        op.drop_constraint(op.f(f"ck_{table}_{column}_encrypted"), table, type_="check")
    op.alter_column(
        "pickup_checks",
        "refused_reason",
        existing_type=sa.Text(),
        type_=sa.String(300),
        existing_nullable=True,
    )
    for table, _, old_name, old_check in FIELDS:
        op.create_check_constraint(op.f(f"ck_{table}_{old_name}"), table, old_check, postgresql_not_valid=True)
