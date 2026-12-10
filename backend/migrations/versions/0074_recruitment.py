"""M47 recruitment: job posts, applicants, CV screening, interviews (sealed notes) and offers with forced RLS (NEX-440).

No protected-characteristic column exists (D140 rule 2); interview notes hold `v1:` ciphertext only.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0074_recruitment"
down_revision: str | None = "0073_staff_records"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


TABLES = ("job_posts", "applicants", "cv_screening_suggestions", "interviews", "offers")


def upgrade() -> None:
    op.create_table(
        "job_posts",
        sa.Column("position_id", sa.String(length=128), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("closes_on", sa.Date(), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("published_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("channels", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("ai_drafted", sa.Boolean(), nullable=False),
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint(
            "(status <> 'draft') = (published_at IS NOT NULL)", name=op.f("ck_job_posts_published_at_valid")
        ),
        sa.CheckConstraint(
            "jsonb_typeof(channels) = 'array' AND jsonb_array_length(channels) <= 10",
            name=op.f("ck_job_posts_channels_valid"),
        ),
        sa.CheckConstraint("status IN ('draft', 'published', 'closed')", name=op.f("ck_job_posts_status_valid")),
        sa.CheckConstraint(
            "length(btrim(description)) BETWEEN 1 AND 5000", name=op.f("ck_job_posts_description_valid")
        ),
        sa.CheckConstraint("length(btrim(title)) BETWEEN 1 AND 200", name=op.f("ck_job_posts_title_valid")),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_job_posts_updated_at_valid")),
        sa.ForeignKeyConstraint(
            ["position_id", "tenant_id"],
            ["positions.id", "positions.tenant_id"],
            name=op.f("fk_job_posts_position_id_tenant_id_positions"),
        ),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f("fk_job_posts_tenant_id_tenants")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_job_posts")),
        sa.UniqueConstraint("id", "tenant_id", name="uq_job_posts_ref_tenant"),
    )
    op.create_index(op.f("ix_job_posts_tenant_id"), "job_posts", ["tenant_id"], unique=False)
    op.create_table(
        "applicants",
        sa.Column("job_post_id", sa.String(length=128), nullable=False),
        sa.Column("full_name", sa.String(length=200), nullable=False),
        sa.Column("email", sa.String(length=320), nullable=False),
        sa.Column("phone", sa.String(length=16), nullable=True),
        sa.Column("source", sa.String(length=16), nullable=False),
        sa.Column("stage", sa.String(length=16), nullable=False),
        sa.Column("rejection_reason", sa.String(length=24), nullable=True),
        sa.Column("cv", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("retain_until", sa.Date(), nullable=False),
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint(
            "(stage = 'rejected') = (rejection_reason IS NOT NULL)", name=op.f("ck_applicants_rejection_iff_rejected")
        ),
        sa.CheckConstraint("cv IS NULL OR jsonb_typeof(cv) = 'object'", name=op.f("ck_applicants_cv_valid")),
        sa.CheckConstraint("phone IS NULL OR phone ~ '^\\+[1-9][0-9]{6,14}$'", name=op.f("ck_applicants_phone_valid")),
        sa.CheckConstraint(
            "rejection_reason IN ('not_qualified', 'position_filled', 'failed_interview', 'other')",
            name=op.f("ck_applicants_rejection_reason_valid"),
        ),
        sa.CheckConstraint(
            "source IN ('direct', 'channel', 'referral', 'import')", name=op.f("ck_applicants_source_valid")
        ),
        sa.CheckConstraint(
            "stage IN ('applied', 'screening', 'interview', 'offer', 'hired', 'rejected', 'withdrawn')",
            name=op.f("ck_applicants_stage_valid"),
        ),
        sa.CheckConstraint("length(btrim(full_name)) BETWEEN 1 AND 200", name=op.f("ck_applicants_full_name_valid")),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_applicants_updated_at_valid")),
        sa.ForeignKeyConstraint(
            ["job_post_id", "tenant_id"],
            ["job_posts.id", "job_posts.tenant_id"],
            name=op.f("fk_applicants_job_post_id_tenant_id_job_posts"),
        ),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f("fk_applicants_tenant_id_tenants")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_applicants")),
        sa.UniqueConstraint("id", "tenant_id", name="uq_applicants_ref_tenant"),
    )
    op.create_index("ix_applicants_job_post", "applicants", ["job_post_id"], unique=False)
    op.create_index(op.f("ix_applicants_tenant_id"), "applicants", ["tenant_id"], unique=False)
    op.create_table(
        "cv_screening_suggestions",
        sa.Column("applicant_id", sa.String(length=128), nullable=False),
        sa.Column("ai_generated", sa.Boolean(), nullable=False),
        sa.Column("match_band", sa.String(length=16), nullable=False),
        sa.Column("reasons", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("bias_check_passed", sa.Boolean(), nullable=False),
        sa.Column("decision", sa.String(length=16), nullable=False),
        sa.Column("decided_by_staff_profile_id", sa.String(length=128), nullable=True),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint(
            "(decision <> 'pending') = (decided_by_staff_profile_id IS NOT NULL) "
            "AND (decision <> 'pending') = (decided_at IS NOT NULL)",
            name=op.f("ck_cv_screening_suggestions_decided_valid"),
        ),
        sa.CheckConstraint(
            "decision IN ('pending', 'accepted', 'overridden')", name=op.f("ck_cv_screening_suggestions_decision_valid")
        ),
        sa.CheckConstraint(
            "jsonb_typeof(reasons) = 'array' AND jsonb_array_length(reasons) BETWEEN 1 AND 10",
            name=op.f("ck_cv_screening_suggestions_reasons_valid"),
        ),
        sa.CheckConstraint(
            "match_band IN ('strong', 'partial', 'weak')", name=op.f("ck_cv_screening_suggestions_match_band_valid")
        ),
        sa.CheckConstraint("ai_generated", name=op.f("ck_cv_screening_suggestions_ai_generated_valid")),
        sa.CheckConstraint(
            "decided_at IS NULL OR decided_at >= created_at", name=op.f("ck_cv_screening_suggestions_decided_at_valid")
        ),
        sa.ForeignKeyConstraint(
            ["applicant_id", "tenant_id"],
            ["applicants.id", "applicants.tenant_id"],
            name=op.f("fk_cv_screening_suggestions_applicant_id_tenant_id_applicants"),
        ),
        sa.ForeignKeyConstraint(
            ["decided_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
            name=op.f("fk_cv_screening_suggestions_decided_by_staff_profile_id_tenant_id_role_profiles"),
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id"], ["tenants.id"], name=op.f("fk_cv_screening_suggestions_tenant_id_tenants")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_cv_screening_suggestions")),
    )
    op.create_index("ix_cv_screening_suggestions_applicant", "cv_screening_suggestions", ["applicant_id"], unique=False)
    op.create_index(
        op.f("ix_cv_screening_suggestions_tenant_id"), "cv_screening_suggestions", ["tenant_id"], unique=False
    )
    op.create_table(
        "interviews",
        sa.Column("applicant_id", sa.String(length=128), nullable=False),
        sa.Column("scheduled_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("duration_minutes", sa.Integer(), nullable=False),
        sa.Column("mode", sa.String(length=16), nullable=False),
        sa.Column("panel_staff_profile_ids", postgresql.ARRAY(sa.String(length=128)), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("scores", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("recommendation", sa.String(length=16), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint(
            "(status = 'done') = (recommendation IS NOT NULL)", name=op.f("ck_interviews_recommendation_iff_done")
        ),
        sa.CheckConstraint(
            "jsonb_typeof(scores) = 'array' AND jsonb_array_length(scores) <= 20 "
            "AND (status = 'done' OR jsonb_array_length(scores) = 0)",
            name=op.f("ck_interviews_scores_valid"),
        ),
        sa.CheckConstraint("mode IN ('in_person', 'video', 'phone')", name=op.f("ck_interviews_mode_valid")),
        sa.CheckConstraint("notes IS NULL OR notes LIKE 'v1:%%'", name=op.f("ck_interviews_notes_sealed")),
        sa.CheckConstraint(
            "recommendation IN ('hire', 'hold', 'reject')", name=op.f("ck_interviews_recommendation_valid")
        ),
        sa.CheckConstraint(
            "status IN ('scheduled', 'done', 'cancelled', 'no_show')", name=op.f("ck_interviews_status_valid")
        ),
        sa.CheckConstraint(
            "cardinality(panel_staff_profile_ids) >= 1 AND m29_ids_valid(panel_staff_profile_ids, 10)",
            name=op.f("ck_interviews_panel_valid"),
        ),
        sa.CheckConstraint("duration_minutes BETWEEN 15 AND 480", name=op.f("ck_interviews_duration_valid")),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_interviews_updated_at_valid")),
        sa.ForeignKeyConstraint(
            ["applicant_id", "tenant_id"],
            ["applicants.id", "applicants.tenant_id"],
            name=op.f("fk_interviews_applicant_id_tenant_id_applicants"),
        ),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f("fk_interviews_tenant_id_tenants")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_interviews")),
    )
    op.create_index("ix_interviews_applicant", "interviews", ["applicant_id"], unique=False)
    op.create_index(op.f("ix_interviews_tenant_id"), "interviews", ["tenant_id"], unique=False)
    op.create_table(
        "offers",
        sa.Column("applicant_id", sa.String(length=128), nullable=False),
        sa.Column("position_id", sa.String(length=128), nullable=False),
        sa.Column("start_date", sa.Date(), nullable=False),
        sa.Column("annual_salary", sa.BigInteger(), nullable=False),
        sa.Column("currency", sa.String(length=3), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("sent_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("responded_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint("(status <> 'draft') = (sent_at IS NOT NULL)", name=op.f("ck_offers_sent_at_valid")),
        sa.CheckConstraint(
            "(status IN ('accepted', 'declined')) = (responded_at IS NOT NULL)", name=op.f("ck_offers_responded_valid")
        ),
        sa.CheckConstraint("currency ~ '^[A-Z]{3}$'", name=op.f("ck_offers_currency_valid")),
        sa.CheckConstraint(
            "status IN ('draft', 'sent', 'accepted', 'declined', 'withdrawn')", name=op.f("ck_offers_status_valid")
        ),
        sa.CheckConstraint("annual_salary >= 1", name=op.f("ck_offers_annual_salary_valid")),
        sa.CheckConstraint(
            "responded_at IS NULL OR sent_at IS NULL OR responded_at >= sent_at", name=op.f("ck_offers_response_order")
        ),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_offers_updated_at_valid")),
        sa.ForeignKeyConstraint(
            ["applicant_id", "tenant_id"],
            ["applicants.id", "applicants.tenant_id"],
            name=op.f("fk_offers_applicant_id_tenant_id_applicants"),
        ),
        sa.ForeignKeyConstraint(
            ["position_id", "tenant_id"],
            ["positions.id", "positions.tenant_id"],
            name=op.f("fk_offers_position_id_tenant_id_positions"),
        ),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f("fk_offers_tenant_id_tenants")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_offers")),
    )
    op.create_index("ix_offers_applicant", "offers", ["applicant_id"], unique=False)
    op.create_index(op.f("ix_offers_tenant_id"), "offers", ["tenant_id"], unique=False)
    for table in TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON {table} "
            "USING (tenant_id = current_setting('app.tenant_id', true)) "
            "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
        )
        op.execute(f"GRANT SELECT, UPDATE ON {table} TO nexus_app")


def downgrade() -> None:
    op.drop_index(op.f("ix_offers_tenant_id"), table_name="offers")
    op.drop_index("ix_offers_applicant", table_name="offers")
    op.drop_table("offers")
    op.drop_index(op.f("ix_interviews_tenant_id"), table_name="interviews")
    op.drop_index("ix_interviews_applicant", table_name="interviews")
    op.drop_table("interviews")
    op.drop_index(op.f("ix_cv_screening_suggestions_tenant_id"), table_name="cv_screening_suggestions")
    op.drop_index("ix_cv_screening_suggestions_applicant", table_name="cv_screening_suggestions")
    op.drop_table("cv_screening_suggestions")
    op.drop_index(op.f("ix_applicants_tenant_id"), table_name="applicants")
    op.drop_index("ix_applicants_job_post", table_name="applicants")
    op.drop_table("applicants")
    op.drop_index(op.f("ix_job_posts_tenant_id"), table_name="job_posts")
    op.drop_table("job_posts")
