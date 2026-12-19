"""M62 wellbeing and safeguarding, with sealed fields and append-only records."""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0103_wellbeing"
down_revision: str | None = "0102_health"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _ref(table: str, column: str, target: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(
        [column, "tenant_id"],
        [f"{target}.id", f"{target}.tenant_id"],
        name=op.f(f"fk_{table}_{column}_tenant_id_{target}"),
    )


def upgrade() -> None:
    op.create_table(
        "safeguarding_cases",
        sa.Column("id", sa.String(128), primary_key=True),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("learner_id", sa.String(128), nullable=False),
        sa.Column("category", sa.Text(), nullable=False),
        sa.Column("level", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("lead_staff_profile_id", sa.String(128), nullable=False),
        sa.Column("opened_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("closed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("external_reference_last4", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        _ref("safeguarding_cases", "learner_id", "learners"),
        _ref("safeguarding_cases", "lead_staff_profile_id", "role_profiles"),
        sa.CheckConstraint(
            "category IN ('neglect','physical','emotional','sexual','online','self_harm','other')",
            name=op.f("ck_safeguarding_cases_category"),
        ),
        sa.CheckConstraint(
            "level IN ('concern','early_help','referral','statutory')", name=op.f("ck_safeguarding_cases_level")
        ),
        sa.CheckConstraint("status IN ('open','monitoring','closed')", name=op.f("ck_safeguarding_cases_status")),
        sa.CheckConstraint(
            "(status = 'closed') = (closed_at IS NOT NULL)", name=op.f("ck_safeguarding_cases_closed_iff")
        ),
        sa.CheckConstraint("closed_at >= opened_at", name=op.f("ck_safeguarding_cases_closed_order")),
        sa.CheckConstraint(
            "external_reference_last4 ~ '^[A-Za-z0-9]{4}$'", name=op.f("ck_safeguarding_cases_reference")
        ),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_safeguarding_cases_updated_order")),
        sa.UniqueConstraint("id", "tenant_id", name="uq_safeguarding_cases_ref_tenant"),
    )
    op.create_index("ix_safeguarding_cases_tenant_learner_id", "safeguarding_cases", ["tenant_id", "learner_id"])
    op.create_index("ix_safeguarding_cases_tenant_opened_at", "safeguarding_cases", ["tenant_id", "opened_at"])
    op.create_index("ix_safeguarding_cases_tenant_id", "safeguarding_cases", ["tenant_id"])
    op.create_table(
        "behaviour_points",
        sa.Column("id", sa.String(128), primary_key=True),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("learner_id", sa.String(128), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("category", sa.Text(), nullable=False),
        sa.Column("points", sa.Integer(), nullable=False),
        sa.Column("awarded_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("awarded_by_staff_profile_id", sa.String(128), nullable=False),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column("client_id", sa.UUID(as_uuid=True), nullable=False),
        sa.Column("device_id", sa.String(128), nullable=True),
        _ref("behaviour_points", "learner_id", "learners"),
        _ref("behaviour_points", "awarded_by_staff_profile_id", "role_profiles"),
        sa.CheckConstraint(
            "(kind = 'positive' AND points BETWEEN 1 AND 50) OR (kind = 'negative' AND points BETWEEN -50 AND -1)",
            name=op.f("ck_behaviour_points_kind_points"),
        ),
        sa.CheckConstraint(
            "char_length(category) BETWEEN 1 AND 60 AND btrim(category) <> ''",
            name=op.f("ck_behaviour_points_category"),
        ),
        sa.CheckConstraint("m87_valid_ciphertext(note)", name=op.f("ck_behaviour_points_note_sealed")),
        sa.UniqueConstraint("id", "tenant_id", name="uq_behaviour_points_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_behaviour_points_tenant_client_id"),
    )
    op.create_index("ix_behaviour_points_tenant_learner_id", "behaviour_points", ["tenant_id", "learner_id"])
    op.create_index("ix_behaviour_points_tenant_awarded_at", "behaviour_points", ["tenant_id", "awarded_at"])
    op.create_index("ix_behaviour_points_tenant_id", "behaviour_points", ["tenant_id"])
    op.create_table(
        "behaviour_incidents",
        sa.Column("id", sa.String(128), primary_key=True),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("occurred_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("place", sa.Text(), nullable=False),
        sa.Column("severity", sa.Text(), nullable=False),
        sa.Column("narrative", sa.Text(), nullable=False),
        sa.Column("action_taken", sa.Text(), nullable=True),
        sa.Column("guardian_notified_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("escalated_case_id", sa.String(128), nullable=True),
        sa.Column("reported_by_staff_profile_id", sa.String(128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        _ref("behaviour_incidents", "escalated_case_id", "safeguarding_cases"),
        _ref("behaviour_incidents", "reported_by_staff_profile_id", "role_profiles"),
        sa.CheckConstraint("severity IN ('low','medium','high')", name=op.f("ck_behaviour_incidents_severity")),
        sa.CheckConstraint(
            "severity <> 'high' OR guardian_notified_at IS NOT NULL", name=op.f("ck_behaviour_incidents_notice")
        ),
        sa.CheckConstraint("m87_valid_ciphertext(place)", name=op.f("ck_behaviour_incidents_place_sealed")),
        sa.CheckConstraint("m87_valid_ciphertext(narrative)", name=op.f("ck_behaviour_incidents_narrative_sealed")),
        sa.CheckConstraint(
            "m87_valid_ciphertext(action_taken)", name=op.f("ck_behaviour_incidents_action_taken_sealed")
        ),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_behaviour_incidents_updated_order")),
        sa.UniqueConstraint("id", "tenant_id", name="uq_behaviour_incidents_ref_tenant"),
    )
    op.create_index("ix_behaviour_incidents_tenant_occurred_at", "behaviour_incidents", ["tenant_id", "occurred_at"])
    op.create_index("ix_behaviour_incidents_tenant_id", "behaviour_incidents", ["tenant_id"])
    op.create_table(
        "behaviour_incident_learners",
        sa.Column("id", sa.String(128), primary_key=True),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("incident_id", sa.String(128), nullable=False),
        sa.Column("learner_id", sa.String(128), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        _ref("behaviour_incident_learners", "incident_id", "behaviour_incidents"),
        _ref("behaviour_incident_learners", "learner_id", "learners"),
        sa.CheckConstraint("position BETWEEN 0 AND 19", name=op.f("ck_behaviour_incident_learners_position")),
        sa.UniqueConstraint("id", "tenant_id", name="uq_behaviour_incident_learners_ref_tenant"),
        sa.UniqueConstraint("incident_id", "learner_id", name="uq_behaviour_incident_learners_incident_id_learner_id"),
        sa.UniqueConstraint("incident_id", "position", name="uq_behaviour_incident_learners_incident_id_position"),
    )
    op.create_index(
        "ix_behaviour_incident_learners_tenant_learner_id", "behaviour_incident_learners", ["tenant_id", "learner_id"]
    )
    op.create_index(
        "ix_behaviour_incident_learners_tenant_incident_id", "behaviour_incident_learners", ["tenant_id", "incident_id"]
    )
    op.create_index("ix_behaviour_incident_learners_tenant_id", "behaviour_incident_learners", ["tenant_id"])
    op.create_table(
        "counselling_sessions",
        sa.Column("id", sa.String(128), primary_key=True),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("learner_id", sa.String(128), nullable=False),
        sa.Column("counsellor_staff_profile_id", sa.String(128), nullable=False),
        sa.Column("starts_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("duration_minutes", sa.Integer(), nullable=False),
        sa.Column("mode", sa.Text(), nullable=False),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("follow_up_on", sa.Date(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        _ref("counselling_sessions", "learner_id", "learners"),
        _ref("counselling_sessions", "counsellor_staff_profile_id", "role_profiles"),
        sa.CheckConstraint("duration_minutes BETWEEN 5 AND 180", name=op.f("ck_counselling_sessions_duration")),
        sa.CheckConstraint("mode IN ('in_person','online','phone')", name=op.f("ck_counselling_sessions_mode")),
        sa.CheckConstraint("m87_valid_ciphertext(notes)", name=op.f("ck_counselling_sessions_notes_sealed")),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_counselling_sessions_updated_order")),
        sa.UniqueConstraint("id", "tenant_id", name="uq_counselling_sessions_ref_tenant"),
    )
    op.create_index("ix_counselling_sessions_tenant_learner_id", "counselling_sessions", ["tenant_id", "learner_id"])
    op.create_index("ix_counselling_sessions_tenant_starts_at", "counselling_sessions", ["tenant_id", "starts_at"])
    op.create_index("ix_counselling_sessions_tenant_id", "counselling_sessions", ["tenant_id"])
    op.create_table(
        "safeguarding_chronology_entries",
        sa.Column("id", sa.String(128), primary_key=True),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("case_id", sa.String(128), nullable=False),
        sa.Column("at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column("author_staff_profile_id", sa.String(128), nullable=False),
        _ref("safeguarding_chronology_entries", "case_id", "safeguarding_cases"),
        _ref("safeguarding_chronology_entries", "author_staff_profile_id", "role_profiles"),
        sa.CheckConstraint(
            "kind IN ('concern','action','meeting','referral','outcome')",
            name=op.f("ck_safeguarding_chronology_entries_kind"),
        ),
        sa.CheckConstraint("m87_valid_ciphertext(text)", name=op.f("ck_safeguarding_chronology_entries_text_sealed")),
        sa.UniqueConstraint("id", "tenant_id", name="uq_safeguarding_chronology_entries_ref_tenant"),
    )
    op.create_index(
        "ix_safeguarding_chronology_entries_tenant_case_id", "safeguarding_chronology_entries", ["tenant_id", "case_id"]
    )
    op.create_index("ix_safeguarding_chronology_entries_tenant_id", "safeguarding_chronology_entries", ["tenant_id"])
    op.create_table(
        "risk_signals",
        sa.Column("id", sa.String(128), primary_key=True),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("learner_id", sa.String(128), nullable=False),
        sa.Column("ai_generated", sa.Boolean(), nullable=False),
        sa.Column("level", sa.Text(), nullable=False),
        sa.Column("reasons", sa.Text(), nullable=False),
        sa.Column("decision", sa.Text(), nullable=False),
        sa.Column("decided_by_staff_profile_id", sa.String(128), nullable=True),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        _ref("risk_signals", "learner_id", "learners"),
        _ref("risk_signals", "decided_by_staff_profile_id", "role_profiles"),
        sa.CheckConstraint("ai_generated", name=op.f("ck_risk_signals_ai_generated")),
        sa.CheckConstraint("level IN ('watch','elevated')", name=op.f("ck_risk_signals_level")),
        sa.CheckConstraint("m87_valid_ciphertext(reasons)", name=op.f("ck_risk_signals_reasons_sealed")),
        sa.CheckConstraint("decision IN ('pending','acted_on','dismissed')", name=op.f("ck_risk_signals_decision")),
        sa.CheckConstraint(
            "(decision <> 'pending') = (decided_by_staff_profile_id IS NOT NULL)",
            name=op.f("ck_risk_signals_decider_iff"),
        ),
        sa.CheckConstraint(
            "(decision <> 'pending') = (decided_at IS NOT NULL)", name=op.f("ck_risk_signals_decided_iff")
        ),
        sa.CheckConstraint("decided_at >= created_at", name=op.f("ck_risk_signals_decided_order")),
        sa.UniqueConstraint("id", "tenant_id", name="uq_risk_signals_ref_tenant"),
    )
    op.create_index("ix_risk_signals_tenant_learner_id", "risk_signals", ["tenant_id", "learner_id"])
    op.create_index("ix_risk_signals_tenant_created_at", "risk_signals", ["tenant_id", "created_at"])
    op.create_index("ix_risk_signals_tenant_id", "risk_signals", ["tenant_id"])
    op.create_table(
        "risk_signal_settings",
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), primary_key=True),
        sa.Column("enabled", sa.Boolean(), nullable=False),
        sa.Column("pia_file_id", sa.String(128), nullable=True),
        sa.Column("changed_by_staff_profile_id", sa.String(128), nullable=True),
        sa.Column("changed_at", sa.DateTime(timezone=True), nullable=True),
        _ref("risk_signal_settings", "changed_by_staff_profile_id", "role_profiles"),
        sa.CheckConstraint("NOT enabled OR pia_file_id IS NOT NULL", name=op.f("ck_risk_signal_settings_pia_required")),
        sa.CheckConstraint(
            "pia_file_id ~ '^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,127}$'", name=op.f("ck_risk_signal_settings_pia_file_id")
        ),
        sa.CheckConstraint(
            "(changed_by_staff_profile_id IS NULL) = (changed_at IS NULL)",
            name=op.f("ck_risk_signal_settings_changed_iff"),
        ),
    )

    for table in (
        "safeguarding_cases",
        "behaviour_points",
        "behaviour_incidents",
        "behaviour_incident_learners",
        "counselling_sessions",
        "safeguarding_chronology_entries",
        "risk_signals",
        "risk_signal_settings",
    ):
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON {table} "
            "USING (tenant_id = current_setting('app.tenant_id', true)) "
            "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
        )
        op.execute(f"GRANT SELECT ON {table} TO nexus_app")
        if table != "risk_signals":
            op.execute(f"GRANT INSERT ON {table} TO nexus_app")
    op.execute(
        "GRANT UPDATE (level, status, lead_staff_profile_id, external_reference_last4, closed_at, updated_at) "
        "ON safeguarding_cases TO nexus_app"
    )
    op.execute("GRANT UPDATE (notes, follow_up_on, updated_at) ON counselling_sessions TO nexus_app")
    op.execute("GRANT UPDATE (decision, decided_by_staff_profile_id, decided_at) ON risk_signals TO nexus_app")
    op.execute(
        "GRANT UPDATE (enabled, pia_file_id, changed_by_staff_profile_id, changed_at) "
        "ON risk_signal_settings TO nexus_app"
    )
    op.execute("""
        CREATE FUNCTION m62_append_only() RETURNS trigger
        LANGUAGE plpgsql SET search_path TO pg_catalog AS $$
        BEGIN
            RAISE EXCEPTION 'Wellbeing record is append-only' USING ERRCODE = 'insufficient_privilege';
        END
        $$
        """)
    for table in ("behaviour_points", "safeguarding_chronology_entries"):
        op.execute(
            f"CREATE TRIGGER {table}_append_only BEFORE UPDATE OR DELETE ON {table} "
            "FOR EACH ROW EXECUTE FUNCTION m62_append_only()"
        )
        op.execute(
            f"CREATE TRIGGER {table}_no_truncate BEFORE TRUNCATE ON {table} "
            "FOR EACH STATEMENT EXECUTE FUNCTION m62_append_only()"
        )


def downgrade() -> None:
    op.drop_table("risk_signal_settings")
    op.drop_table("risk_signals")
    op.drop_table("safeguarding_chronology_entries")
    op.drop_table("counselling_sessions")
    op.drop_table("behaviour_incident_learners")
    op.drop_table("behaviour_incidents")
    op.drop_table("behaviour_points")
    op.drop_table("safeguarding_cases")
    op.execute("DROP FUNCTION m62_append_only()")
