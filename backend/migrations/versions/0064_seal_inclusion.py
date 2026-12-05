"""Seal M38 inclusion text under the tenant's field_health key (D132)."""

from alembic import op

revision = "0064_seal_inclusion"
down_revision = "0063_portfolio_export_files"
branch_labels = None
depends_on = None

CIPHER = "'^v1:[0-9]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$'"
FIX = "Run nexus-seed --clear, then alembic upgrade head, then nexus-seed."
AI_DRAFT = "(source = 'ai_draft') = (ai_draft_statement IS NOT NULL)"
FIELDS = (
    (
        "support_goals",
        "statement",
        "statement_valid",
        "statement = btrim(statement) AND length(statement) BETWEEN 1 AND 1000",
    ),
    (
        "support_goals",
        "ai_draft_statement",
        "ai_draft_valid",
        AI_DRAFT + " AND (ai_draft_statement IS NULL OR (ai_draft_statement = btrim(ai_draft_statement) "
        "AND length(ai_draft_statement) BETWEEN 1 AND 1000))",
    ),
    (
        "support_accommodations",
        "details",
        "details_valid",
        "details = btrim(details) AND length(details) BETWEEN 0 AND 500",
    ),
    (
        "support_sessions",
        "note",
        "note_valid",
        "note IS NULL OR (note = btrim(note) AND length(note) BETWEEN 0 AND 2000)",
    ),
    (
        "support_goal_progress",
        "note",
        "note_valid",
        "note IS NULL OR (note = btrim(note) AND length(note) BETWEEN 0 AND 2000)",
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
    # Pre-0064 writes also copied the plaintext response into the offline replay cache.
    op.execute(
        "DO $$ BEGIN IF EXISTS (SELECT 1 FROM idempotency_keys WHERE response->>'note' IS NOT NULL AND "
        "(jsonb_exists(response, 'deliveredByStaffProfileId') OR jsonb_exists(response, 'recordedByStaffProfileId') "
        f"AND jsonb_exists(response, 'goalId'))) THEN RAISE EXCEPTION 'Plaintext in M38 replay responses. {FIX}'; "
        "END IF; END $$"
    )
    for table, column, old_name, _ in FIELDS:
        op.drop_constraint(op.f(f"ck_{table}_{old_name}"), table, type_="check")
        op.create_check_constraint(
            op.f(f"ck_{table}_{column}_encrypted"), table, f"{column} IS NULL OR {column} ~ {CIPHER}"
        )
    op.create_check_constraint(op.f("ck_support_goals_ai_draft_valid"), "support_goals", AI_DRAFT)
    op.execute("SET LOCAL row_security = on")


def downgrade() -> None:
    op.drop_constraint(op.f("ck_support_goals_ai_draft_valid"), "support_goals", type_="check")
    for table, column, old_name, old_check in FIELDS:
        op.drop_constraint(op.f(f"ck_{table}_{column}_encrypted"), table, type_="check")
        op.create_check_constraint(op.f(f"ck_{table}_{old_name}"), table, old_check, postgresql_not_valid=True)
