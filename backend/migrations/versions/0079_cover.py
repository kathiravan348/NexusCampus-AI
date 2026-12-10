"""M51 substitute and cover records (NEX-445)."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0079_cover"
down_revision = "0078_appraisal"
branch_labels = None
depends_on = None

TABLES = ("cover_requests", "cover_proposals", "cover_assignments", "cover_fairness_rules")


def upgrade() -> None:
    op.execute(
        """
        CREATE FUNCTION m51_periods_valid(periods jsonb) RETURNS boolean
        LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
          SELECT CASE WHEN jsonb_typeof(periods) = 'array' THEN (
            SELECT count(*) BETWEEN 1 AND 12 AND count(*) = count(DISTINCT item->>'timetableSlotId')
              AND bool_and(CASE WHEN jsonb_typeof(item) = 'object' THEN coalesce(
                item - ARRAY['timetableSlotId', 'classGroupId', 'subjectId', 'startsAt', 'endsAt'] = '{}'::jsonb
                AND jsonb_typeof(item->'timetableSlotId') = 'string'
                AND length(item->>'timetableSlotId') BETWEEN 1 AND 128
                AND jsonb_typeof(item->'classGroupId') = 'string'
                AND length(item->>'classGroupId') BETWEEN 1 AND 128
                AND (item->'subjectId' = 'null'::jsonb OR
                  (jsonb_typeof(item->'subjectId') = 'string' AND length(item->>'subjectId') BETWEEN 1 AND 128))
                AND item->>'startsAt' ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
                AND item->>'endsAt' ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
                AND (item->>'endsAt') COLLATE "C" > (item->>'startsAt') COLLATE "C",
                false) ELSE false END)
            FROM jsonb_array_elements(periods) AS period(item)
          ) ELSE false END
        $$
        """
    )
    op.execute(
        """
        CREATE FUNCTION m51_reasons_valid(reasons jsonb) RETURNS boolean
        LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
          SELECT CASE WHEN jsonb_typeof(reasons) = 'array' THEN (
            SELECT count(*) BETWEEN 1 AND 6 AND count(*) = count(DISTINCT item->>'code')
              AND bool_and(CASE WHEN jsonb_typeof(item) = 'object' THEN coalesce(
                item - ARRAY['code', 'detail'] = '{}'::jsonb
                AND item->>'code' IN ('free_period', 'same_subject', 'knows_class', 'low_cover_load', 'same_campus')
                AND jsonb_typeof(item->'detail') = 'string'
                AND length(regexp_replace(item->>'detail', '^[[:space:]]+|[[:space:]]+$', '', 'g')) BETWEEN 1 AND 300,
                false) ELSE false END)
            FROM jsonb_array_elements(reasons) AS reason(item)
          ) ELSE false END
        $$
        """
    )
    op.create_index("uq_staff_leave_requests_ref_tenant", "staff_leave_requests", ["id", "tenant_id"], unique=True)
    op.create_table(
        "cover_requests",
        sa.Column("institution_id", sa.String(length=128), nullable=False),
        sa.Column("absent_staff_profile_id", sa.String(length=128), nullable=False),
        sa.Column("staff_leave_request_id", sa.String(length=128), nullable=True),
        sa.Column("date", sa.Date(), nullable=False),
        sa.Column("periods", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint(
            "status IN ('open', 'partly_covered', 'covered', 'cancelled')", name=op.f("ck_cover_requests_status_valid")
        ),
        sa.CheckConstraint("m51_periods_valid(periods)", name=op.f("ck_cover_requests_periods_valid")),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_cover_requests_updated_at_valid")),
        sa.ForeignKeyConstraint(
            ["absent_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
            name=op.f("fk_cover_requests_absent_staff_profile_id_tenant_id_role_profiles"),
        ),
        sa.ForeignKeyConstraint(
            ["institution_id", "tenant_id"],
            ["institutions.id", "institutions.tenant_id"],
            name=op.f("fk_cover_requests_institution_id_tenant_id_institutions"),
        ),
        sa.ForeignKeyConstraint(
            ["staff_leave_request_id", "tenant_id"],
            ["staff_leave_requests.id", "staff_leave_requests.tenant_id"],
            name=op.f("fk_cover_requests_staff_leave_request_id_tenant_id_staff_leave_requests"),
        ),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f("fk_cover_requests_tenant_id_tenants")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_cover_requests")),
        sa.UniqueConstraint("id", "tenant_id", name="uq_cover_requests_ref_tenant"),
    )
    op.create_index("ix_cover_requests_date", "cover_requests", ["tenant_id", "date"], unique=False)
    op.create_index(op.f("ix_cover_requests_tenant_id"), "cover_requests", ["tenant_id"], unique=False)
    op.create_table(
        "cover_proposals",
        sa.Column("cover_request_id", sa.String(length=128), nullable=False),
        sa.Column("timetable_slot_id", sa.String(length=128), nullable=False),
        sa.Column("proposed_staff_profile_id", sa.String(length=128), nullable=False),
        sa.Column("ai_generated", sa.Boolean(), nullable=False),
        sa.Column("rank", sa.Integer(), nullable=False),
        sa.Column("reasons", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("decision", sa.String(length=16), nullable=False),
        sa.Column("chosen_staff_profile_id", sa.String(length=128), nullable=True),
        sa.Column("decided_by_staff_profile_id", sa.String(length=128), nullable=True),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint(
            "(decision <> 'pending') = (decided_at IS NOT NULL) AND (decided_at IS NULL OR decided_at >= created_at)",
            name=op.f("ck_cover_proposals_decided_at_valid"),
        ),
        sa.CheckConstraint(
            "(decision <> 'pending') = (decided_by_staff_profile_id IS NOT NULL)",
            name=op.f("ck_cover_proposals_decider_valid"),
        ),
        sa.CheckConstraint(
            "(decision = 'overridden') = (chosen_staff_profile_id IS NOT NULL)",
            name=op.f("ck_cover_proposals_chosen_valid"),
        ),
        sa.CheckConstraint(
            "decision IN ('pending', 'accepted', 'overridden')", name=op.f("ck_cover_proposals_decision_valid")
        ),
        sa.CheckConstraint("ai_generated", name=op.f("ck_cover_proposals_ai_generated_valid")),
        sa.CheckConstraint("m51_reasons_valid(reasons)", name=op.f("ck_cover_proposals_reasons_valid")),
        sa.CheckConstraint("rank BETWEEN 1 AND 5", name=op.f("ck_cover_proposals_rank_valid")),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_cover_proposals_updated_at_valid")),
        sa.ForeignKeyConstraint(
            ["chosen_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
            name=op.f("fk_cover_proposals_chosen_staff_profile_id_tenant_id_role_profiles"),
        ),
        sa.ForeignKeyConstraint(
            ["cover_request_id", "tenant_id"],
            ["cover_requests.id", "cover_requests.tenant_id"],
            name=op.f("fk_cover_proposals_cover_request_id_tenant_id_cover_requests"),
        ),
        sa.ForeignKeyConstraint(
            ["decided_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
            name=op.f("fk_cover_proposals_decided_by_staff_profile_id_tenant_id_role_profiles"),
        ),
        sa.ForeignKeyConstraint(
            ["proposed_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
            name=op.f("fk_cover_proposals_proposed_staff_profile_id_tenant_id_role_profiles"),
        ),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f("fk_cover_proposals_tenant_id_tenants")),
        sa.ForeignKeyConstraint(
            ["timetable_slot_id", "tenant_id"],
            ["timetable_slots.id", "timetable_slots.tenant_id"],
            name=op.f("fk_cover_proposals_timetable_slot_id_tenant_id_timetable_slots"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_cover_proposals")),
        sa.UniqueConstraint("id", "tenant_id", name="uq_cover_proposals_ref_tenant"),
    )
    op.create_index("ix_cover_proposals_request", "cover_proposals", ["cover_request_id"], unique=False)
    op.create_index(op.f("ix_cover_proposals_tenant_id"), "cover_proposals", ["tenant_id"], unique=False)
    op.create_table(
        "cover_assignments",
        sa.Column("cover_request_id", sa.String(length=128), nullable=False),
        sa.Column("timetable_slot_id", sa.String(length=128), nullable=False),
        sa.Column("cover_staff_profile_id", sa.String(length=128), nullable=False),
        sa.Column("assigned_by_staff_profile_id", sa.String(length=128), nullable=False),
        sa.Column("source", sa.String(length=16), nullable=False),
        sa.Column("cover_proposal_id", sa.String(length=128), nullable=True),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("notified_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint(
            "(source = 'proposal') = (cover_proposal_id IS NOT NULL)", name=op.f("ck_cover_assignments_proposal_valid")
        ),
        sa.CheckConstraint("source IN ('proposal', 'manual')", name=op.f("ck_cover_assignments_source_valid")),
        sa.CheckConstraint(
            "status IN ('assigned', 'done', 'cancelled', 'missed')", name=op.f("ck_cover_assignments_status_valid")
        ),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_cover_assignments_updated_at_valid")),
        sa.ForeignKeyConstraint(
            ["assigned_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
            name=op.f("fk_cover_assignments_assigned_by_staff_profile_id_tenant_id_role_profiles"),
        ),
        sa.ForeignKeyConstraint(
            ["cover_proposal_id", "tenant_id"],
            ["cover_proposals.id", "cover_proposals.tenant_id"],
            name=op.f("fk_cover_assignments_cover_proposal_id_tenant_id_cover_proposals"),
        ),
        sa.ForeignKeyConstraint(
            ["cover_request_id", "tenant_id"],
            ["cover_requests.id", "cover_requests.tenant_id"],
            name=op.f("fk_cover_assignments_cover_request_id_tenant_id_cover_requests"),
        ),
        sa.ForeignKeyConstraint(
            ["cover_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
            name=op.f("fk_cover_assignments_cover_staff_profile_id_tenant_id_role_profiles"),
        ),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f("fk_cover_assignments_tenant_id_tenants")),
        sa.ForeignKeyConstraint(
            ["timetable_slot_id", "tenant_id"],
            ["timetable_slots.id", "timetable_slots.tenant_id"],
            name=op.f("fk_cover_assignments_timetable_slot_id_tenant_id_timetable_slots"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_cover_assignments")),
    )
    op.create_index("ix_cover_assignments_request", "cover_assignments", ["cover_request_id"], unique=False)
    op.create_index(op.f("ix_cover_assignments_tenant_id"), "cover_assignments", ["tenant_id"], unique=False)
    op.create_index(
        "uq_cover_assignments_active_slot",
        "cover_assignments",
        ["cover_request_id", "timetable_slot_id"],
        unique=True,
        postgresql_where=sa.text("status IN ('assigned', 'done')"),
    )
    op.create_table(
        "cover_fairness_rules",
        sa.Column("institution_id", sa.String(length=128), nullable=False),
        sa.Column("max_covers_per_week", sa.Integer(), nullable=False),
        sa.Column("max_covers_per_day", sa.Integer(), nullable=False),
        sa.Column("protected_free_periods_per_day", sa.Integer(), nullable=False),
        sa.Column("exclude_staff_profile_ids", postgresql.ARRAY(sa.Text()), nullable=False),
        sa.Column("active", sa.Boolean(), nullable=False),
        sa.Column("effective_from", sa.Date(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint(
            "m29_ids_valid(CAST(exclude_staff_profile_ids AS varchar[]), 200) AND "
            "CAST(CAST(exclude_staff_profile_ids AS varchar(128)[]) AS text[]) = exclude_staff_profile_ids",
            name=op.f("ck_cover_fairness_rules_exclude_ids_valid"),
        ),
        sa.CheckConstraint(
            "max_covers_per_day BETWEEN 0 AND 6 AND max_covers_per_day <= max_covers_per_week",
            name=op.f("ck_cover_fairness_rules_day_limit_valid"),
        ),
        sa.CheckConstraint(
            "max_covers_per_week BETWEEN 0 AND 20", name=op.f("ck_cover_fairness_rules_week_limit_valid")
        ),
        sa.CheckConstraint(
            "protected_free_periods_per_day BETWEEN 0 AND 4", name=op.f("ck_cover_fairness_rules_free_periods_valid")
        ),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_cover_fairness_rules_updated_at_valid")),
        sa.ForeignKeyConstraint(
            ["institution_id", "tenant_id"],
            ["institutions.id", "institutions.tenant_id"],
            name=op.f("fk_cover_fairness_rules_institution_id_tenant_id_institutions"),
        ),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f("fk_cover_fairness_rules_tenant_id_tenants")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_cover_fairness_rules")),
    )
    op.create_index(op.f("ix_cover_fairness_rules_tenant_id"), "cover_fairness_rules", ["tenant_id"], unique=False)
    op.create_index(
        "uq_cover_fairness_rules_active_institution",
        "cover_fairness_rules",
        ["institution_id"],
        unique=True,
        postgresql_where=sa.text("active"),
    )

    for table in TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON {table} "
            "USING (tenant_id = current_setting('app.tenant_id', true)) "
            "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
        )
        grants = "SELECT, UPDATE, INSERT" if table == "cover_assignments" else "SELECT, UPDATE"
        op.execute(f"GRANT {grants} ON {table} TO nexus_app")


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_table(table)
    op.drop_index("uq_staff_leave_requests_ref_tenant", table_name="staff_leave_requests")
    op.execute("DROP FUNCTION m51_reasons_valid(jsonb)")
    op.execute("DROP FUNCTION m51_periods_valid(jsonb)")
