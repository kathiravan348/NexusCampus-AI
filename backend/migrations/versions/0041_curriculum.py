"""M29 curriculum and lesson planning with tenant-bound references and forced RLS (NEX-280)."""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0041_curriculum"
down_revision: str | None = "0040_stage4_access"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLES = ("outcome_frameworks", "outcomes", "outcome_mappings", "syllabus_units", "lesson_plans", "coverage_entries")
WRITES = {"lesson_plans": "INSERT, UPDATE", "coverage_entries": "INSERT, UPDATE"}


def upgrade() -> None:
    op.execute(
        """
        CREATE FUNCTION m29_ids_valid(ids varchar[], max_count integer) RETURNS boolean
        LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
          SELECT cardinality(ids) <= max_count AND coalesce(array_ndims(ids), 1) = 1
            AND cardinality(ids) = (SELECT count(DISTINCT id) FROM unnest(ids) AS ref(id) WHERE length(id) > 0)
        $$
        """
    )
    op.create_table(
        "outcome_frameworks",
        sa.Column("institution_id", sa.String(length=128), nullable=True),
        sa.Column("code", sa.String(length=32), nullable=False),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("kind", sa.String(length=24), nullable=False),
        sa.Column("source", sa.String(length=16), nullable=False),
        sa.Column("case_document_uri", sa.Text(), nullable=True),
        sa.Column("version", sa.String(length=32), nullable=False),
        sa.Column("active", sa.Boolean(), nullable=False),
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint(
            "(source = 'case_import') = (case_document_uri IS NOT NULL)",
            name=op.f("ck_outcome_frameworks_case_uri_valid"),
        ),
        sa.CheckConstraint("code ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$'", name=op.f("ck_outcome_frameworks_code_valid")),
        sa.CheckConstraint(
            "kind IN ('standards', 'course_outcomes', 'program_outcomes', 'milestones', 'skills')",
            name=op.f("ck_outcome_frameworks_kind_valid"),
        ),
        sa.CheckConstraint("source IN ('local', 'case_import')", name=op.f("ck_outcome_frameworks_source_valid")),
        sa.CheckConstraint("length(btrim(name)) > 0", name=op.f("ck_outcome_frameworks_name_present")),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_outcome_frameworks_updated_at_valid")),
        sa.ForeignKeyConstraint(
            ["institution_id", "tenant_id"],
            ["institutions.id", "institutions.tenant_id"],
            name=op.f("fk_outcome_frameworks_institution_id_tenant_id_institutions"),
        ),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f("fk_outcome_frameworks_tenant_id_tenants")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_outcome_frameworks")),
        sa.UniqueConstraint("id", "tenant_id", name="uq_outcome_frameworks_ref_tenant"),
    )
    op.create_index(op.f("ix_outcome_frameworks_tenant_id"), "outcome_frameworks", ["tenant_id"], unique=False)
    op.create_table(
        "outcomes",
        sa.Column("framework_id", sa.String(length=128), nullable=False),
        sa.Column("parent_id", sa.String(length=128), nullable=True),
        sa.Column("code", sa.String(length=64), nullable=False),
        sa.Column("statement", sa.Text(), nullable=False),
        sa.Column("order", sa.Integer(), nullable=False),
        sa.Column("case_item_id", sa.String(length=36), nullable=True),
        sa.Column("subject_ids", postgresql.ARRAY(sa.String(length=128)), nullable=False),
        sa.Column("year_level_ids", postgresql.ARRAY(sa.String(length=128)), nullable=False),
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("code ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$'", name=op.f("ck_outcomes_code_valid")),
        sa.CheckConstraint('"order" >= 1', name=op.f("ck_outcomes_order_positive")),
        sa.CheckConstraint("length(btrim(statement)) BETWEEN 1 AND 2000", name=op.f("ck_outcomes_statement_valid")),
        sa.CheckConstraint("m29_ids_valid(subject_ids, 20)", name=op.f("ck_outcomes_subject_ids_valid")),
        sa.CheckConstraint("m29_ids_valid(year_level_ids, 20)", name=op.f("ck_outcomes_year_level_ids_valid")),
        sa.CheckConstraint("parent_id IS NULL OR parent_id <> id", name=op.f("ck_outcomes_parent_not_self")),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_outcomes_updated_at_valid")),
        sa.ForeignKeyConstraint(
            ["framework_id", "tenant_id"],
            ["outcome_frameworks.id", "outcome_frameworks.tenant_id"],
            name=op.f("fk_outcomes_framework_id_tenant_id_outcome_frameworks"),
        ),
        sa.ForeignKeyConstraint(
            ["parent_id", "tenant_id"],
            ["outcomes.id", "outcomes.tenant_id"],
            name=op.f("fk_outcomes_parent_id_tenant_id_outcomes"),
        ),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f("fk_outcomes_tenant_id_tenants")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_outcomes")),
        sa.UniqueConstraint("framework_id", "code", name="uq_outcomes_framework_code"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_outcomes_ref_tenant"),
    )
    op.create_index(op.f("ix_outcomes_tenant_id"), "outcomes", ["tenant_id"], unique=False)
    op.create_table(
        "outcome_mappings",
        sa.Column("from_outcome_id", sa.String(length=128), nullable=False),
        sa.Column("to_outcome_id", sa.String(length=128), nullable=False),
        sa.Column("strength", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.CheckConstraint("from_outcome_id <> to_outcome_id", name=op.f("ck_outcome_mappings_not_self")),
        sa.CheckConstraint("strength BETWEEN 1 AND 3", name=op.f("ck_outcome_mappings_strength_valid")),
        sa.ForeignKeyConstraint(
            ["from_outcome_id", "tenant_id"],
            ["outcomes.id", "outcomes.tenant_id"],
            name=op.f("fk_outcome_mappings_from_outcome_id_tenant_id_outcomes"),
        ),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f("fk_outcome_mappings_tenant_id_tenants")),
        sa.ForeignKeyConstraint(
            ["to_outcome_id", "tenant_id"],
            ["outcomes.id", "outcomes.tenant_id"],
            name=op.f("fk_outcome_mappings_to_outcome_id_tenant_id_outcomes"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_outcome_mappings")),
    )
    op.create_index(op.f("ix_outcome_mappings_tenant_id"), "outcome_mappings", ["tenant_id"], unique=False)
    op.create_table(
        "syllabus_units",
        sa.Column("subject_id", sa.String(length=128), nullable=False),
        sa.Column("year_level_id", sa.String(length=128), nullable=True),
        sa.Column("code", sa.String(length=32), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("order", sa.Integer(), nullable=False),
        sa.Column("planned_hours", sa.Numeric(), nullable=True),
        sa.Column("outcome_ids", postgresql.ARRAY(sa.String(length=128)), nullable=False),
        sa.Column("topics", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("code ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$'", name=op.f("ck_syllabus_units_code_valid")),
        sa.CheckConstraint("jsonb_typeof(topics) = 'array'", name=op.f("ck_syllabus_units_topics_array")),
        sa.CheckConstraint('"order" >= 1', name=op.f("ck_syllabus_units_order_positive")),
        sa.CheckConstraint("length(btrim(title)) BETWEEN 1 AND 200", name=op.f("ck_syllabus_units_title_valid")),
        sa.CheckConstraint("m29_ids_valid(outcome_ids, 50)", name=op.f("ck_syllabus_units_outcome_ids_valid")),
        sa.CheckConstraint(
            "planned_hours IS NULL OR planned_hours BETWEEN 0 AND 500",
            name=op.f("ck_syllabus_units_planned_hours_valid"),
        ),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_syllabus_units_updated_at_valid")),
        sa.ForeignKeyConstraint(
            ["subject_id", "tenant_id"],
            ["subjects.id", "subjects.tenant_id"],
            name=op.f("fk_syllabus_units_subject_id_tenant_id_subjects"),
        ),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f("fk_syllabus_units_tenant_id_tenants")),
        sa.ForeignKeyConstraint(
            ["year_level_id"], ["year_levels.id"], name=op.f("fk_syllabus_units_year_level_id_year_levels")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_syllabus_units")),
    )
    op.create_index(op.f("ix_syllabus_units_tenant_id"), "syllabus_units", ["tenant_id"], unique=False)
    op.create_table(
        "lesson_plans",
        sa.Column("subject_offering_id", sa.String(length=128), nullable=False),
        sa.Column("staff_profile_id", sa.String(length=128), nullable=False),
        sa.Column("date", sa.Date(), nullable=True),
        sa.Column("timetable_slot_id", sa.String(length=128), nullable=True),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("topic_ids", postgresql.ARRAY(sa.String(length=128)), nullable=False),
        sa.Column("outcome_ids", postgresql.ARRAY(sa.String(length=128)), nullable=False),
        sa.Column("objectives", sa.Text(), nullable=False),
        sa.Column("activities", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("resources", sa.Text(), nullable=False),
        sa.Column("source", sa.String(length=16), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("reviewed_by_staff_profile_id", sa.String(length=128), nullable=True),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("review_note", sa.String(length=1000), nullable=True),
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("jsonb_typeof(activities) = 'array'", name=op.f("ck_lesson_plans_activities_array")),
        sa.CheckConstraint("source IN ('manual', 'ai_draft')", name=op.f("ck_lesson_plans_source_valid")),
        sa.CheckConstraint(
            "status <> 'returned' OR review_note IS NOT NULL", name=op.f("ck_lesson_plans_return_note_valid")
        ),
        sa.CheckConstraint(
            "status IN ('draft', 'submitted', 'approved', 'returned', 'delivered')",
            name=op.f("ck_lesson_plans_status_valid"),
        ),
        sa.CheckConstraint(
            "(reviewed_by_staff_profile_id IS NULL) = (reviewed_at IS NULL)",
            name=op.f("ck_lesson_plans_review_pair_valid"),
        ),
        sa.CheckConstraint("cardinality(topic_ids) >= 1", name=op.f("ck_lesson_plans_topic_ids_present")),
        sa.CheckConstraint("length(btrim(title)) BETWEEN 1 AND 200", name=op.f("ck_lesson_plans_title_valid")),
        sa.CheckConstraint(
            "length(objectives) <= 2000 AND length(resources) <= 2000", name=op.f("ck_lesson_plans_text_valid")
        ),
        sa.CheckConstraint("m29_ids_valid(outcome_ids, 20)", name=op.f("ck_lesson_plans_outcome_ids_valid")),
        sa.CheckConstraint("m29_ids_valid(topic_ids, 20)", name=op.f("ck_lesson_plans_topic_ids_valid")),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_lesson_plans_updated_at_valid")),
        sa.ForeignKeyConstraint(
            ["reviewed_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
            name=op.f("fk_lesson_plans_reviewed_by_staff_profile_id_tenant_id_role_profiles"),
        ),
        sa.ForeignKeyConstraint(
            ["staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
            name=op.f("fk_lesson_plans_staff_profile_id_tenant_id_role_profiles"),
        ),
        sa.ForeignKeyConstraint(
            ["subject_offering_id", "tenant_id"],
            ["subject_offerings.id", "subject_offerings.tenant_id"],
            name=op.f("fk_lesson_plans_subject_offering_id_tenant_id_subject_offerings"),
        ),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f("fk_lesson_plans_tenant_id_tenants")),
        sa.ForeignKeyConstraint(
            ["timetable_slot_id", "tenant_id"],
            ["timetable_slots.id", "timetable_slots.tenant_id"],
            name=op.f("fk_lesson_plans_timetable_slot_id_tenant_id_timetable_slots"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_lesson_plans")),
        sa.UniqueConstraint("id", "tenant_id", name="uq_lesson_plans_ref_tenant"),
    )
    op.create_index("ix_lesson_plans_offering", "lesson_plans", ["subject_offering_id"], unique=False)
    op.create_index(op.f("ix_lesson_plans_tenant_id"), "lesson_plans", ["tenant_id"], unique=False)
    op.create_table(
        "coverage_entries",
        sa.Column("subject_offering_id", sa.String(length=128), nullable=False),
        sa.Column("topic_id", sa.String(length=128), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("covered_on", sa.Date(), nullable=True),
        sa.Column("lesson_plan_id", sa.String(length=128), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.CheckConstraint(
            "(status = 'covered') = (covered_on IS NOT NULL)", name=op.f("ck_coverage_entries_covered_on_valid")
        ),
        sa.CheckConstraint(
            "status IN ('not_started', 'in_progress', 'covered')", name=op.f("ck_coverage_entries_status_valid")
        ),
        sa.ForeignKeyConstraint(
            ["lesson_plan_id", "tenant_id"],
            ["lesson_plans.id", "lesson_plans.tenant_id"],
            name=op.f("fk_coverage_entries_lesson_plan_id_tenant_id_lesson_plans"),
        ),
        sa.ForeignKeyConstraint(
            ["subject_offering_id", "tenant_id"],
            ["subject_offerings.id", "subject_offerings.tenant_id"],
            name=op.f("fk_coverage_entries_subject_offering_id_tenant_id_subject_offerings"),
        ),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f("fk_coverage_entries_tenant_id_tenants")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_coverage_entries")),
        sa.UniqueConstraint("subject_offering_id", "topic_id", name="uq_coverage_entries_offering_topic"),
    )
    op.create_index(op.f("ix_coverage_entries_tenant_id"), "coverage_entries", ["tenant_id"], unique=False)
    for table in TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON {table} "
            "USING (tenant_id = current_setting('app.tenant_id', true)) "
            "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
        )
        op.execute(f"GRANT SELECT ON {table} TO nexus_app")
    for table, rights in WRITES.items():
        op.execute(f"GRANT {rights} ON {table} TO nexus_app")


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_table(table)
    op.execute("DROP FUNCTION m29_ids_valid(varchar[], integer)")
