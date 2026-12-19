"""M61 health records, sealed clinical fields and append-only doses."""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import ARRAY

revision: str = "0102_health"
down_revision: str | None = "0101_emergency"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None
ID_LENGTH = 128


def _ref(table: str, column: str, target: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(
        [column, "tenant_id"],
        [f"{target}.id", f"{target}.tenant_id"],
        name=op.f(f"fk_{table}_{column}_tenant_id_{target}"),
    )


def upgrade() -> None:
    op.execute("""
        CREATE FUNCTION m61_unique_tags(tags text[]) RETURNS boolean
        LANGUAGE sql IMMUTABLE SET search_path TO pg_catalog AS $$
            SELECT cardinality(tags) = count(DISTINCT tag) FROM unnest(tags) AS tag
        $$
        """)

    table = "health_files"
    op.create_table(
        table,
        sa.Column("id", sa.String(ID_LENGTH), primary_key=True),
        sa.Column("tenant_id", sa.String(ID_LENGTH), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("purpose", sa.Text(), nullable=False),
        sa.Column("learner_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("content_type", sa.Text(), nullable=False),
        sa.Column("size_bytes", sa.Integer(), nullable=False),
        sa.Column("sha256", sa.Text(), nullable=False),
        sa.Column("object_key", sa.Text(), nullable=False),
        sa.Column("uploaded_by_staff_profile_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        _ref(table, "learner_id", "learners"),
        _ref(table, "uploaded_by_staff_profile_id", "role_profiles"),
        sa.CheckConstraint("id ~ '^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,127}$'", name=op.f("ck_health_files_file_id")),
        sa.CheckConstraint("size_bytes BETWEEN 1 AND 10485760", name=op.f("ck_health_files_size")),
        sa.CheckConstraint("sha256 ~ '^[a-f0-9]{64}$'", name=op.f("ck_health_files_sha256")),
        sa.CheckConstraint(
            "purpose IN ('allergy_plan', 'immunisation_evidence')", name=op.f("ck_health_files_purpose")
        ),
        sa.CheckConstraint(
            "content_type IN ('application/pdf', 'image/jpeg', 'image/png')", name=op.f("ck_health_files_content_type")
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_health_files_ref_tenant"),
    )
    op.create_index("ix_health_files_tenant_learner_id", table, ["tenant_id", "learner_id"])

    table = "clinic_visits"
    op.create_table(
        table,
        sa.Column("id", sa.String(ID_LENGTH), primary_key=True),
        sa.Column("tenant_id", sa.String(ID_LENGTH), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("campus_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("patient_kind", sa.Text(), nullable=False),
        sa.Column("patient_ref_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("arrived_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("left_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("complaint", sa.Text(), nullable=False),
        sa.Column("assessment", sa.Text(), nullable=True),
        sa.Column("outcome", sa.Text(), nullable=True),
        sa.Column("guardian_notified_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("seen_by_staff_profile_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("client_id", sa.UUID(as_uuid=True), nullable=False),
        sa.Column("device_id", sa.String(ID_LENGTH), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        _ref(table, "campus_id", "campuses"),
        _ref(table, "seen_by_staff_profile_id", "role_profiles"),
        sa.CheckConstraint("(outcome IS NULL) = (left_at IS NULL)", name=op.f("ck_clinic_visits_close_iff")),
        sa.CheckConstraint("left_at >= arrived_at", name=op.f("ck_clinic_visits_left_order")),
        sa.CheckConstraint(
            "patient_kind <> 'learner' OR outcome NOT IN ('sent_home','hospital') OR guardian_notified_at IS NOT NULL",
            name=op.f("ck_clinic_visits_notice"),
        ),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_clinic_visits_updated_order")),
        sa.CheckConstraint("patient_kind IN ('learner', 'staff')", name=op.f("ck_clinic_visits_patient_kind")),
        sa.CheckConstraint("m87_valid_ciphertext(complaint)", name=op.f("ck_clinic_visits_complaint_sealed")),
        sa.CheckConstraint("m87_valid_ciphertext(assessment)", name=op.f("ck_clinic_visits_assessment_sealed")),
        sa.CheckConstraint(
            "outcome IN ('returned_to_class', 'rested', 'sent_home', 'referred', 'hospital')",
            name=op.f("ck_clinic_visits_outcome"),
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_clinic_visits_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_clinic_visits_tenant_client_id"),
    )
    op.create_index("ix_clinic_visits_tenant_arrived_at", table, ["tenant_id", "arrived_at"])

    table = "medication_orders"
    op.create_table(
        table,
        sa.Column("id", sa.String(ID_LENGTH), primary_key=True),
        sa.Column("tenant_id", sa.String(ID_LENGTH), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("learner_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("dose", sa.Text(), nullable=False),
        sa.Column("route", sa.Text(), nullable=False),
        sa.Column("schedule", sa.Text(), nullable=False),
        sa.Column("instructions", sa.Text(), nullable=False),
        sa.Column("starts_on", sa.Date(), nullable=False),
        sa.Column("ends_on", sa.Date(), nullable=True),
        sa.Column("consent_file_id", sa.String(ID_LENGTH), nullable=True),
        sa.Column("stored_at", sa.Text(), nullable=False),
        sa.Column("created_by_staff_profile_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        _ref(table, "learner_id", "learners"),
        _ref(table, "consent_file_id", "health_files"),
        _ref(table, "created_by_staff_profile_id", "role_profiles"),
        sa.CheckConstraint("ends_on >= starts_on", name=op.f("ck_medication_orders_date_order")),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_medication_orders_updated_order")),
        sa.CheckConstraint("m87_valid_ciphertext(name)", name=op.f("ck_medication_orders_name_sealed")),
        sa.CheckConstraint("m87_valid_ciphertext(dose)", name=op.f("ck_medication_orders_dose_sealed")),
        sa.CheckConstraint(
            "route IN ('oral', 'inhaled', 'topical', 'injection', 'other')", name=op.f("ck_medication_orders_route")
        ),
        sa.CheckConstraint(
            "schedule IN ('as_needed', 'daily', 'with_meals', 'other')", name=op.f("ck_medication_orders_schedule")
        ),
        sa.CheckConstraint("m87_valid_ciphertext(instructions)", name=op.f("ck_medication_orders_instructions_sealed")),
        sa.CheckConstraint("m87_valid_ciphertext(stored_at)", name=op.f("ck_medication_orders_stored_at_sealed")),
        sa.UniqueConstraint("id", "tenant_id", name="uq_medication_orders_ref_tenant"),
    )
    op.create_index("ix_medication_orders_tenant_learner_id", table, ["tenant_id", "learner_id"])

    table = "medication_administrations"
    op.create_table(
        table,
        sa.Column("id", sa.String(ID_LENGTH), primary_key=True),
        sa.Column("tenant_id", sa.String(ID_LENGTH), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("order_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("given_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("outcome", sa.Text(), nullable=False),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column("given_by_staff_profile_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("client_id", sa.UUID(as_uuid=True), nullable=False),
        sa.Column("device_id", sa.String(ID_LENGTH), nullable=True),
        _ref(table, "order_id", "medication_orders"),
        _ref(table, "given_by_staff_profile_id", "role_profiles"),
        sa.CheckConstraint(
            "outcome IN ('given', 'refused', 'missed', 'not_available')",
            name=op.f("ck_medication_administrations_outcome"),
        ),
        sa.CheckConstraint("m87_valid_ciphertext(note)", name=op.f("ck_medication_administrations_note_sealed")),
        sa.UniqueConstraint("id", "tenant_id", name="uq_medication_administrations_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_medication_administrations_tenant_client_id"),
    )
    op.create_index("ix_medication_administrations_tenant_order_id", table, ["tenant_id", "order_id"])

    table = "immunisations"
    op.create_table(
        table,
        sa.Column("id", sa.String(ID_LENGTH), primary_key=True),
        sa.Column("tenant_id", sa.String(ID_LENGTH), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("learner_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("vaccine", sa.Text(), nullable=False),
        sa.Column("dose_number", sa.Integer(), nullable=False),
        sa.Column("given_on", sa.Date(), nullable=False),
        sa.Column("source", sa.Text(), nullable=False),
        sa.Column("evidence_file_id", sa.String(ID_LENGTH), nullable=True),
        sa.Column("recorded_by_staff_profile_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        _ref(table, "learner_id", "learners"),
        _ref(table, "evidence_file_id", "health_files"),
        _ref(table, "recorded_by_staff_profile_id", "role_profiles"),
        sa.CheckConstraint("dose_number BETWEEN 1 AND 10", name=op.f("ck_immunisations_dose_number")),
        sa.CheckConstraint("m87_valid_ciphertext(vaccine)", name=op.f("ck_immunisations_vaccine_sealed")),
        sa.CheckConstraint(
            "source IN ('clinic', 'guardian_record', 'outside_provider')", name=op.f("ck_immunisations_source")
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_immunisations_ref_tenant"),
    )
    op.create_index("ix_immunisations_tenant_learner_id", table, ["tenant_id", "learner_id"])

    table = "allergies"
    op.create_table(
        table,
        sa.Column("id", sa.String(ID_LENGTH), primary_key=True),
        sa.Column("tenant_id", sa.String(ID_LENGTH), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("learner_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("allergen", sa.Text(), nullable=False),
        sa.Column("allergen_tags", ARRAY(sa.Text()), nullable=False),
        sa.Column("severity", sa.Text(), nullable=False),
        sa.Column("reaction", sa.Text(), nullable=True),
        sa.Column("emergency_plan_file_id", sa.String(ID_LENGTH), nullable=True),
        sa.Column("verified_by_staff_profile_id", sa.String(ID_LENGTH), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        _ref(table, "learner_id", "learners"),
        _ref(table, "emergency_plan_file_id", "health_files"),
        _ref(table, "verified_by_staff_profile_id", "role_profiles"),
        sa.CheckConstraint(
            "severity <> 'anaphylaxis' OR emergency_plan_file_id IS NOT NULL", name=op.f("ck_allergies_plan")
        ),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_allergies_updated_order")),
        sa.CheckConstraint("m87_valid_ciphertext(allergen)", name=op.f("ck_allergies_allergen_sealed")),
        sa.CheckConstraint(
            "cardinality(allergen_tags) <= 14 AND allergen_tags <@ "
            "ARRAY['gluten', 'crustaceans', 'eggs', 'fish', 'peanuts', "
            "'soy', 'milk', 'tree_nuts', 'celery', 'mustard', 'sesame', 'sulphites', 'lupin', 'molluscs'] "
            "AND m61_unique_tags(allergen_tags)",
            name=op.f("ck_allergies_allergen_tags"),
        ),
        sa.CheckConstraint(
            "severity IN ('mild', 'moderate', 'severe', 'anaphylaxis')", name=op.f("ck_allergies_severity")
        ),
        sa.CheckConstraint("m87_valid_ciphertext(reaction)", name=op.f("ck_allergies_reaction_sealed")),
        sa.UniqueConstraint("id", "tenant_id", name="uq_allergies_ref_tenant"),
    )
    op.create_index("ix_allergies_tenant_learner_id", table, ["tenant_id", "learner_id"])

    table = "health_incidents"
    op.create_table(
        table,
        sa.Column("id", sa.String(ID_LENGTH), primary_key=True),
        sa.Column("tenant_id", sa.String(ID_LENGTH), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("campus_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("learner_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("occurred_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("place", sa.Text(), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("injury", sa.Text(), nullable=False),
        sa.Column("emergency_event_id", sa.String(ID_LENGTH), nullable=True),
        sa.Column("clinic_visit_id", sa.String(ID_LENGTH), nullable=True),
        sa.Column("guardian_notified_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("reported_by_staff_profile_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        _ref(table, "campus_id", "campuses"),
        _ref(table, "learner_id", "learners"),
        _ref(table, "emergency_event_id", "emergency_events"),
        _ref(table, "clinic_visit_id", "clinic_visits"),
        _ref(table, "reported_by_staff_profile_id", "role_profiles"),
        sa.CheckConstraint(
            "injury = 'none' OR guardian_notified_at IS NOT NULL", name=op.f("ck_health_incidents_notice")
        ),
        sa.CheckConstraint("m87_valid_ciphertext(place)", name=op.f("ck_health_incidents_place_sealed")),
        sa.CheckConstraint("m87_valid_ciphertext(description)", name=op.f("ck_health_incidents_description_sealed")),
        sa.CheckConstraint(
            "injury IN ('none', 'minor', 'needs_treatment', 'serious')", name=op.f("ck_health_incidents_injury")
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_health_incidents_ref_tenant"),
    )
    op.create_index("ix_health_incidents_tenant_learner_id", table, ["tenant_id", "learner_id"])
    op.create_index("ix_health_incidents_tenant_occurred_at", table, ["tenant_id", "occurred_at"])
    op.create_index("ix_health_incidents_tenant_emergency_event_id", table, ["tenant_id", "emergency_event_id"])

    for table in (
        "health_files",
        "clinic_visits",
        "medication_orders",
        "medication_administrations",
        "immunisations",
        "allergies",
        "health_incidents",
    ):
        op.create_index(op.f(f"ix_{table}_tenant_id"), table, ["tenant_id"])
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON {table} "
            "USING (tenant_id = current_setting('app.tenant_id', true)) "
            "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
        )
        op.execute(f"GRANT SELECT ON {table} TO nexus_app")
        if table != "medication_orders":
            op.execute(f"GRANT INSERT ON {table} TO nexus_app")
    op.execute(
        "GRANT UPDATE (left_at, assessment, outcome, guardian_notified_at, updated_at) ON clinic_visits TO nexus_app"
    )
    op.execute(
        "GRANT UPDATE (allergen, allergen_tags, severity, reaction, emergency_plan_file_id, "
        "verified_by_staff_profile_id, updated_at) ON allergies TO nexus_app"
    )
    op.execute("GRANT UPDATE (completed_at) ON health_files TO nexus_app")
    op.execute("""
        CREATE FUNCTION m61_append_only() RETURNS trigger
        LANGUAGE plpgsql SET search_path TO pg_catalog AS $$
        BEGIN
            RAISE EXCEPTION 'Medication administration is append-only' USING ERRCODE = 'insufficient_privilege';
        END
        $$
        """)
    op.execute(
        "CREATE TRIGGER medication_administrations_append_only BEFORE UPDATE OR DELETE ON medication_administrations "
        "FOR EACH ROW EXECUTE FUNCTION m61_append_only()"
    )
    op.execute(
        "CREATE TRIGGER medication_administrations_no_truncate BEFORE TRUNCATE ON medication_administrations "
        "FOR EACH STATEMENT EXECUTE FUNCTION m61_append_only()"
    )


def downgrade() -> None:
    for table in (
        "health_incidents",
        "allergies",
        "immunisations",
        "medication_administrations",
        "medication_orders",
        "clinic_visits",
        "health_files",
    ):
        op.drop_table(table)
    op.execute("DROP FUNCTION m61_append_only()")
    op.execute("DROP FUNCTION m61_unique_tags(text[])")
