"""M91 media, learner media consents, portfolios, entries and exports, with tenant-bound references and forced RLS
(NEX-289, D105). Metadata only: no file bytes, storage key or URL (signed files come with NEX-307). A media item's
consent state is never stored: it is worked out on each read from every tagged learner's answer and `media_sharing`
consent, so a guardian's opt-out hides an item from families at once (deny by default). Captions and reflections are
personal data (V-7). `nexus_app` reads all five tables and may insert and update `learner_media_consents` only."""

from collections.abc import Sequence
from typing import Any

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql
from sqlalchemy.sql.schema import SchemaItem

revision: str = "0053_media_portfolios"
down_revision: str | None = "0052_early_warning"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLES = ("media_items", "learner_media_consents", "portfolios", "portfolio_entries", "portfolio_exports")
ID = sa.String(length=128)
TIERS = "('fast', 'balanced', 'reasoning', 'embedding', 'multimodal')"
# The contract's plain file name: no `/`, `:` or `\`, no control character, not blank, `.` or `..` once trimmed.
FILE_NAME = r"file_name !~ '[\x01-\x1f/:\\]' AND btrim(file_name) NOT IN ('', '.', '..') AND length(file_name) <= 200"


def _c(name: str, typ: sa.types.TypeEngine[Any], nullable: bool = False) -> sa.Column[Any]:
    return sa.Column(name, typ, nullable=nullable)


def _id(name: str, nullable: bool = False) -> sa.Column[str]:
    return sa.Column(name, ID, nullable=nullable)


def _ids(name: str) -> sa.Column[Any]:
    return sa.Column(name, postgresql.ARRAY(ID), nullable=False)


def _at(name: str, nullable: bool = False) -> sa.Column[object]:
    return sa.Column(name, sa.DateTime(timezone=True), nullable=nullable)


def _fk(table: str, column: str, target: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(
        [column, "tenant_id"],
        [f"{target}.id", f"{target}.tenant_id"],
        name=op.f(f"fk_{table}_{column}_tenant_id_{target}"),
    )


def _ck(table: str, name: str, sql: str) -> sa.CheckConstraint:
    return sa.CheckConstraint(sql, name=op.f(f"ck_{table}_{name}"))


def _text(column: str, low: int, high: int) -> str:
    return f"{column} = btrim({column}) AND length({column}) BETWEEN {low} AND {high}"


def _tenant(name: str) -> SchemaItem:
    return sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f(f"fk_{name}_tenant_id_tenants"))


def _table(name: str, *items: SchemaItem, idx: dict[str, list[str]] | None = None) -> None:
    """A table with its own `id`, `tenant_id` and the `(id, tenant_id)` reference key."""
    op.create_table(
        name,
        *items,
        _id("id"),
        _id("tenant_id"),
        _tenant(name),
        sa.UniqueConstraint("id", "tenant_id", name=f"uq_{name}_ref_tenant"),
        sa.PrimaryKeyConstraint("id", name=op.f(f"pk_{name}")),
    )
    op.create_index(op.f(f"ix_{name}_tenant_id"), name, ["tenant_id"], unique=False)
    for idx_name, cols in (idx or {}).items():
        op.create_index(idx_name, name, cols, unique=False)


def upgrade() -> None:
    t = "media_items"
    _table(
        t,
        _id("institution_id"),
        _c("kind", sa.String(16)),
        _c("file_name", sa.String(200)),
        _c("content_type", sa.String(100)),
        _c("size_bytes", sa.BigInteger()),
        _c("sha256", sa.String(64)),
        _at("captured_at"),
        _id("uploaded_by_profile_id"),
        _ids("tagged_learner_ids"),
        _c("visibility", sa.String(16)),
        _c("caption", sa.Text(), nullable=True),
        _c("ai_caption_text", sa.Text(), nullable=True),
        _c("ai_caption_tier", sa.String(16), nullable=True),
        _ids("outcome_ids"),
        _ids("ai_suggested_outcome_ids"),
        _c("status", sa.String(16)),
        _at("created_at"),
        _ck(t, "kind_valid", "kind IN ('photo', 'video', 'audio', 'document')"),
        _ck(t, "file_name_valid", FILE_NAME),
        _ck(t, "content_type_valid", _text("content_type", 1, 100)),
        _ck(t, "size_bytes_valid", "size_bytes BETWEEN 1 AND 2000000000"),
        _ck(t, "sha256_valid", "sha256 ~ '^[0-9a-f]{64}$'"),
        _ck(t, "tagged_learner_ids_valid", "m29_ids_valid(tagged_learner_ids, 30)"),
        _ck(t, "visibility_valid", "visibility IN ('staff_only', 'tagged_families', 'class_families')"),
        # Media beyond staff needs a tagged learner: nobody's consent covers an untagged item.
        _ck(t, "shared_tagged", "visibility = 'staff_only' OR cardinality(tagged_learner_ids) > 0"),
        _ck(t, "caption_valid", f"caption IS NULL OR ({_text('caption', 0, 500)})"),
        _ck(
            t,
            "ai_caption_valid",
            f"(ai_caption_text IS NULL) = (ai_caption_tier IS NULL) AND (ai_caption_text IS NULL OR "
            f"({_text('ai_caption_text', 1, 500)} AND ai_caption_tier IN {TIERS}))",
        ),
        _ck(t, "outcome_ids_valid", "m29_ids_valid(outcome_ids, 10)"),
        _ck(t, "ai_suggested_outcome_ids_valid", "m29_ids_valid(ai_suggested_outcome_ids, 10)"),
        _ck(t, "status_valid", "status IN ('active', 'archived', 'deleted')"),
        _fk(t, "institution_id", "institutions"),
        _fk(t, "uploaded_by_profile_id", "role_profiles"),
    )

    t = "learner_media_consents"
    op.create_table(
        t,
        _id("tenant_id"),
        _id("learner_id"),
        _c("status", sa.String(16)),
        _id("consent_id", nullable=True),
        _at("updated_at"),
        # Server-only replay keys `<user id>:<Idempotency-Key>`, newest last; never a field.
        _c("answer_keys", postgresql.ARRAY(sa.Text())),
        _tenant(t),
        sa.PrimaryKeyConstraint("tenant_id", "learner_id", name=op.f(f"pk_{t}")),
        _ck(t, "status_valid", "status IN ('allowed', 'opted_out', 'pending')"),
        _ck(t, "answered_valid", "(status <> 'pending') = (consent_id IS NOT NULL)"),
        _ck(t, "answer_keys_valid", "m46_keys_valid(answer_keys)"),
        _fk(t, "learner_id", "learners"),
        _fk(t, "consent_id", "consents"),
    )

    t = "portfolios"
    _table(
        t,
        _id("learner_id"),
        _c("title", sa.String(200)),
        _c("visibility", sa.String(24)),
        _c("status", sa.String(16)),
        _at("created_at"),
        _at("updated_at"),
        _ck(t, "title_valid", _text("title", 1, 200)),
        _ck(t, "visibility_valid", "visibility IN ('learner_and_family', 'staff_only')"),
        _ck(t, "status_valid", "status IN ('open', 'archived')"),
        _ck(t, "updated_at_valid", "updated_at >= created_at"),
        _fk(t, "learner_id", "learners"),
        idx={"ix_portfolios_learner": ["learner_id"]},
    )

    t = "portfolio_entries"
    _table(
        t,
        _id("portfolio_id"),
        _c("kind", sa.String(24)),
        _id("ref_id", nullable=True),
        _c("reflection", sa.Text(), nullable=True),
        _ids("outcome_ids"),
        _id("added_by_profile_id"),
        _c("added_by_role", sa.String(16)),
        _at("added_at"),
        _ck(
            t,
            "kind_valid",
            "kind IN ('media', 'observation', 'assignment_submission', 'credential', 'reflection')",
        ),
        _ck(t, "ref_valid", "(kind = 'reflection') = (ref_id IS NULL) AND (ref_id IS NULL OR length(ref_id) > 0)"),
        _ck(
            t,
            "reflection_valid",
            f"(kind = 'reflection') = (reflection IS NOT NULL) AND (reflection IS NULL OR "
            f"({_text('reflection', 1, 4000)}))",
        ),
        _ck(t, "outcome_ids_valid", "m29_ids_valid(outcome_ids, 10)"),
        _ck(t, "added_by_role_valid", "added_by_role IN ('learner', 'guardian', 'staff')"),
        _fk(t, "portfolio_id", "portfolios"),
        _fk(t, "added_by_profile_id", "role_profiles"),
        idx={"ix_portfolio_entries_portfolio": ["portfolio_id"]},
    )

    t = "portfolio_exports"
    produced = "status IN ('ready', 'expired')"
    _table(
        t,
        _id("portfolio_id"),
        _c("format", sa.String(8)),
        _c("status", sa.String(16)),
        _id("requested_by_profile_id"),
        _at("requested_at"),
        _at("ready_at", nullable=True),
        _at("expires_at", nullable=True),
        _c("other_learners_excluded", sa.Boolean()),
        _ck(t, "format_valid", "format IN ('pdf', 'zip')"),
        _ck(t, "status_valid", "status IN ('queued', 'ready', 'failed', 'expired')"),
        _ck(t, "produced_valid", f"({produced}) = (ready_at IS NOT NULL) AND ({produced}) = (expires_at IS NOT NULL)"),
        _ck(t, "ready_at_valid", "ready_at IS NULL OR ready_at >= requested_at"),
        _ck(
            t,
            "expires_at_valid",
            "expires_at IS NULL OR ready_at IS NULL OR "
            "(expires_at > ready_at AND expires_at - ready_at <= interval '7 days')",
        ),
        # Exports drop or blur media showing other tagged learners: always true (contract literal).
        _ck(t, "other_learners_excluded_valid", "other_learners_excluded"),
        _fk(t, "portfolio_id", "portfolios"),
        _fk(t, "requested_by_profile_id", "role_profiles"),
        idx={"ix_portfolio_exports_portfolio": ["portfolio_id"]},
    )

    for table in TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON {table} "
            "USING (tenant_id = current_setting('app.tenant_id', true)) "
            "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
        )
        op.execute(f"GRANT SELECT ON {table} TO nexus_app")
    op.execute("GRANT INSERT, UPDATE ON learner_media_consents TO nexus_app")


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_table(table)
