"""M37 early years: diary entries, observations, milestone progress, pickup checks, ratio snapshots and AI day
summaries with tenant-bound references and forced RLS (NEX-288, D102). There is no medication or health column (M61)
and no biometric column: a pickup is always confirmed by a person. Day summaries are always labelled AI and reach a
family only once a person sends them. `nexus_app` may record diary entries (INSERT) and read everything else."""

from collections.abc import Sequence
from typing import Any

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql
from sqlalchemy.sql.schema import SchemaItem

revision: str = "0050_early_years"
down_revision: str | None = "0049_live_classes"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLES = (
    "diary_entries",
    "observations",
    "milestone_progress",
    "pickup_checks",
    "ratio_snapshots",
    "day_summaries",
)
ID = sa.String(length=128)
TIERS = "('fast', 'balanced', 'reasoning', 'embedding', 'multimodal')"
UUID = "'^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$'"  # noqa: E501
OFFLINE_CHECKS = (
    ("client_id_valid", f"client_id ~ {UUID}"),
    ("device_id_valid", "device_id IS NULL OR length(device_id) BETWEEN 1 AND 128"),
)


def _c(name: str, typ: sa.types.TypeEngine[Any], nullable: bool = False) -> sa.Column[Any]:
    return sa.Column(name, typ, nullable=nullable)


def _id(name: str, nullable: bool = False) -> sa.Column[str]:
    return sa.Column(name, ID, nullable=nullable)


def _at(name: str, nullable: bool = False) -> sa.Column[object]:
    return sa.Column(name, sa.DateTime(timezone=True), nullable=nullable)


def _ids(name: str) -> sa.Column[Any]:
    return sa.Column(name, postgresql.ARRAY(ID), nullable=False)


def _fk(table: str, column: str, target: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(
        [column, "tenant_id"],
        [f"{target}.id", f"{target}.tenant_id"],
        name=op.f(f"fk_{table}_{column}_tenant_id_{target}"),
    )


def _ck(table: str, name: str, sql: str) -> sa.CheckConstraint:
    return sa.CheckConstraint(sql, name=op.f(f"ck_{table}_{name}"))


def _offline(table: str) -> list[SchemaItem]:
    """`clientId` (unique per tenant), `deviceId` and the recording staff profile of an offline (L2) capture."""
    return [
        _c("client_id", sa.String(36)),
        _id("device_id", nullable=True),
        _id("recorded_by_staff_profile_id"),
        sa.UniqueConstraint("tenant_id", "client_id", name=f"uq_{table}_client"),
        *(_ck(table, name, sql) for name, sql in OFFLINE_CHECKS),
        _fk(table, "recorded_by_staff_profile_id", "role_profiles"),
    ]


def _table(name: str, *items: SchemaItem, idx: dict[str, list[str]] | None = None) -> None:
    """A table with its own `id`, `tenant_id` and the `(id, tenant_id)` reference key."""
    op.create_table(
        name,
        *items,
        _id("id"),
        _id("tenant_id"),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f(f"fk_{name}_tenant_id_tenants")),
        sa.UniqueConstraint("id", "tenant_id", name=f"uq_{name}_ref_tenant"),
        sa.PrimaryKeyConstraint("id", name=op.f(f"pk_{name}")),
    )
    op.create_index(op.f(f"ix_{name}_tenant_id"), name, ["tenant_id"], unique=False)
    for idx_name, cols in (idx or {}).items():
        op.create_index(idx_name, name, cols, unique=False)


def upgrade() -> None:
    t = "diary_entries"
    _table(
        t,
        _id("learner_id"),
        _c("kind", sa.String(16)),
        _at("occurred_at"),
        _c("amount", sa.String(8), nullable=True),
        _at("nap_ended_at", nullable=True),
        _c("nappy_state", sa.String(8), nullable=True),
        _c("note", sa.Text(), nullable=True),
        _c("shared_with_family", sa.Boolean()),
        _c("date", sa.Date()),
        _at("created_at"),
        _c("request_key", sa.String(255), nullable=True),
        *_offline(t),
        _ck(t, "kind_valid", "kind IN ('meal', 'drink', 'nap', 'nappy', 'toilet', 'activity', 'note')"),
        _ck(
            t,
            "amount_valid",
            "(kind IN ('meal', 'drink')) = (amount IS NOT NULL) AND "
            "(amount IS NULL OR amount IN ('none', 'some', 'most', 'all'))",
        ),
        _ck(
            t,
            "nap_ended_at_valid",
            "(kind = 'nap') = (nap_ended_at IS NOT NULL) AND (nap_ended_at IS NULL OR nap_ended_at > occurred_at)",
        ),
        _ck(
            t,
            "nappy_state_valid",
            "(kind = 'nappy') = (nappy_state IS NOT NULL) AND "
            "(nappy_state IS NULL OR nappy_state IN ('wet', 'dirty', 'dry'))",
        ),
        _ck(t, "note_valid", "note IS NULL OR (note = btrim(note) AND length(note) <= 500)"),
        _ck(t, "request_key_valid", "request_key IS NULL OR length(request_key) BETWEEN 1 AND 255"),
        _fk(t, "learner_id", "learners"),
        idx={"ix_diary_entries_learner_date": ["learner_id", "date"]},
    )

    t = "observations"
    _table(
        t,
        _ids("learner_ids"),
        _at("observed_at"),
        _c("text", sa.Text()),
        _ids("milestone_outcome_ids"),
        _ids("ai_suggested_outcome_ids"),
        _ids("media_item_ids"),
        _c("shared_with_family", sa.Boolean()),
        _at("created_at"),
        _at("updated_at"),
        *_offline(t),
        _ck(t, "learner_ids_valid", "cardinality(learner_ids) >= 1 AND m29_ids_valid(learner_ids, 10)"),
        _ck(t, "text_valid", "text = btrim(text) AND length(text) BETWEEN 1 AND 4000"),
        _ck(t, "milestone_outcome_ids_valid", "m29_ids_valid(milestone_outcome_ids, 10)"),
        _ck(t, "ai_suggested_outcome_ids_valid", "m29_ids_valid(ai_suggested_outcome_ids, 10)"),
        _ck(t, "media_item_ids_valid", "m29_ids_valid(media_item_ids, 10)"),
        _ck(t, "updated_at_valid", "updated_at >= created_at"),
    )
    op.create_index("ix_observations_learners", t, ["learner_ids"], unique=False, postgresql_using="gin")

    t = "milestone_progress"
    _table(
        t,
        _id("learner_id"),
        _id("outcome_id"),
        _c("status", sa.String(16)),
        _c("achieved_on", sa.Date(), nullable=True),
        _ids("evidence_observation_ids"),
        _id("assessed_by_staff_profile_id"),
        _at("updated_at"),
        sa.UniqueConstraint("learner_id", "outcome_id", name="uq_milestone_progress_learner_outcome"),
        _ck(t, "status_valid", "status IN ('not_yet', 'emerging', 'achieved')"),
        _ck(t, "achieved_on_valid", "(status = 'achieved') = (achieved_on IS NOT NULL)"),
        _ck(t, "evidence_valid", "m29_ids_valid(evidence_observation_ids, 20)"),
        _fk(t, "learner_id", "learners"),
        _fk(t, "outcome_id", "outcomes"),
        _fk(t, "assessed_by_staff_profile_id", "role_profiles"),
    )

    t = "pickup_checks"
    _table(
        t,
        _id("learner_id"),
        _c("date", sa.Date()),
        _c("kind", sa.String(16)),
        _at("at"),
        _c("collector_kind", sa.String(24)),
        _id("collector_ref_id", nullable=True),
        _c("verification", sa.String(16)),
        _c("outcome", sa.String(16)),
        _c("refused_reason", sa.String(300), nullable=True),
        *_offline(t),
        _ck(t, "kind_valid", "kind IN ('drop_off', 'pick_up')"),
        _ck(t, "collector_kind_valid", "collector_kind IN ('guardian', 'authorised_person', 'staff', 'transport')"),
        _ck(
            t,
            "collector_ref_valid",
            "(collector_kind IN ('guardian', 'authorised_person')) = (collector_ref_id IS NOT NULL)",
        ),
        _ck(t, "verification_valid", "verification IN ('photo_id', 'password', 'known_to_staff', 'pin')"),
        _ck(t, "outcome_valid", "outcome IN ('released', 'refused')"),
        _ck(
            t,
            "refused_reason_valid",
            "(outcome = 'refused') = (refused_reason IS NOT NULL) AND (refused_reason IS NULL OR "
            "(refused_reason = btrim(refused_reason) AND length(refused_reason) BETWEEN 1 AND 300))",
        ),
        _fk(t, "learner_id", "learners"),
        idx={"ix_pickup_checks_learner_date": ["learner_id", "date"]},
    )

    t = "ratio_snapshots"
    _table(
        t,
        _id("class_group_id"),
        _at("at"),
        _c("children_present", sa.Integer()),
        _c("staff_present", sa.Integer()),
        _c("max_children_per_staff", sa.Integer()),
        _c("within_ratio", sa.Boolean()),
        sa.UniqueConstraint("class_group_id", "at", name="uq_ratio_snapshots_group_at"),
        _ck(t, "counts_valid", "children_present >= 0 AND staff_present >= 0"),
        _ck(t, "max_children_valid", "max_children_per_staff BETWEEN 1 AND 30"),
        _ck(
            t,
            "within_ratio_valid",
            "within_ratio = (children_present::bigint <= staff_present::bigint * max_children_per_staff)",
        ),
        _fk(t, "class_group_id", "class_groups"),
    )

    t = "day_summaries"
    _table(
        t,
        _id("learner_id"),
        _c("date", sa.Date()),
        _c("ai_generated", sa.Boolean()),
        _c("tier", sa.String(16)),
        _c("locale", sa.String(35)),
        _c("text", sa.Text()),
        _c("sources", postgresql.JSONB()),
        _c("status", sa.String(16)),
        _id("sent_by_staff_profile_id", nullable=True),
        _at("sent_at", nullable=True),
        _ck(t, "ai_generated_valid", "ai_generated"),
        _ck(t, "tier_valid", f"tier IN {TIERS}"),
        _ck(t, "locale_valid", "length(locale) BETWEEN 2 AND 35"),
        _ck(t, "text_valid", "text = btrim(text) AND length(text) BETWEEN 1 AND 3000"),
        _ck(
            t,
            "sources_valid",
            "jsonb_typeof(sources) = 'array' AND jsonb_array_length(sources) BETWEEN 1 AND 20",
        ),
        _ck(t, "status_valid", "status IN ('draft', 'sent')"),
        _ck(
            t,
            "sent_valid",
            "(status = 'sent') = (sent_by_staff_profile_id IS NOT NULL) AND (status = 'sent') = (sent_at IS NOT NULL)",
        ),
        _fk(t, "learner_id", "learners"),
        _fk(t, "sent_by_staff_profile_id", "role_profiles"),
        idx={"ix_day_summaries_learner_date": ["learner_id", "date"]},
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
    op.execute("GRANT INSERT ON diary_entries TO nexus_app")


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_table(table)
