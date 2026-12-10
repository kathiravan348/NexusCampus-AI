"""Tenant appraisal records with forced RLS (M50, NEX-444)."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0078_appraisal"
down_revision = "0077_payroll_outputs"
branch_labels = None
depends_on = None

TABLES = (
    "pd_courses",
    "appraisal_cycles",
    "staff_certifications",
    "appraisal_reviews",
    "staff_goals",
    "staff_observations",
    "appraisal_ai_suggestions",
)


def _base(table: str) -> tuple[sa.schema.SchemaItem, ...]:
    return (
        sa.Column("id", sa.String(128), nullable=False),
        sa.Column("tenant_id", sa.String(128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f(f"fk_{table}_tenant_id_tenants")),
        sa.PrimaryKeyConstraint("id", name=op.f(f"pk_{table}")),
    )


def _ref(table: str, column: str, target: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(
        [column, "tenant_id"],
        [f"{target}.id", f"{target}.tenant_id"],
        name=op.f(f"fk_{table}_{column}_tenant_id_{target}"),
    )


def upgrade() -> None:
    op.create_table(
        "pd_courses",
        *_base("pd_courses"),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("provider", sa.String(length=200), nullable=False),
        sa.Column("mode", sa.String(length=16), nullable=False),
        sa.Column("hours", sa.Integer(), nullable=False),
        sa.Column("starts_on", sa.Date(), nullable=True),
        sa.Column("ends_on", sa.Date(), nullable=True),
        sa.CheckConstraint("mode IN ('in_person', 'online', 'blended')", name=op.f("ck_pd_courses_mode_valid")),
        sa.CheckConstraint("ends_on >= starts_on", name=op.f("ck_pd_courses_dates_valid")),
        sa.CheckConstraint("hours BETWEEN 1 AND 1000", name=op.f("ck_pd_courses_hours_valid")),
        sa.CheckConstraint("length(btrim(provider)) BETWEEN 1 AND 200", name=op.f("ck_pd_courses_provider_valid")),
        sa.CheckConstraint("length(btrim(title)) BETWEEN 1 AND 200", name=op.f("ck_pd_courses_title_valid")),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_pd_courses_updated_at_valid")),
        sa.UniqueConstraint("id", "tenant_id", name="uq_pd_courses_ref_tenant"),
    )
    op.create_table(
        "appraisal_cycles",
        *_base("appraisal_cycles"),
        sa.Column("institution_id", sa.String(length=128), nullable=False),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("starts_on", sa.Date(), nullable=False),
        sa.Column("ends_on", sa.Date(), nullable=False),
        sa.Column("self_review_due_on", sa.Date(), nullable=False),
        sa.Column("manager_review_due_on", sa.Date(), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.CheckConstraint("status IN ('planned', 'open', 'closed')", name=op.f("ck_appraisal_cycles_status_valid")),
        sa.CheckConstraint(
            "ends_on > starts_on AND self_review_due_on BETWEEN starts_on AND ends_on AND manager_review_due_on "
            "BETWEEN self_review_due_on AND ends_on",
            name=op.f("ck_appraisal_cycles_dates_valid"),
        ),
        sa.CheckConstraint("length(btrim(name)) BETWEEN 1 AND 200", name=op.f("ck_appraisal_cycles_name_valid")),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_appraisal_cycles_updated_at_valid")),
        _ref("appraisal_cycles", "institution_id", "institutions"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_appraisal_cycles_ref_tenant"),
    )
    op.create_table(
        "staff_certifications",
        *_base("staff_certifications"),
        sa.Column("staff_profile_id", sa.String(length=128), nullable=False),
        sa.Column("name", sa.String(length=200), nullable=False),
        sa.Column("issuer", sa.String(length=200), nullable=False),
        sa.Column("issued_on", sa.Date(), nullable=False),
        sa.Column("expires_on", sa.Date(), nullable=True),
        sa.Column("pd_course_id", sa.String(length=128), nullable=True),
        sa.Column("certificate_file_id", sa.String(length=128), nullable=True),
        sa.CheckConstraint("expires_on > issued_on", name=op.f("ck_staff_certifications_dates_valid")),
        sa.CheckConstraint(
            "length(btrim(issuer)) BETWEEN 1 AND 200", name=op.f("ck_staff_certifications_issuer_valid")
        ),
        sa.CheckConstraint("length(btrim(name)) BETWEEN 1 AND 200", name=op.f("ck_staff_certifications_name_valid")),
        sa.CheckConstraint("length(certificate_file_id) > 0", name=op.f("ck_staff_certifications_file_id_valid")),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_staff_certifications_updated_at_valid")),
        _ref("staff_certifications", "pd_course_id", "pd_courses"),
        _ref("staff_certifications", "staff_profile_id", "role_profiles"),
    )
    op.create_index("ix_staff_certifications_staff", "staff_certifications", ["staff_profile_id"], unique=False)
    op.create_table(
        "appraisal_reviews",
        *_base("appraisal_reviews"),
        sa.Column("appraisal_cycle_id", sa.String(length=128), nullable=False),
        sa.Column("staff_employment_id", sa.String(length=128), nullable=False),
        sa.Column("reviewer_staff_profile_id", sa.String(length=128), nullable=False),
        sa.Column("self_comments", sa.String(), nullable=True),
        sa.Column("manager_comments", sa.String(), nullable=True),
        sa.Column("overall_rating", sa.Integer(), nullable=True),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("signed_off_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(
            "(status = 'signed_off') = (signed_off_at IS NOT NULL) AND (signed_off_at IS NULL OR signed_off_at "
            ">= completed_at)",
            name=op.f("ck_appraisal_reviews_signed_off_valid"),
        ),
        sa.CheckConstraint(
            "(status IN ('completed', 'signed_off')) = (completed_at IS NOT NULL)",
            name=op.f("ck_appraisal_reviews_completed_valid"),
        ),
        sa.CheckConstraint(
            "manager_comments IS NULL OR manager_comments LIKE 'v1:%'",
            name=op.f("ck_appraisal_reviews_manager_comments_sealed"),
        ),
        sa.CheckConstraint(
            "overall_rating BETWEEN 1 AND 5 AND overall_rating IS NOT NULL OR overall_rating IS NULL AND NOT "
            "(status IN ('completed', 'signed_off'))",
            name=op.f("ck_appraisal_reviews_rating_valid"),
        ),
        sa.CheckConstraint(
            "self_comments IS NULL OR self_comments LIKE 'v1:%'",
            name=op.f("ck_appraisal_reviews_self_comments_sealed"),
        ),
        sa.CheckConstraint(
            "status IN ('not_started', 'self_review', 'manager_review', 'completed', 'signed_off')",
            name=op.f("ck_appraisal_reviews_status_valid"),
        ),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_appraisal_reviews_updated_at_valid")),
        _ref("appraisal_reviews", "appraisal_cycle_id", "appraisal_cycles"),
        _ref("appraisal_reviews", "reviewer_staff_profile_id", "role_profiles"),
        _ref("appraisal_reviews", "staff_employment_id", "staff_employments"),
        sa.UniqueConstraint(
            "appraisal_cycle_id",
            "staff_employment_id",
            name=op.f("uq_appraisal_reviews_appraisal_cycle_id_staff_employment_id"),
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_appraisal_reviews_ref_tenant"),
    )
    op.create_index("ix_appraisal_reviews_employment", "appraisal_reviews", ["staff_employment_id"], unique=False)
    op.create_table(
        "staff_goals",
        *_base("staff_goals"),
        sa.Column("staff_employment_id", sa.String(length=128), nullable=False),
        sa.Column("appraisal_cycle_id", sa.String(length=128), nullable=True),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("due_on", sa.Date(), nullable=True),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.CheckConstraint(
            "status IN ('draft', 'agreed', 'achieved', 'partly_achieved', 'not_achieved', 'dropped')",
            name=op.f("ck_staff_goals_status_valid"),
        ),
        sa.CheckConstraint("length(btrim(title)) BETWEEN 1 AND 200", name=op.f("ck_staff_goals_title_valid")),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_staff_goals_updated_at_valid")),
        _ref("staff_goals", "appraisal_cycle_id", "appraisal_cycles"),
        _ref("staff_goals", "staff_employment_id", "staff_employments"),
    )
    op.create_index("ix_staff_goals_employment", "staff_goals", ["staff_employment_id"], unique=False)
    op.create_table(
        "staff_observations",
        *_base("staff_observations"),
        sa.Column("observed_staff_profile_id", sa.String(length=128), nullable=False),
        sa.Column("observer_staff_profile_id", sa.String(length=128), nullable=False),
        sa.Column("class_group_id", sa.String(length=128), nullable=True),
        sa.Column("observed_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("focus", sa.String(length=200), nullable=False),
        sa.Column("ratings", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("comments", sa.String(), nullable=True),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("shared_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("acknowledged_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(
            "(status <> 'draft') = (shared_at IS NOT NULL)", name=op.f("ck_staff_observations_shared_valid")
        ),
        sa.CheckConstraint(
            "(status = 'acknowledged') = (acknowledged_at IS NOT NULL) AND (acknowledged_at IS NULL OR "
            "acknowledged_at >= shared_at)",
            name=op.f("ck_staff_observations_acknowledged_valid"),
        ),
        sa.CheckConstraint(
            "comments IS NULL OR comments LIKE 'v1:%'", name=op.f("ck_staff_observations_comments_sealed")
        ),
        sa.CheckConstraint(
            "status IN ('draft', 'shared', 'acknowledged')", name=op.f("ck_staff_observations_status_valid")
        ),
        sa.CheckConstraint(
            "CASE WHEN jsonb_typeof(ratings) = 'array' THEN jsonb_array_length(ratings) <= 20 "
            "AND jsonb_array_length(ratings) = jsonb_array_length(jsonb_path_query_array(ratings, "
            ' \'strict $[*] ? (@.type() == "object") ? (@.criterion.type() == "string" && '
            '@.criterion like_regex "^.{1,200}$" flag "s" && @.criterion like_regex "[^[:space:]]" && '
            "(@.score == 1 || @.score == 2 || @.score == 3 || @.score == 4) && "
            '!(exists(@.keyvalue() ? (@.key != "criterion" && @.key != "score"))))\', \'{}\', true)) ELSE false END',
            name=op.f("ck_staff_observations_ratings_valid"),
        ),
        sa.CheckConstraint("length(btrim(focus)) BETWEEN 1 AND 200", name=op.f("ck_staff_observations_focus_valid")),
        sa.CheckConstraint(
            "observed_staff_profile_id <> observer_staff_profile_id", name=op.f("ck_staff_observations_different_staff")
        ),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_staff_observations_updated_at_valid")),
        _ref("staff_observations", "class_group_id", "class_groups"),
        _ref("staff_observations", "observed_staff_profile_id", "role_profiles"),
        _ref("staff_observations", "observer_staff_profile_id", "role_profiles"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_staff_observations_ref_tenant"),
    )
    op.create_index("ix_staff_observations_observed", "staff_observations", ["observed_staff_profile_id"], unique=False)
    op.create_index("ix_staff_observations_observer", "staff_observations", ["observer_staff_profile_id"], unique=False)
    op.create_table(
        "appraisal_ai_suggestions",
        *_base("appraisal_ai_suggestions"),
        sa.Column("kind", sa.String(length=32), nullable=False),
        sa.Column("observation_id", sa.String(length=128), nullable=True),
        sa.Column("appraisal_review_id", sa.String(length=128), nullable=True),
        sa.Column("ai_generated", sa.Boolean(), nullable=False),
        sa.Column("text", sa.String(), nullable=False),
        sa.Column("suggested_pd_course_ids", postgresql.ARRAY(sa.String(length=128)), nullable=False),
        sa.Column("reasons", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("decision", sa.String(length=16), nullable=False),
        sa.Column("decided_by_staff_profile_id", sa.String(length=128), nullable=True),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint(
            "(decision <> 'pending') = (decided_by_staff_profile_id IS NOT NULL) AND (decision <> 'pending') = "
            "(decided_at IS NOT NULL) AND (decided_at IS NULL OR decided_at >= created_at)",
            name=op.f("ck_appraisal_ai_suggestions_decided_valid"),
        ),
        sa.CheckConstraint(
            "(kind = 'observation_summary') = (observation_id IS NOT NULL)",
            name=op.f("ck_appraisal_ai_suggestions_observation_valid"),
        ),
        sa.CheckConstraint(
            "(kind = 'pd_suggestion') = (appraisal_review_id IS NOT NULL)",
            name=op.f("ck_appraisal_ai_suggestions_review_valid"),
        ),
        sa.CheckConstraint(
            "decision IN ('pending', 'accepted', 'edited', 'rejected')",
            name=op.f("ck_appraisal_ai_suggestions_decision_valid"),
        ),
        sa.CheckConstraint(
            "kind IN ('observation_summary', 'pd_suggestion')", name=op.f("ck_appraisal_ai_suggestions_kind_valid")
        ),
        sa.CheckConstraint(
            "m29_ids_valid(suggested_pd_course_ids, 5) AND (kind = 'pd_suggestion' OR "
            "cardinality(suggested_pd_course_ids) = 0)",
            name=op.f("ck_appraisal_ai_suggestions_course_ids_valid"),
        ),
        sa.CheckConstraint("text LIKE 'v1:%'", name=op.f("ck_appraisal_ai_suggestions_text_sealed")),
        sa.CheckConstraint(
            "CASE WHEN jsonb_typeof(reasons) = 'array' THEN jsonb_array_length(reasons) BETWEEN 1 AND 10 AND NOT "
            'jsonb_path_exists(reasons, \'$[*] ? (@.type() != "string" || !(@ like_regex "^.{0,249}.{1,251}$" flag '
            '"s") || !(@ like_regex "[^[:space:]]"))\') ELSE false END',
            name=op.f("ck_appraisal_ai_suggestions_reasons_valid"),
        ),
        sa.CheckConstraint("ai_generated", name=op.f("ck_appraisal_ai_suggestions_ai_generated_valid")),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_appraisal_ai_suggestions_updated_at_valid")),
        _ref("appraisal_ai_suggestions", "appraisal_review_id", "appraisal_reviews"),
        _ref("appraisal_ai_suggestions", "decided_by_staff_profile_id", "role_profiles"),
        _ref("appraisal_ai_suggestions", "observation_id", "staff_observations"),
    )
    op.create_index(
        "ix_appraisal_ai_suggestions_observation", "appraisal_ai_suggestions", ["observation_id"], unique=False
    )
    op.create_index(
        "ix_appraisal_ai_suggestions_review", "appraisal_ai_suggestions", ["appraisal_review_id"], unique=False
    )

    for table in TABLES:
        op.create_index(op.f(f"ix_{table}_tenant_id"), table, ["tenant_id"])
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON {table} "
            "USING (tenant_id = current_setting('app.tenant_id', true)) "
            "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
        )
        grants = "SELECT, UPDATE, INSERT" if table in ("staff_goals", "staff_observations") else "SELECT, UPDATE"
        op.execute(f"GRANT {grants} ON {table} TO nexus_app")


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_table(table)
