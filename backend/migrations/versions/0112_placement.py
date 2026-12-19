"""M67 placement and careers."""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import ARRAY, JSONB

revision: str = "0112_placement"
down_revision: str | None = "0111_trips"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_UTF16_LENGTH = r"(length({column}) + regexp_count({column}, U&'[\+010000-\+10FFFF]'))"
_WHITESPACE = (
    r"U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005"
    r"\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'"
)


def _label(column: str, limit: int | str) -> str:
    length = _UTF16_LENGTH.format(column=column)
    return f"{length} BETWEEN 1 AND {limit} AND {column} = btrim({column}, {_WHITESPACE})"


def upgrade() -> None:
    op.execute(f"""CREATE FUNCTION m67_labels(items text[], max_len integer) RETURNS boolean
        LANGUAGE sql IMMUTABLE SET search_path TO pg_catalog AS $$
        SELECT NOT EXISTS (SELECT 1 FROM unnest(items) AS item WHERE item IS NULL OR NOT
        ({_label("item", "max_len")})) $$""")
    op.execute("""CREATE FUNCTION m67_unique(items text[]) RETURNS boolean
        LANGUAGE sql IMMUTABLE SET search_path TO pg_catalog AS $$
        SELECT cardinality(items) = count(DISTINCT item) FROM unnest(items) AS item $$""")
    op.execute(r"""CREATE FUNCTION m67_ids(items text[]) RETURNS boolean
        LANGUAGE sql IMMUTABLE SET search_path TO pg_catalog AS $$
        SELECT NOT EXISTS (SELECT 1 FROM unnest(items) AS item WHERE item IS NULL OR
            length(item) + regexp_count(item, U&'[\+010000-\+10FFFF]') NOT BETWEEN 1 AND 128) $$""")
    op.execute("""CREATE FUNCTION m67_years(items integer[]) RETURNS boolean
        LANGUAGE sql IMMUTABLE SET search_path TO pg_catalog AS $$
        SELECT cardinality(items) = count(DISTINCT item) AND coalesce(bool_and(item BETWEEN 2000 AND 2100), true)
        FROM unnest(items) AS item $$""")
    op.create_table(
        "recruiters",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("sector", sa.Text(), nullable=False),
        sa.Column("website", sa.Text(), nullable=True),
        sa.Column("contact_name", sa.Text(), nullable=False),
        sa.Column("contact_email", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("id", "tenant_id", name="uq_recruiters_ref_tenant"),
        sa.CheckConstraint(_label("name", 200), name=op.f("ck_recruiters_rule_1")),
        sa.CheckConstraint(_label("sector", 60), name=op.f("ck_recruiters_rule_2")),
        sa.CheckConstraint(_label("contact_name", 200), name=op.f("ck_recruiters_rule_3")),
        sa.CheckConstraint(_label("contact_email", 254), name=op.f("ck_recruiters_rule_4")),
        sa.CheckConstraint(
            "website IS NULL OR website ~ '^https://[^[:space:]/?#]+'", name=op.f("ck_recruiters_rule_5")
        ),
        sa.CheckConstraint("status IN ('active','blocked')", name=op.f("ck_recruiters_rule_6")),
        sa.CheckConstraint(
            "contact_email COLLATE \"C\" ~ '^(?![.])(?!.*[.][.])([A-Za-z0-9_''+.-]*[A-Za-z0-9_+-])"
            "@([A-Za-z0-9][A-Za-z0-9-]*[.])+[A-Za-z]{2,}$'",
            name=op.f("ck_recruiters_rule_7"),
        ),
    )
    op.create_index("ix_recruiters_tenant_name", "recruiters", ["tenant_id", "name"])
    op.create_table(
        "placement_drives",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("recruiter_id", sa.String(128), nullable=False),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("roles", ARRAY(sa.Text()), nullable=False),
        sa.Column("mode", sa.Text(), nullable=False),
        sa.Column("opens_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("closes_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("eligible_programme_ids", ARRAY(sa.Text()), nullable=False),
        sa.Column("min_grade_point_bps", sa.Integer(), nullable=True),
        sa.Column("graduation_years", ARRAY(sa.Integer()), nullable=False),
        sa.Column("max_active_backlogs", sa.Integer(), nullable=True),
        sa.Column("rounds", ARRAY(sa.Text()), nullable=False),
        sa.Column("ctc_min", sa.BigInteger(), nullable=True),
        sa.Column("ctc_max", sa.BigInteger(), nullable=True),
        sa.Column("currency", sa.Text(), nullable=True),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("id", "tenant_id", name="uq_placement_drives_ref_tenant"),
        sa.ForeignKeyConstraint(["recruiter_id", "tenant_id"], ["recruiters.id", "recruiters.tenant_id"]),
        sa.CheckConstraint(_label("title", 200), name=op.f("ck_placement_drives_rule_1")),
        sa.CheckConstraint(
            "cardinality(roles) BETWEEN 1 AND 10 AND m67_labels(roles,80)",
            name=op.f("ck_placement_drives_rule_2"),
        ),
        sa.CheckConstraint("mode IN ('on_campus','virtual','off_campus')", name=op.f("ck_placement_drives_rule_3")),
        sa.CheckConstraint("closes_at > opens_at", name=op.f("ck_placement_drives_rule_4")),
        sa.CheckConstraint(
            "cardinality(eligible_programme_ids) <= 50 AND m67_ids(eligible_programme_ids) AND "
            "m67_unique(eligible_programme_ids)",
            name=op.f("ck_placement_drives_rule_5"),
        ),
        sa.CheckConstraint("min_grade_point_bps BETWEEN 0 AND 10000", name=op.f("ck_placement_drives_rule_6")),
        sa.CheckConstraint(
            "cardinality(graduation_years) <= 5 AND m67_years(graduation_years)",
            name=op.f("ck_placement_drives_rule_7"),
        ),
        sa.CheckConstraint("max_active_backlogs BETWEEN 0 AND 20", name=op.f("ck_placement_drives_rule_8")),
        sa.CheckConstraint(
            "cardinality(rounds) BETWEEN 1 AND 8 AND m67_labels(rounds,40) AND m67_unique(rounds)",
            name=op.f("ck_placement_drives_rule_9"),
        ),
        sa.CheckConstraint("ctc_min BETWEEN 0 AND 9007199254740991", name=op.f("ck_placement_drives_rule_10")),
        sa.CheckConstraint("ctc_max BETWEEN 0 AND 9007199254740991", name=op.f("ck_placement_drives_rule_11")),
        sa.CheckConstraint("ctc_min <= ctc_max", name=op.f("ck_placement_drives_rule_12")),
        sa.CheckConstraint(
            "(currency IS NOT NULL) = (ctc_min IS NOT NULL OR ctc_max IS NOT NULL)",
            name=op.f("ck_placement_drives_rule_13"),
        ),
        sa.CheckConstraint("currency COLLATE \"C\" ~ '^[A-Z]{3}$'", name=op.f("ck_placement_drives_rule_14")),
        sa.CheckConstraint("status IN ('draft','open','closed','completed')", name=op.f("ck_placement_drives_rule_15")),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_placement_drives_rule_16")),
    )
    op.create_index("ix_placement_drives_tenant_opens_at", "placement_drives", ["tenant_id", "opens_at"])
    op.create_table(
        "placement_files",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("learner_id", sa.String(128), nullable=False),
        sa.Column("application_id", sa.String(128), nullable=True),
        sa.Column("content_type", sa.Text(), nullable=False),
        sa.Column("size_bytes", sa.Integer(), nullable=False),
        sa.Column("sha256", sa.Text(), nullable=False),
        sa.Column("object_key", sa.Text(), nullable=False),
        sa.Column("uploaded_by_learner_id", sa.String(128), nullable=True),
        sa.Column("uploaded_by_staff_profile_id", sa.String(128), nullable=True),
        sa.Column("uploaded_by_user_id", sa.String(128), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("id", "tenant_id", name="uq_placement_files_ref_tenant"),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.ForeignKeyConstraint(["uploaded_by_learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["uploaded_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
        ),
        sa.CheckConstraint("kind IN ('resume','offer_letter')", name=op.f("ck_placement_files_rule_1")),
        sa.CheckConstraint(
            "(kind = 'offer_letter') = (application_id IS NOT NULL)",
            name=op.f("ck_placement_files_rule_2"),
        ),
        sa.CheckConstraint("content_type = 'application/pdf'", name=op.f("ck_placement_files_rule_3")),
        sa.CheckConstraint("size_bytes BETWEEN 1 AND 5242880", name=op.f("ck_placement_files_rule_4")),
        sa.CheckConstraint("sha256 ~ '^[a-f0-9]{64}$'", name=op.f("ck_placement_files_rule_5")),
        sa.CheckConstraint(
            "(kind = 'resume') = (uploaded_by_learner_id IS NOT NULL)",
            name=op.f("ck_placement_files_rule_6"),
        ),
        sa.CheckConstraint(
            "(kind = 'offer_letter') = (uploaded_by_staff_profile_id IS NOT NULL)",
            name=op.f("ck_placement_files_rule_7"),
        ),
        sa.CheckConstraint("id ~ '^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,127}$'", name=op.f("ck_placement_files_rule_8")),
    )
    op.create_index("ix_placement_files_tenant_learner_id", "placement_files", ["tenant_id", "learner_id"])
    op.create_table(
        "placement_applications",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("drive_id", sa.String(128), nullable=False),
        sa.Column("learner_id", sa.String(128), nullable=False),
        sa.Column("resume_file_id", sa.String(128), nullable=False),
        sa.Column("current_round", sa.Integer(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("decided_by_staff_profile_id", sa.String(128), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("id", "tenant_id", name="uq_placement_applications_ref_tenant"),
        sa.ForeignKeyConstraint(["drive_id", "tenant_id"], ["placement_drives.id", "placement_drives.tenant_id"]),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.ForeignKeyConstraint(["resume_file_id", "tenant_id"], ["placement_files.id", "placement_files.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["decided_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
        ),
        sa.CheckConstraint("current_round BETWEEN 0 AND 8", name=op.f("ck_placement_applications_rule_1")),
        sa.CheckConstraint(
            "status IN ('applied','shortlisted','in_rounds','selected','not_selected','withdrawn')",
            name=op.f("ck_placement_applications_rule_2"),
        ),
        sa.CheckConstraint(
            "status <> 'not_selected' OR decided_by_staff_profile_id IS NOT NULL",
            name=op.f("ck_placement_applications_rule_3"),
        ),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_placement_applications_rule_4")),
    )
    op.create_index(
        "ix_placement_applications_tenant_learner_id",
        "placement_applications",
        ["tenant_id", "learner_id"],
    )
    op.create_index("ix_placement_applications_tenant_drive_id", "placement_applications", ["tenant_id", "drive_id"])
    op.create_index(
        "uq_live_placement_application",
        "placement_applications",
        ["tenant_id", "drive_id", "learner_id"],
        unique=True,
        postgresql_where=sa.text("status <> 'withdrawn'"),
    )
    op.create_table(
        "placement_offers",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("application_id", sa.String(128), nullable=False),
        sa.Column("role", sa.Text(), nullable=False),
        sa.Column("ctc_annual", sa.BigInteger(), nullable=False),
        sa.Column("currency", sa.Text(), nullable=False),
        sa.Column("joining_on", sa.Date(), nullable=True),
        sa.Column("offer_letter_file_id", sa.String(128), nullable=True),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("responded_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("id", "tenant_id", name="uq_placement_offers_ref_tenant"),
        sa.ForeignKeyConstraint(
            ["application_id", "tenant_id"],
            ["placement_applications.id", "placement_applications.tenant_id"],
        ),
        sa.ForeignKeyConstraint(
            ["offer_letter_file_id", "tenant_id"],
            ["placement_files.id", "placement_files.tenant_id"],
        ),
        sa.UniqueConstraint("tenant_id", "offer_letter_file_id"),
        sa.CheckConstraint(_label("role", 80), name=op.f("ck_placement_offers_rule_1")),
        sa.CheckConstraint("ctc_annual BETWEEN 0 AND 9007199254740991", name=op.f("ck_placement_offers_rule_2")),
        sa.CheckConstraint("currency COLLATE \"C\" ~ '^[A-Z]{3}$'", name=op.f("ck_placement_offers_rule_3")),
        sa.CheckConstraint(
            "status IN ('offered','accepted','declined','revoked')",
            name=op.f("ck_placement_offers_rule_4"),
        ),
        sa.CheckConstraint(
            "(status IN ('accepted','declined')) = (responded_at IS NOT NULL)",
            name=op.f("ck_placement_offers_rule_5"),
        ),
        sa.CheckConstraint("responded_at >= created_at", name=op.f("ck_placement_offers_rule_6")),
    )
    op.create_index("ix_placement_offers_tenant_application_id", "placement_offers", ["tenant_id", "application_id"])
    op.create_index(
        "uq_live_placement_offer",
        "placement_offers",
        ["tenant_id", "application_id"],
        unique=True,
        postgresql_where=sa.text("status IN ('offered','accepted')"),
    )
    op.create_table(
        "guidance_sessions",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("learner_id", sa.String(128), nullable=False),
        sa.Column("counsellor_staff_profile_id", sa.String(128), nullable=False),
        sa.Column("at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("topic", sa.Text(), nullable=False),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("next_step", sa.Text(), nullable=True),
        sa.UniqueConstraint("id", "tenant_id", name="uq_guidance_sessions_ref_tenant"),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["counsellor_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
        ),
        sa.CheckConstraint(_label("topic", 120), name=op.f("ck_guidance_sessions_rule_1")),
        sa.CheckConstraint("notes IS NULL OR m87_valid_ciphertext(notes)", name=op.f("ck_guidance_sessions_rule_2")),
        sa.CheckConstraint(
            "next_step IS NULL OR m87_valid_ciphertext(next_step)",
            name=op.f("ck_guidance_sessions_rule_3"),
        ),
    )
    op.create_index("ix_guidance_sessions_tenant_learner_id", "guidance_sessions", ["tenant_id", "learner_id"])
    op.create_table(
        "resume_reviews",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("learner_id", sa.String(128), nullable=False),
        sa.Column("application_id", sa.String(128), nullable=True),
        sa.Column("suggestions", JSONB(), nullable=False),
        sa.Column("reasons", ARRAY(sa.Text()), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("id", "tenant_id", name="uq_resume_reviews_ref_tenant"),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["application_id", "tenant_id"],
            ["placement_applications.id", "placement_applications.tenant_id"],
        ),
        sa.CheckConstraint(
            "CASE WHEN jsonb_typeof(suggestions) = 'array' THEN jsonb_array_length(suggestions) BETWEEN 1 "
            "AND 10 ELSE false END",
            name=op.f("ck_resume_reviews_rule_1"),
        ),
        sa.CheckConstraint(
            "cardinality(reasons) BETWEEN 1 AND 5 AND m53_valid_reasons(reasons)",
            name=op.f("ck_resume_reviews_rule_2"),
        ),
    )
    op.create_index("ix_resume_reviews_tenant_learner_id", "resume_reviews", ["tenant_id", "learner_id"])
    op.create_table(
        "job_matches",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("learner_id", sa.String(128), nullable=False),
        sa.Column("drive_id", sa.String(128), nullable=False),
        sa.Column("band", sa.Text(), nullable=False),
        sa.Column("reasons", ARRAY(sa.Text()), nullable=False),
        sa.Column("decision", sa.Text(), nullable=False),
        sa.Column("decided_by_staff_profile_id", sa.String(128), nullable=True),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("id", "tenant_id", name="uq_job_matches_ref_tenant"),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.ForeignKeyConstraint(["drive_id", "tenant_id"], ["placement_drives.id", "placement_drives.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["decided_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
        ),
        sa.UniqueConstraint("tenant_id", "learner_id", "drive_id"),
        sa.CheckConstraint("band IN ('strong','possible','weak')", name=op.f("ck_job_matches_rule_1")),
        sa.CheckConstraint(
            "cardinality(reasons) BETWEEN 1 AND 5 AND m53_valid_reasons(reasons)",
            name=op.f("ck_job_matches_rule_2"),
        ),
        sa.CheckConstraint("decision IN ('pending','shown','dismissed')", name=op.f("ck_job_matches_rule_3")),
        sa.CheckConstraint(
            "(decision <> 'pending') = (decided_by_staff_profile_id IS NOT NULL)",
            name=op.f("ck_job_matches_rule_4"),
        ),
        sa.CheckConstraint("(decision <> 'pending') = (decided_at IS NOT NULL)", name=op.f("ck_job_matches_rule_5")),
        sa.CheckConstraint("decided_at >= created_at", name=op.f("ck_job_matches_rule_6")),
    )
    op.create_index("ix_job_matches_tenant_learner_id", "job_matches", ["tenant_id", "learner_id"])
    op.create_index("ix_job_matches_tenant_drive_id", "job_matches", ["tenant_id", "drive_id"])
    op.create_foreign_key(
        "fk_placement_files_application",
        "placement_files",
        "placement_applications",
        ["application_id", "tenant_id"],
        ["id", "tenant_id"],
    )
    for table in (
        "recruiters",
        "placement_drives",
        "placement_files",
        "placement_applications",
        "placement_offers",
        "guidance_sessions",
        "resume_reviews",
        "job_matches",
    ):
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON {table} USING (tenant_id = current_setting('app.tenant_id', "
            f"true)) WITH CHECK (tenant_id = current_setting('app.tenant_id', true))",
        )
        op.execute(f"GRANT SELECT ON {table} TO nexus_app")
        if table != "job_matches":
            op.execute(f"GRANT INSERT ON {table} TO nexus_app")
    op.execute("GRANT UPDATE (name, sector, website, contact_name, contact_email, status) ON recruiters TO nexus_app")
    op.execute(
        "GRANT UPDATE (title, roles, mode, opens_at, closes_at, eligible_programme_ids, "
        "min_grade_point_bps, graduation_years, max_active_backlogs, rounds, ctc_min, ctc_max, currency, "
        "status, updated_at) ON placement_drives TO nexus_app",
    )
    op.execute("GRANT UPDATE (completed_at) ON placement_files TO nexus_app")
    op.execute(
        "GRANT UPDATE (status, current_round, decided_by_staff_profile_id, updated_at) ON "
        "placement_applications TO nexus_app",
    )
    op.execute("GRANT UPDATE (status, responded_at) ON placement_offers TO nexus_app")
    op.execute("GRANT UPDATE (notes, next_step) ON guidance_sessions TO nexus_app")
    op.execute("GRANT UPDATE (decision, decided_by_staff_profile_id, decided_at) ON job_matches TO nexus_app")


def downgrade() -> None:
    op.drop_constraint("fk_placement_files_application", "placement_files", type_="foreignkey")
    op.drop_table("job_matches")
    op.drop_table("resume_reviews")
    op.drop_table("guidance_sessions")
    op.drop_table("placement_offers")
    op.drop_table("placement_applications")
    op.drop_table("placement_files")
    op.drop_table("placement_drives")
    op.drop_table("recruiters")
    op.execute("DROP FUNCTION m67_years(integer[])")
    op.execute("DROP FUNCTION m67_ids(text[])")
    op.execute("DROP FUNCTION m67_unique(text[])")
    op.execute("DROP FUNCTION m67_labels(text[], integer)")
