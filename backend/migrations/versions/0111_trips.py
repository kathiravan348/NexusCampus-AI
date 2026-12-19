"""M66 trips and append-only records."""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import ARRAY, JSONB

revision: str = "0111_trips"
down_revision: str | None = "0110_sports"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


_UTF16_LENGTH = r"(length({column}) + regexp_count({column}, U&'[\+010000-\+10FFFF]'))"
_WHITESPACE = (
    r"U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005"
    r"\2006\2007\2008\2009\200A\2028\2029\202F\3000\FEFF'"
)


def _label(column: str, limit: int) -> str:
    length = _UTF16_LENGTH.format(column=column)
    return f"{length} BETWEEN 1 AND {limit} AND {column} = btrim({column}, {_WHITESPACE})"


def upgrade() -> None:
    op.create_table(
        "trips",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("campus_id", sa.String(128), nullable=False),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("leader_staff_profile_id", sa.String(128), nullable=False),
        sa.Column("current_version", sa.Integer(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["campus_id", "tenant_id"], ["campuses.id", "campuses.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["leader_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_trips_ref_tenant"),
        sa.CheckConstraint("current_version >= 1", name=op.f("ck_trips_rule_1")),
        sa.CheckConstraint(
            "status IN ('planning','open_for_consent','confirmed','running','completed','cancelled')",
            name=op.f("ck_trips_rule_2"),
        ),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_trips_rule_3")),
        sa.CheckConstraint(_label("title", 200), name=op.f("ck_trips_rule_4")),
    )
    op.create_index("ix_trips_tenant_updated_at", "trips", ["tenant_id", "updated_at"])
    op.create_table(
        "trip_staff",
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), primary_key=True, nullable=False),
        sa.Column("trip_id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("position", sa.Integer(), primary_key=True, nullable=False),
        sa.Column("staff_profile_id", sa.String(128), nullable=False),
        sa.ForeignKeyConstraint(["trip_id", "tenant_id"], ["trips.id", "trips.tenant_id"]),
        sa.ForeignKeyConstraint(["staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]),
        sa.UniqueConstraint("tenant_id", "trip_id", "staff_profile_id", name="uq_trip_staff_1"),
        sa.CheckConstraint("position BETWEEN 0 AND 19", name=op.f("ck_trip_staff_rule_1")),
    )
    op.create_index("ix_trip_staff_tenant_trip_id", "trip_staff", ["tenant_id", "trip_id"])
    op.create_table(
        "trip_learners",
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), primary_key=True, nullable=False),
        sa.Column("trip_id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("position", sa.Integer(), primary_key=True, nullable=False),
        sa.Column("learner_id", sa.String(128), nullable=False),
        sa.ForeignKeyConstraint(["trip_id", "tenant_id"], ["trips.id", "trips.tenant_id"]),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.UniqueConstraint("tenant_id", "trip_id", "learner_id", name="uq_trip_learners_1"),
        sa.CheckConstraint("position BETWEEN 0 AND 499", name=op.f("ck_trip_learners_rule_1")),
    )
    op.create_index("ix_trip_learners_tenant_learner_id", "trip_learners", ["tenant_id", "learner_id"])
    op.create_table(
        "trip_versions",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("trip_id", sa.String(128), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("departs_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("returns_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("destination", sa.Text(), nullable=False),
        sa.Column("itinerary", JSONB(), nullable=False),
        sa.Column("overnight", sa.Boolean(), nullable=False),
        sa.Column("cost_per_learner", sa.BigInteger(), nullable=False),
        sa.Column("currency", sa.Text(), nullable=False),
        sa.Column("change_summary", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["trip_id", "tenant_id"], ["trips.id", "trips.tenant_id"]),
        sa.UniqueConstraint("id", "tenant_id", name="uq_trip_versions_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "trip_id", "version", name="uq_trip_versions_1"),
        sa.CheckConstraint("version >= 1", name=op.f("ck_trip_versions_rule_1")),
        sa.CheckConstraint("returns_at > departs_at", name=op.f("ck_trip_versions_rule_2")),
        sa.CheckConstraint(
            "CASE WHEN jsonb_typeof(itinerary) = 'array' THEN jsonb_array_length(itinerary) BETWEEN 1 "
            "AND 30 ELSE false END",
            name=op.f("ck_trip_versions_rule_3"),
        ),
        sa.CheckConstraint("cost_per_learner BETWEEN 0 AND 9007199254740991", name=op.f("ck_trip_versions_rule_4")),
        sa.CheckConstraint("currency COLLATE \"C\" ~ '^[A-Z]{3}$'", name=op.f("ck_trip_versions_rule_5")),
        sa.CheckConstraint("(version > 1) = (change_summary IS NOT NULL)", name=op.f("ck_trip_versions_rule_6")),
        sa.CheckConstraint(_label("destination", 200), name=op.f("ck_trip_versions_rule_7")),
        sa.CheckConstraint(_label("change_summary", 300), name=op.f("ck_trip_versions_rule_8")),
    )
    op.create_index("ix_trip_versions_tenant_trip_id", "trip_versions", ["tenant_id", "trip_id"])
    op.create_table(
        "trip_ai_drafts",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("trip_version_id", sa.String(128), nullable=False),
        sa.Column("hazards", JSONB(), nullable=False),
        sa.Column("reasons", ARRAY(sa.Text()), nullable=False),
        sa.Column("decision", sa.Text(), nullable=False),
        sa.Column("decided_by_staff_profile_id", sa.String(128), nullable=True),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["trip_version_id", "tenant_id"], ["trip_versions.id", "trip_versions.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["decided_by_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_trip_ai_drafts_ref_tenant"),
        sa.CheckConstraint(
            "CASE WHEN jsonb_typeof(hazards) = 'array' THEN jsonb_array_length(hazards) BETWEEN 1 AND 40 "
            "ELSE false END",
            name=op.f("ck_trip_ai_drafts_rule_1"),
        ),
        sa.CheckConstraint(
            "cardinality(reasons) BETWEEN 1 AND 5 AND m53_valid_reasons(reasons)",
            name=op.f("ck_trip_ai_drafts_rule_2"),
        ),
        sa.CheckConstraint(
            "decision IN ('pending','accepted','edited','rejected')",
            name=op.f("ck_trip_ai_drafts_rule_3"),
        ),
        sa.CheckConstraint(
            "(decision <> 'pending') = (decided_by_staff_profile_id IS NOT NULL)",
            name=op.f("ck_trip_ai_drafts_rule_4"),
        ),
        sa.CheckConstraint("(decision <> 'pending') = (decided_at IS NOT NULL)", name=op.f("ck_trip_ai_drafts_rule_5")),
        sa.CheckConstraint("decided_at >= created_at", name=op.f("ck_trip_ai_drafts_rule_6")),
    )
    op.create_index("ix_trip_ai_drafts_tenant_trip_version_id", "trip_ai_drafts", ["tenant_id", "trip_version_id"])
    op.create_index("ix_trip_ai_drafts_tenant_created_at", "trip_ai_drafts", ["tenant_id", "created_at"])
    op.create_table(
        "risk_assessments",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("trip_version_id", sa.String(128), nullable=False),
        sa.Column("hazards", JSONB(), nullable=False),
        sa.Column("ai_draft_id", sa.String(128), nullable=True),
        sa.Column("approved_by_staff_profile_id", sa.String(128), nullable=True),
        sa.Column("approved_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["trip_version_id", "tenant_id"], ["trip_versions.id", "trip_versions.tenant_id"]),
        sa.ForeignKeyConstraint(["ai_draft_id", "tenant_id"], ["trip_ai_drafts.id", "trip_ai_drafts.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["approved_by_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_risk_assessments_ref_tenant"),
        sa.CheckConstraint(
            "CASE WHEN jsonb_typeof(hazards) = 'array' THEN jsonb_array_length(hazards) BETWEEN 1 AND 40 "
            "ELSE false END",
            name=op.f("ck_risk_assessments_rule_1"),
        ),
        sa.CheckConstraint(
            "(approved_by_staff_profile_id IS NULL) = (approved_at IS NULL)",
            name=op.f("ck_risk_assessments_rule_2"),
        ),
    )
    op.create_index("ix_risk_assessments_tenant_trip_version_id", "risk_assessments", ["tenant_id", "trip_version_id"])
    op.create_table(
        "trip_consent_files",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("trip_id", sa.String(128), nullable=False),
        sa.Column("learner_id", sa.String(128), nullable=False),
        sa.Column("content_type", sa.Text(), nullable=False),
        sa.Column("size_bytes", sa.Integer(), nullable=False),
        sa.Column("sha256", sa.Text(), nullable=False),
        sa.Column("object_key", sa.Text(), nullable=False),
        sa.Column("uploaded_by_staff_profile_id", sa.String(128), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["trip_id", "tenant_id"], ["trips.id", "trips.tenant_id"]),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["uploaded_by_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_trip_consent_files_ref_tenant"),
        sa.CheckConstraint("id ~ '^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,127}$'", name=op.f("ck_trip_consent_files_file_id")),
        sa.CheckConstraint(
            "content_type IN ('application/pdf','image/jpeg','image/png')",
            name=op.f("ck_trip_consent_files_rule_1"),
        ),
        sa.CheckConstraint("size_bytes BETWEEN 1 AND 10485760", name=op.f("ck_trip_consent_files_rule_2")),
        sa.CheckConstraint("sha256 COLLATE \"C\" ~ '^[a-f0-9]{64}$'", name=op.f("ck_trip_consent_files_rule_3")),
    )
    op.create_index("ix_trip_consent_files_tenant_trip_id", "trip_consent_files", ["tenant_id", "trip_id"])
    op.create_table(
        "trip_consents",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("trip_id", sa.String(128), nullable=False),
        sa.Column("trip_version", sa.Integer(), nullable=False),
        sa.Column("learner_id", sa.String(128), nullable=False),
        sa.Column("guardian_person_id", sa.String(128), nullable=False),
        sa.Column("decision", sa.Text(), nullable=False),
        sa.Column("medical_note_shared", sa.Boolean(), nullable=False),
        sa.Column("at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("signature_method", sa.Text(), nullable=False),
        sa.Column("paper_file_id", sa.String(128), nullable=True),
        sa.ForeignKeyConstraint(["trip_id", "tenant_id"], ["trips.id", "trips.tenant_id"]),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["paper_file_id", "tenant_id"], ["trip_consent_files.id", "trip_consent_files.tenant_id"]
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_trip_consents_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "paper_file_id", name="uq_trip_consents_1"),
        sa.CheckConstraint("trip_version >= 1", name=op.f("ck_trip_consents_rule_1")),
        sa.CheckConstraint("decision IN ('given','refused','withdrawn')", name=op.f("ck_trip_consents_rule_2")),
        sa.CheckConstraint(
            "signature_method IN ('portal_click','otp','paper_scan')",
            name=op.f("ck_trip_consents_rule_3"),
        ),
        sa.CheckConstraint(
            "(signature_method = 'paper_scan') = (paper_file_id IS NOT NULL)",
            name=op.f("ck_trip_consents_rule_4"),
        ),
    )
    op.create_index("ix_trip_consents_tenant_trip_id", "trip_consents", ["tenant_id", "trip_id"])
    op.create_table(
        "trip_payments",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("trip_id", sa.String(128), nullable=False),
        sa.Column("learner_id", sa.String(128), nullable=False),
        sa.Column("amount", sa.BigInteger(), nullable=False),
        sa.Column("currency", sa.Text(), nullable=False),
        sa.Column("method", sa.Text(), nullable=False),
        sa.Column("wallet_entry_id", sa.String(128), nullable=True),
        sa.Column("provider_reference", sa.Text(), nullable=True),
        sa.Column("waived_by_staff_profile_id", sa.String(128), nullable=True),
        sa.Column("at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["trip_id", "tenant_id"], ["trips.id", "trips.tenant_id"]),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.ForeignKeyConstraint(["wallet_entry_id", "tenant_id"], ["wallet_entries.id", "wallet_entries.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["waived_by_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_trip_payments_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "trip_id", "learner_id", name="uq_trip_payments_1"),
        sa.UniqueConstraint("tenant_id", "wallet_entry_id", name="uq_trip_payments_2"),
        sa.CheckConstraint("amount BETWEEN 1 AND 9007199254740991", name=op.f("ck_trip_payments_rule_1")),
        sa.CheckConstraint("currency COLLATE \"C\" ~ '^[A-Z]{3}$'", name=op.f("ck_trip_payments_rule_2")),
        sa.CheckConstraint("method IN ('wallet','online','waived')", name=op.f("ck_trip_payments_rule_3")),
        sa.CheckConstraint("(method = 'wallet') = (wallet_entry_id IS NOT NULL)", name=op.f("ck_trip_payments_rule_4")),
        sa.CheckConstraint(
            "(method = 'online') = (provider_reference IS NOT NULL)",
            name=op.f("ck_trip_payments_rule_5"),
        ),
        sa.CheckConstraint(
            "(method = 'waived') = (waived_by_staff_profile_id IS NOT NULL)",
            name=op.f("ck_trip_payments_rule_6"),
        ),
        sa.CheckConstraint(_label("provider_reference", 100), name=op.f("ck_trip_payments_rule_7")),
    )
    op.create_index("ix_trip_payments_tenant_trip_id", "trip_payments", ["tenant_id", "trip_id"])
    op.create_table(
        "trip_roll_calls",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("trip_id", sa.String(128), nullable=False),
        sa.Column("point", sa.Text(), nullable=False),
        sa.Column("taken_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("taken_by_staff_profile_id", sa.String(128), nullable=False),
        sa.Column("client_id", sa.UUID(as_uuid=True), nullable=False),
        sa.Column("device_id", sa.String(128), nullable=False),
        sa.ForeignKeyConstraint(["trip_id", "tenant_id"], ["trips.id", "trips.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["taken_by_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_trip_roll_calls_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_trip_roll_calls_1"),
        sa.CheckConstraint(_label("point", 100), name=op.f("ck_trip_roll_calls_rule_1")),
    )
    op.create_index("ix_trip_roll_calls_tenant_trip_id", "trip_roll_calls", ["tenant_id", "trip_id"])
    op.create_table(
        "trip_roll_call_marks",
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), primary_key=True, nullable=False),
        sa.Column("roll_call_id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("position", sa.Integer(), primary_key=True, nullable=False),
        sa.Column("learner_id", sa.String(128), nullable=False),
        sa.Column("status", sa.Text(), nullable=False),
        sa.ForeignKeyConstraint(["roll_call_id", "tenant_id"], ["trip_roll_calls.id", "trip_roll_calls.tenant_id"]),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.UniqueConstraint("tenant_id", "roll_call_id", "learner_id", name="uq_trip_roll_call_marks_1"),
        sa.CheckConstraint("position BETWEEN 0 AND 499", name=op.f("ck_trip_roll_call_marks_rule_1")),
        sa.CheckConstraint(
            "status IN ('present','missing','with_guardian')",
            name=op.f("ck_trip_roll_call_marks_rule_2"),
        ),
    )
    op.create_index(
        "ix_trip_roll_call_marks_tenant_roll_call_id", "trip_roll_call_marks", ["tenant_id", "roll_call_id"]
    )
    for table in (
        "trips",
        "trip_staff",
        "trip_learners",
        "trip_versions",
        "trip_ai_drafts",
        "risk_assessments",
        "trip_consent_files",
        "trip_consents",
        "trip_payments",
        "trip_roll_calls",
        "trip_roll_call_marks",
    ):
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON {table} USING (tenant_id = current_setting('app.tenant_id', true)) "
            "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
        )
        op.execute(f"GRANT SELECT ON {table} TO nexus_app")
        if table != "trip_ai_drafts":
            op.execute(f"GRANT INSERT ON {table} TO nexus_app")
    op.execute(
        "GRANT UPDATE (campus_id, title, leader_staff_profile_id, current_version, status, "
        "updated_at) ON trips TO nexus_app"
    )
    op.execute("GRANT UPDATE (approved_by_staff_profile_id, approved_at) ON risk_assessments TO nexus_app")
    op.execute("GRANT UPDATE (decision, decided_by_staff_profile_id, decided_at) ON trip_ai_drafts TO nexus_app")
    op.execute("GRANT UPDATE (completed_at) ON trip_consent_files TO nexus_app")
    op.execute("GRANT DELETE ON trip_staff, trip_learners TO nexus_app")
    op.execute("""
        CREATE FUNCTION m66_append_only() RETURNS trigger LANGUAGE plpgsql SET search_path TO pg_catalog AS $$
        BEGIN
            RAISE EXCEPTION 'Record is append-only' USING ERRCODE = 'insufficient_privilege';
        END $$
    """)
    for table in ("trip_consents", "trip_payments", "trip_roll_calls", "trip_roll_call_marks"):
        op.execute(
            f"CREATE TRIGGER {table}_append_only BEFORE UPDATE OR DELETE ON {table} FOR EACH ROW EXECUTE "
            "FUNCTION m66_append_only()"
        )
        op.execute(
            f"CREATE TRIGGER {table}_no_truncate BEFORE TRUNCATE ON {table} FOR EACH STATEMENT EXECUTE "
            "FUNCTION m66_append_only()"
        )


def downgrade() -> None:
    op.drop_table("trip_roll_call_marks")
    op.drop_table("trip_roll_calls")
    op.drop_table("trip_payments")
    op.drop_table("trip_consents")
    op.drop_table("trip_consent_files")
    op.drop_table("risk_assessments")
    op.drop_table("trip_ai_drafts")
    op.drop_table("trip_versions")
    op.drop_table("trip_learners")
    op.drop_table("trip_staff")
    op.drop_table("trips")
    op.execute("DROP FUNCTION m66_append_only()")
