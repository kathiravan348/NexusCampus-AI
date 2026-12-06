"""Seal M46 early-warning notes and M91 captions and reflections under tenant_data (D136)."""

import sqlalchemy as sa
from alembic import op

revision = "0071_seal_early_warning_media"
down_revision = "0070_seal_tests_prep_practice"
branch_labels = None
depends_on = None

CIPHER = "'^v1:[0-9]+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$'"
FIX = "Run nexus-seed --clear, then alembic upgrade head, then nexus-seed."
TIERS = "('fast', 'balanced', 'reasoning', 'embedding', 'multimodal')"
DISMISSED_NOTE = "status <> 'dismissed' OR review_note IS NOT NULL"
COMPLETED_OUTCOME = "status <> 'completed' OR outcome IS NOT NULL"
AI_CAPTION_PAIR = (
    f"(ai_caption_text IS NULL) = (ai_caption_tier IS NULL) AND (ai_caption_tier IS NULL OR ai_caption_tier IN {TIERS})"
)
REFLECTION_KIND = "(kind = 'reflection') = (reflection IS NOT NULL)"

# (table, column, nullable, old_check_name, old_check_sql)
FIELDS = (
    (
        "risk_scores",
        "review_note",
        True,
        "review_note_valid",
        f"({DISMISSED_NOTE}) AND (review_note IS NULL OR (review_note = btrim(review_note) "
        "AND length(review_note) BETWEEN 1 AND 1000))",
    ),
    (
        "interventions",
        "title",
        False,
        "title_valid",
        "title = btrim(title) AND length(title) BETWEEN 1 AND 200",
    ),
    (
        "interventions",
        "plan",
        False,
        "plan_valid",
        "plan = btrim(plan) AND length(plan) BETWEEN 0 AND 2000",
    ),
    (
        "interventions",
        "outcome",
        True,
        "outcome_valid",
        f"({COMPLETED_OUTCOME}) AND (outcome IS NULL OR (outcome = btrim(outcome) "
        "AND length(outcome) BETWEEN 1 AND 2000))",
    ),
    (
        "media_items",
        "caption",
        True,
        "caption_valid",
        "caption IS NULL OR (caption = btrim(caption) AND length(caption) BETWEEN 0 AND 500)",
    ),
    (
        "media_items",
        "ai_caption_text",
        True,
        "ai_caption_valid",
        f"(ai_caption_text IS NULL) = (ai_caption_tier IS NULL) AND (ai_caption_text IS NULL OR "
        f"(ai_caption_text = btrim(ai_caption_text) AND length(ai_caption_text) BETWEEN 1 AND 500 "
        f"AND ai_caption_tier IN {TIERS}))",
    ),
    (
        "portfolio_entries",
        "reflection",
        True,
        "reflection_valid",
        f"{REFLECTION_KIND} AND (reflection IS NULL OR (reflection = btrim(reflection) "
        "AND length(reflection) BETWEEN 1 AND 4000))",
    ),
)

KEPT = (
    ("risk_scores", "review_note_valid", DISMISSED_NOTE),
    ("interventions", "outcome_valid", COMPLETED_OUTCOME),
    ("media_items", "ai_caption_valid", AI_CAPTION_PAIR),
    ("portfolio_entries", "reflection_valid", REFLECTION_KIND),
)


def upgrade() -> None:
    # Fail if the migration connection cannot inspect all rows under forced RLS.
    op.execute("SET LOCAL row_security = off")
    for table, column, _, _, _ in FIELDS:
        op.execute(
            f"DO $$ BEGIN IF EXISTS (SELECT 1 FROM {table} WHERE {column} IS NOT NULL AND {column} !~ {CIPHER}) "
            f"THEN RAISE EXCEPTION 'Plaintext in {table}.{column}. {FIX}'; END IF; END $$"
        )
    for table, _, _, old_name, _ in FIELDS:
        op.drop_constraint(op.f(f"ck_{table}_{old_name}"), table, type_="check")
    op.alter_column(
        "interventions",
        "title",
        existing_type=sa.String(200),
        type_=sa.Text(),
        existing_nullable=False,
    )
    for table, column, nullable, _, _ in FIELDS:
        rule = f"{column} IS NULL OR {column} ~ {CIPHER}" if nullable else f"{column} ~ {CIPHER}"
        op.create_check_constraint(op.f(f"ck_{table}_{column}_encrypted"), table, rule)
    for table, name, rule in KEPT:
        op.create_check_constraint(op.f(f"ck_{table}_{name}"), table, rule)
    op.execute("SET LOCAL row_security = on")


def downgrade() -> None:
    for table, name, _ in KEPT:
        op.drop_constraint(op.f(f"ck_{table}_{name}"), table, type_="check")
    for table, column, _, _, _ in FIELDS:
        op.drop_constraint(op.f(f"ck_{table}_{column}_encrypted"), table, type_="check")
    for table, _, _, old_name, old_check in FIELDS:
        op.create_check_constraint(op.f(f"ck_{table}_{old_name}"), table, old_check, postgresql_not_valid=True)
