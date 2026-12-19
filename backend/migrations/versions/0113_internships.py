"""M68 internships and logbooks."""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import ARRAY, JSONB

revision: str = "0113_internships"
down_revision: str | None = "0112_placement"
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
    op.create_table(
        "internships",
        sa.Column("id", sa.String(128), primary_key=True),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("learner_id", sa.String(128), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("host_name", sa.Text(), nullable=False),
        sa.Column("recruiter_id", sa.String(128), nullable=True),
        sa.Column("role", sa.Text(), nullable=False),
        sa.Column("supervisor_name", sa.Text(), nullable=False),
        sa.Column("supervisor_email", sa.Text(), nullable=False),
        sa.Column("mentor_staff_profile_id", sa.String(128), nullable=False),
        sa.Column("starts_on", sa.Date(), nullable=False),
        sa.Column("ends_on", sa.Date(), nullable=False),
        sa.Column("required_hours", sa.Integer(), nullable=False),
        sa.Column("credits", sa.Numeric(3, 1), nullable=True),
        sa.Column("stipend_monthly", sa.BigInteger(), nullable=True),
        sa.Column("currency", sa.Text(), nullable=True),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("terminated_reason", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("id", "tenant_id", name="uq_internships_ref_tenant"),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.ForeignKeyConstraint(["recruiter_id", "tenant_id"], ["recruiters.id", "recruiters.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["mentor_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
        ),
        sa.CheckConstraint(_label("host_name", 200), name=op.f("ck_internships_rule_1")),
        sa.CheckConstraint(_label("role", 80), name=op.f("ck_internships_rule_2")),
        sa.CheckConstraint(_label("supervisor_name", 200), name=op.f("ck_internships_rule_3")),
        sa.CheckConstraint(_label("supervisor_email", 254), name=op.f("ck_internships_rule_4")),
        sa.CheckConstraint(
            "supervisor_email COLLATE \"C\" ~ '^(?![.])(?!.*[.][.])([A-Za-z0-9_''+.-]*[A-Za-z0-9_+-])"
            "@([A-Za-z0-9][A-Za-z0-9-]*[.])+[A-Za-z]{2,}$'",
            name=op.f("ck_internships_rule_5"),
        ),
        sa.CheckConstraint(
            "kind IN ('internship','apprenticeship','industrial_training')",
            name=op.f("ck_internships_rule_6"),
        ),
        sa.CheckConstraint("starts_on <= ends_on", name=op.f("ck_internships_rule_7")),
        sa.CheckConstraint("required_hours BETWEEN 1 AND 4000", name=op.f("ck_internships_rule_8")),
        sa.CheckConstraint("credits BETWEEN 0 AND 60 AND mod(credits, 0.5) = 0", name=op.f("ck_internships_rule_9")),
        sa.CheckConstraint("stipend_monthly BETWEEN 0 AND 9007199254740991", name=op.f("ck_internships_rule_10")),
        sa.CheckConstraint("(stipend_monthly IS NULL) = (currency IS NULL)", name=op.f("ck_internships_rule_11")),
        sa.CheckConstraint("currency COLLATE \"C\" ~ '^[A-Z]{3}$'", name=op.f("ck_internships_rule_12")),
        sa.CheckConstraint(
            "status IN ('planned','active','completed','terminated')",
            name=op.f("ck_internships_rule_13"),
        ),
        sa.CheckConstraint(_label("terminated_reason", 300), name=op.f("ck_internships_rule_14")),
        sa.CheckConstraint(
            "(status = 'terminated') = (terminated_reason IS NOT NULL)",
            name=op.f("ck_internships_rule_15"),
        ),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_internships_rule_16")),
    )
    op.create_index("ix_internships_tenant_starts_on", "internships", ["tenant_id", "starts_on"])
    op.create_index("ix_internships_tenant_learner_id", "internships", ["tenant_id", "learner_id"])
    op.create_index(
        "ix_internships_tenant_mentor_staff_profile_id",
        "internships",
        ["tenant_id", "mentor_staff_profile_id"],
    )
    op.create_table(
        "logbook_entries",
        sa.Column("id", sa.String(128), primary_key=True),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("internship_id", sa.String(128), nullable=False),
        sa.Column("week_starting", sa.Date(), nullable=False),
        sa.Column("tasks", sa.Text(), nullable=False),
        sa.Column("learning", sa.Text(), nullable=False),
        sa.Column("hours", sa.Numeric(4, 2), nullable=False),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("supervisor_comment", sa.Text(), nullable=True),
        sa.Column("approved_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("client_id", sa.Uuid(), nullable=False),
        sa.Column("device_id", sa.String(128), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("id", "tenant_id", name="uq_logbook_entries_ref_tenant"),
        sa.ForeignKeyConstraint(["internship_id", "tenant_id"], ["internships.id", "internships.tenant_id"]),
        sa.UniqueConstraint("tenant_id", "client_id"),
        sa.UniqueConstraint("tenant_id", "internship_id", "week_starting"),
        sa.CheckConstraint("extract(isodow from week_starting) = 1", name=op.f("ck_logbook_entries_rule_1")),
        sa.CheckConstraint(_label("tasks", 2000), name=op.f("ck_logbook_entries_rule_2")),
        sa.CheckConstraint(_label("learning", 2000), name=op.f("ck_logbook_entries_rule_3")),
        sa.CheckConstraint("hours BETWEEN 0 AND 80 AND mod(hours, 0.25) = 0", name=op.f("ck_logbook_entries_rule_4")),
        sa.CheckConstraint(
            "status IN ('draft','submitted','approved','returned')",
            name=op.f("ck_logbook_entries_rule_5"),
        ),
        sa.CheckConstraint(_label("supervisor_comment", 500), name=op.f("ck_logbook_entries_rule_6")),
        sa.CheckConstraint(
            "status <> 'returned' OR supervisor_comment IS NOT NULL",
            name=op.f("ck_logbook_entries_rule_7"),
        ),
        sa.CheckConstraint("(status = 'approved') = (approved_at IS NOT NULL)", name=op.f("ck_logbook_entries_rule_8")),
        sa.CheckConstraint(
            r"(length(device_id) + regexp_count(device_id, U&'[\+010000-\+10FFFF]')) BETWEEN 1 AND 128",
            name=op.f("ck_logbook_entries_rule_9"),
        ),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_logbook_entries_rule_10")),
    )
    op.create_index("ix_logbook_entries_tenant_internship_id", "logbook_entries", ["tenant_id", "internship_id"])
    op.create_table(
        "employer_reviews",
        sa.Column("id", sa.String(128), primary_key=True),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("internship_id", sa.String(128), nullable=False),
        sa.Column("stage", sa.Text(), nullable=False),
        sa.Column("ratings", JSONB(), nullable=False),
        sa.Column("comments", sa.Text(), nullable=True),
        sa.Column("recommend_hire", sa.Boolean(), nullable=True),
        sa.Column("submitted_via", sa.Text(), nullable=False),
        sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("id", "tenant_id", name="uq_employer_reviews_ref_tenant"),
        sa.ForeignKeyConstraint(["internship_id", "tenant_id"], ["internships.id", "internships.tenant_id"]),
        sa.UniqueConstraint("tenant_id", "internship_id", "stage"),
        sa.CheckConstraint("stage IN ('mid','final')", name=op.f("ck_employer_reviews_rule_1")),
        sa.CheckConstraint(
            "CASE WHEN jsonb_typeof(ratings) = 'array' THEN jsonb_array_length(ratings) BETWEEN 1 AND 8 ELSE false END",
            name=op.f("ck_employer_reviews_rule_2"),
        ),
        sa.CheckConstraint(_label("comments", 2000), name=op.f("ck_employer_reviews_rule_3")),
        sa.CheckConstraint("submitted_via IN ('portal_link','mentor_entry')", name=op.f("ck_employer_reviews_rule_4")),
    )
    op.create_index("ix_employer_reviews_tenant_internship_id", "employer_reviews", ["tenant_id", "internship_id"])
    op.create_table(
        "logbook_summaries",
        sa.Column("id", sa.String(128), primary_key=True),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("internship_id", sa.String(128), nullable=False),
        sa.Column("from_week", sa.Date(), nullable=False),
        sa.Column("to_week", sa.Date(), nullable=False),
        sa.Column("summary", sa.Text(), nullable=False),
        sa.Column("reasons", ARRAY(sa.Text()), nullable=False),
        sa.Column("decision", sa.Text(), nullable=False),
        sa.Column("decided_by_staff_profile_id", sa.String(128), nullable=True),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("id", "tenant_id", name="uq_logbook_summaries_ref_tenant"),
        sa.ForeignKeyConstraint(["internship_id", "tenant_id"], ["internships.id", "internships.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["decided_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
        ),
        sa.CheckConstraint("from_week <= to_week", name=op.f("ck_logbook_summaries_rule_1")),
        sa.CheckConstraint(_label("summary", 2000), name=op.f("ck_logbook_summaries_rule_2")),
        sa.CheckConstraint(
            "cardinality(reasons) BETWEEN 1 AND 5 AND m67_labels(reasons,300)",
            name=op.f("ck_logbook_summaries_rule_3"),
        ),
        sa.CheckConstraint(
            "decision IN ('pending','accepted','edited','rejected')",
            name=op.f("ck_logbook_summaries_rule_4"),
        ),
        sa.CheckConstraint(
            "(decision <> 'pending') = (decided_by_staff_profile_id IS NOT NULL)",
            name=op.f("ck_logbook_summaries_rule_5"),
        ),
        sa.CheckConstraint(
            "(decision <> 'pending') = (decided_at IS NOT NULL)",
            name=op.f("ck_logbook_summaries_rule_6"),
        ),
        sa.CheckConstraint("decided_at >= created_at", name=op.f("ck_logbook_summaries_rule_7")),
    )
    op.create_index("ix_logbook_summaries_tenant_internship_id", "logbook_summaries", ["tenant_id", "internship_id"])
    op.create_index("ix_logbook_summaries_tenant_created_at", "logbook_summaries", ["tenant_id", "created_at"])
    for table in ("internships", "logbook_entries", "employer_reviews", "logbook_summaries"):
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON {table} USING (tenant_id = current_setting('app.tenant_id', true)) "
            "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
        )
        op.execute(f"GRANT SELECT ON {table} TO nexus_app")
        if table != "logbook_summaries":
            op.execute(f"GRANT INSERT ON {table} TO nexus_app")
    op.execute(
        "GRANT UPDATE (kind, host_name, recruiter_id, role, supervisor_name, supervisor_email, "
        "mentor_staff_profile_id, starts_on, ends_on, required_hours, credits, stipend_monthly, currency, "
        "status, terminated_reason, updated_at) ON internships TO nexus_app"
    )
    op.execute(
        "GRANT UPDATE (tasks, learning, hours, device_id, status, supervisor_comment, approved_at, updated_at) "
        "ON logbook_entries TO nexus_app"
    )
    op.execute(
        "GRANT UPDATE (summary, decision, decided_by_staff_profile_id, decided_at) ON logbook_summaries TO nexus_app"
    )
    op.execute("""CREATE FUNCTION m68_immutable_review() RETURNS trigger
        LANGUAGE plpgsql SET search_path TO pg_catalog AS $$
        BEGIN RAISE EXCEPTION 'Employer reviews are append-only'; END; $$""")
    op.execute(
        "CREATE TRIGGER immutable_review BEFORE UPDATE OR DELETE ON employer_reviews "
        "FOR EACH ROW EXECUTE FUNCTION m68_immutable_review()"
    )
    op.execute(
        "CREATE TRIGGER immutable_review_truncate BEFORE TRUNCATE ON employer_reviews "
        "FOR EACH STATEMENT EXECUTE FUNCTION m68_immutable_review()"
    )


def downgrade() -> None:
    for table in ("logbook_summaries", "employer_reviews", "logbook_entries", "internships"):
        op.drop_table(table)
    op.execute("DROP FUNCTION m68_immutable_review()")
