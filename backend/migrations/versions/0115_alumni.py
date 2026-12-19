"""M70 alumni and giving."""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import ARRAY

revision: str = "0115_alumni"
down_revision: str | None = "0114_international"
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
    op.execute("""CREATE FUNCTION m70_opaque_ids(items text[]) RETURNS boolean
        LANGUAGE sql IMMUTABLE SET search_path TO pg_catalog AS $$
        SELECT NOT EXISTS (SELECT 1 FROM unnest(items) AS item WHERE item IS NULL OR
            item COLLATE "C" !~ '^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,127}$') $$""")
    op.create_table(
        "alumni",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("person_id", sa.String(128), nullable=True),
        sa.Column("learner_id", sa.String(128), nullable=True),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("graduation_year", sa.Integer(), nullable=False),
        sa.Column("programme_id", sa.String(128), nullable=True),
        sa.Column("email", sa.Text(), nullable=True),
        sa.Column("phone", sa.Text(), nullable=True),
        sa.Column("consent_to_contact", sa.Boolean(), nullable=False),
        sa.Column("consent_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("city", sa.Text(), nullable=True),
        sa.Column("country", sa.Text(), nullable=True),
        sa.Column("employer", sa.Text(), nullable=True),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("id", "tenant_id", name="uq_alumni_ref_tenant"),
        sa.ForeignKeyConstraint(["person_id", "tenant_id"], ["people.id", "people.tenant_id"]),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.CheckConstraint(_label("name", 200), name=op.f("ck_alumni_rule_1")),
        sa.CheckConstraint("graduation_year BETWEEN 1900 AND 2100", name=op.f("ck_alumni_rule_2")),
        sa.CheckConstraint(_label("email", 254), name=op.f("ck_alumni_rule_3")),
        sa.CheckConstraint(
            'email COLLATE "C" ~ '
            "'^(?![.])(?!.*[.][.])([A-Za-z0-9_''+.-]*[A-Za-z0-9_+-])@([A-Za-z0-9][A-Za-z0-9-]*[.])+[A-Za-z]{2,}$'",
            name=op.f("ck_alumni_rule_4"),
        ),
        sa.CheckConstraint("phone ~ '^\\+[1-9][0-9]{6,14}$'", name=op.f("ck_alumni_rule_5")),
        sa.CheckConstraint("consent_to_contact = (consent_at IS NOT NULL)", name=op.f("ck_alumni_rule_6")),
        sa.CheckConstraint("NOT consent_to_contact OR status = 'active'", name=op.f("ck_alumni_rule_7")),
        sa.CheckConstraint(_label("city", 80), name=op.f("ck_alumni_rule_8")),
        sa.CheckConstraint("country COLLATE \"C\" ~ '^[A-Z]{2}$'", name=op.f("ck_alumni_rule_9")),
        sa.CheckConstraint(_label("employer", 120), name=op.f("ck_alumni_rule_10")),
        sa.CheckConstraint("status IN ('active','unsubscribed','deceased')", name=op.f("ck_alumni_rule_11")),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_alumni_rule_12")),
    )
    op.create_index("ix_alumni_tenant_name", "alumni", ["tenant_id", "name"])
    op.create_index(
        "uq_alumni_learner",
        "alumni",
        ["tenant_id", "learner_id"],
        unique=True,
        postgresql_where=sa.text("learner_id IS NOT NULL"),
    )
    op.create_table(
        "alumni_events",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("mode", sa.Text(), nullable=False),
        sa.Column("starts_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("ends_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("venue", sa.Text(), nullable=True),
        sa.Column("capacity", sa.Integer(), nullable=True),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("id", "tenant_id", name="uq_alumni_events_ref_tenant"),
        sa.CheckConstraint(_label("title", 200), name=op.f("ck_alumni_events_rule_1")),
        sa.CheckConstraint("mode IN ('in_person','online','hybrid')", name=op.f("ck_alumni_events_rule_2")),
        sa.CheckConstraint("ends_at > starts_at", name=op.f("ck_alumni_events_rule_3")),
        sa.CheckConstraint(_label("venue", 200), name=op.f("ck_alumni_events_rule_4")),
        sa.CheckConstraint("mode = 'online' OR venue IS NOT NULL", name=op.f("ck_alumni_events_rule_5")),
        sa.CheckConstraint("capacity BETWEEN 1 AND 5000", name=op.f("ck_alumni_events_rule_6")),
        sa.CheckConstraint(
            "status IN ('draft','published','cancelled','completed')",
            name=op.f("ck_alumni_events_rule_7"),
        ),
    )
    op.create_index("ix_alumni_events_tenant_starts_at", "alumni_events", ["tenant_id", "starts_at"])
    op.create_table(
        "endowment_funds",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("purpose", sa.Text(), nullable=False),
        sa.Column("restricted", sa.Boolean(), nullable=False),
        sa.Column("currency", sa.Text(), nullable=False),
        sa.Column("corpus", sa.BigInteger(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("id", "tenant_id", name="uq_endowment_funds_ref_tenant"),
        sa.CheckConstraint(_label("name", 200), name=op.f("ck_endowment_funds_rule_1")),
        sa.CheckConstraint(_label("purpose", 300), name=op.f("ck_endowment_funds_rule_2")),
        sa.CheckConstraint("currency COLLATE \"C\" ~ '^[A-Z]{3}$'", name=op.f("ck_endowment_funds_rule_3")),
        sa.CheckConstraint("corpus BETWEEN 0 AND 9007199254740991", name=op.f("ck_endowment_funds_rule_4")),
    )
    op.create_index("ix_endowment_funds_tenant_name", "endowment_funds", ["tenant_id", "name"])
    op.create_table(
        "campaigns",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("fund_id", sa.String(128), nullable=True),
        sa.Column("goal", sa.BigInteger(), nullable=False),
        sa.Column("currency", sa.Text(), nullable=False),
        sa.Column("starts_on", sa.Date(), nullable=False),
        sa.Column("ends_on", sa.Date(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("id", "tenant_id", name="uq_campaigns_ref_tenant"),
        sa.ForeignKeyConstraint(["fund_id", "tenant_id"], ["endowment_funds.id", "endowment_funds.tenant_id"]),
        sa.CheckConstraint(_label("title", 200), name=op.f("ck_campaigns_rule_1")),
        sa.CheckConstraint("goal BETWEEN 1 AND 9007199254740991", name=op.f("ck_campaigns_rule_2")),
        sa.CheckConstraint("currency COLLATE \"C\" ~ '^[A-Z]{3}$'", name=op.f("ck_campaigns_rule_3")),
        sa.CheckConstraint("ends_on >= starts_on", name=op.f("ck_campaigns_rule_4")),
        sa.CheckConstraint("status IN ('draft','live','closed')", name=op.f("ck_campaigns_rule_5")),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_campaigns_rule_6")),
    )
    op.create_index("ix_campaigns_tenant_starts_on", "campaigns", ["tenant_id", "starts_on"])
    op.create_table(
        "donations",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("alumnus_id", sa.String(128), nullable=True),
        sa.Column("donor_name", sa.Text(), nullable=True),
        sa.Column("campaign_id", sa.String(128), nullable=True),
        sa.Column("fund_id", sa.String(128), nullable=True),
        sa.Column("amount", sa.BigInteger(), nullable=False),
        sa.Column("currency", sa.Text(), nullable=False),
        sa.Column("method", sa.Text(), nullable=False),
        sa.Column("provider_reference", sa.Text(), nullable=True),
        sa.Column("anonymous", sa.Boolean(), nullable=False),
        sa.Column("receipt_number", sa.Text(), nullable=True),
        sa.Column("received_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("refunded_at", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint("id", "tenant_id", name="uq_donations_ref_tenant"),
        sa.ForeignKeyConstraint(["alumnus_id", "tenant_id"], ["alumni.id", "alumni.tenant_id"]),
        sa.ForeignKeyConstraint(["campaign_id", "tenant_id"], ["campaigns.id", "campaigns.tenant_id"]),
        sa.ForeignKeyConstraint(["fund_id", "tenant_id"], ["endowment_funds.id", "endowment_funds.tenant_id"]),
        sa.CheckConstraint(_label("donor_name", 200), name=op.f("ck_donations_rule_1")),
        sa.CheckConstraint("(alumnus_id IS NULL) = (donor_name IS NOT NULL)", name=op.f("ck_donations_rule_2")),
        sa.CheckConstraint("amount BETWEEN 1 AND 9007199254740991", name=op.f("ck_donations_rule_3")),
        sa.CheckConstraint("currency COLLATE \"C\" ~ '^[A-Z]{3}$'", name=op.f("ck_donations_rule_4")),
        sa.CheckConstraint("method IN ('online','bank_transfer','cheque','cash')", name=op.f("ck_donations_rule_5")),
        sa.CheckConstraint(_label("provider_reference", 100), name=op.f("ck_donations_rule_6")),
        sa.CheckConstraint("(method = 'online') = (provider_reference IS NOT NULL)", name=op.f("ck_donations_rule_7")),
        sa.CheckConstraint(_label("receipt_number", 40), name=op.f("ck_donations_rule_8")),
        sa.CheckConstraint("refunded_at >= received_at", name=op.f("ck_donations_rule_9")),
    )
    op.create_index("ix_donations_tenant_received_at", "donations", ["tenant_id", "received_at"])
    op.create_index("ix_donations_tenant_campaign_id", "donations", ["tenant_id", "campaign_id"])
    op.create_index("ix_donations_tenant_fund_id", "donations", ["tenant_id", "fund_id"])
    op.create_table(
        "donor_segments",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("alumnus_ids", ARRAY(sa.Text()), nullable=False),
        sa.Column("reasons", ARRAY(sa.Text()), nullable=False),
        sa.Column("decision", sa.Text(), nullable=False),
        sa.Column("decided_by_staff_profile_id", sa.String(128), nullable=True),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("id", "tenant_id", name="uq_donor_segments_ref_tenant"),
        sa.ForeignKeyConstraint(
            ["decided_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
        ),
        sa.CheckConstraint(_label("name", 80), name=op.f("ck_donor_segments_rule_1")),
        sa.CheckConstraint(
            "cardinality(alumnus_ids) BETWEEN 1 AND 5000 AND m67_ids(alumnus_ids) AND "
            "m67_unique(alumnus_ids) AND m70_opaque_ids(alumnus_ids)",
            name=op.f("ck_donor_segments_rule_2"),
        ),
        sa.CheckConstraint(
            "cardinality(reasons) BETWEEN 1 AND 5 AND m67_labels(reasons, 300)",
            name=op.f("ck_donor_segments_rule_3"),
        ),
        sa.CheckConstraint("decision IN ('pending','accepted','dismissed')", name=op.f("ck_donor_segments_rule_4")),
        sa.CheckConstraint(
            "(decision <> 'pending') = (decided_by_staff_profile_id IS NOT NULL)",
            name=op.f("ck_donor_segments_rule_5"),
        ),
        sa.CheckConstraint("(decision <> 'pending') = (decided_at IS NOT NULL)", name=op.f("ck_donor_segments_rule_6")),
        sa.CheckConstraint("decided_at >= created_at", name=op.f("ck_donor_segments_rule_7")),
    )
    op.create_index("ix_donor_segments_tenant_created_at", "donor_segments", ["tenant_id", "created_at"])
    op.create_table(
        "appeal_drafts",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("campaign_id", sa.String(128), nullable=False),
        sa.Column("locale", sa.Text(), nullable=False),
        sa.Column("subject", sa.Text(), nullable=False),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("reasons", ARRAY(sa.Text()), nullable=False),
        sa.Column("decision", sa.Text(), nullable=False),
        sa.Column("decided_by_staff_profile_id", sa.String(128), nullable=True),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("id", "tenant_id", name="uq_appeal_drafts_ref_tenant"),
        sa.ForeignKeyConstraint(["campaign_id", "tenant_id"], ["campaigns.id", "campaigns.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["decided_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
        ),
        sa.CheckConstraint(
            "locale COLLATE \"C\" ~ '^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$'",
            name=op.f("ck_appeal_drafts_rule_1"),
        ),
        sa.CheckConstraint(_label("subject", 120), name=op.f("ck_appeal_drafts_rule_2")),
        sa.CheckConstraint(_label("body", 5000), name=op.f("ck_appeal_drafts_rule_3")),
        sa.CheckConstraint(
            "cardinality(reasons) BETWEEN 1 AND 5 AND m67_labels(reasons, 300)",
            name=op.f("ck_appeal_drafts_rule_4"),
        ),
        sa.CheckConstraint(
            "decision IN ('pending','accepted','edited','rejected')",
            name=op.f("ck_appeal_drafts_rule_5"),
        ),
        sa.CheckConstraint(
            "(decision <> 'pending') = (decided_by_staff_profile_id IS NOT NULL)",
            name=op.f("ck_appeal_drafts_rule_6"),
        ),
        sa.CheckConstraint("(decision <> 'pending') = (decided_at IS NOT NULL)", name=op.f("ck_appeal_drafts_rule_7")),
        sa.CheckConstraint("decided_at >= created_at", name=op.f("ck_appeal_drafts_rule_8")),
    )
    op.create_index("ix_appeal_drafts_tenant_created_at", "appeal_drafts", ["tenant_id", "created_at"])
    op.create_index("ix_appeal_drafts_tenant_campaign_id", "appeal_drafts", ["tenant_id", "campaign_id"])
    op.execute("""CREATE FUNCTION m70_immutable_donation() RETURNS trigger
        LANGUAGE plpgsql SET search_path TO pg_catalog AS $$
        BEGIN
            IF TG_OP = 'UPDATE' THEN
                IF OLD.refunded_at IS NULL AND NEW.refunded_at IS NOT NULL AND
                    (to_jsonb(OLD) - 'refunded_at') = (to_jsonb(NEW) - 'refunded_at') THEN
                    RETURN NEW;
                END IF;
            END IF;
            RAISE EXCEPTION 'Donation is immutable';
        END $$""")
    op.execute(
        "CREATE TRIGGER donation_immutable BEFORE UPDATE OR DELETE ON donations "
        "FOR EACH ROW EXECUTE FUNCTION m70_immutable_donation()"
    )
    op.execute(
        "CREATE TRIGGER donation_no_truncate BEFORE TRUNCATE ON donations "
        "FOR EACH STATEMENT EXECUTE FUNCTION m70_immutable_donation()"
    )
    for table in (
        "alumni",
        "alumni_events",
        "endowment_funds",
        "campaigns",
        "donations",
        "donor_segments",
        "appeal_drafts",
    ):
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON {table} USING (tenant_id = current_setting('app.tenant_id', true)) "
            "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
        )
        op.execute(f"GRANT SELECT ON {table} TO nexus_app")
        if table not in ("donor_segments", "appeal_drafts"):
            op.execute(f"GRANT INSERT ON {table} TO nexus_app")
    op.execute(
        "GRANT UPDATE (name, graduation_year, programme_id, email, phone, city, country, employer, "
        "consent_to_contact, consent_at, status, updated_at) ON alumni TO nexus_app"
    )
    op.execute("GRANT UPDATE (title, mode, starts_at, ends_at, venue, capacity, status) ON alumni_events TO nexus_app")
    op.execute("GRANT UPDATE (name, purpose) ON endowment_funds TO nexus_app")
    op.execute("GRANT UPDATE (title, fund_id, goal, starts_on, ends_on, status, updated_at) ON campaigns TO nexus_app")
    op.execute("GRANT UPDATE (refunded_at) ON donations TO nexus_app")
    op.execute("GRANT UPDATE (decision, decided_by_staff_profile_id, decided_at) ON donor_segments TO nexus_app")
    op.execute(
        "GRANT UPDATE (subject, body, decision, decided_by_staff_profile_id, decided_at) ON appeal_drafts TO nexus_app"
    )


def downgrade() -> None:
    op.drop_table("appeal_drafts")
    op.drop_table("donor_segments")
    op.drop_table("donations")
    op.drop_table("campaigns")
    op.drop_table("endowment_funds")
    op.drop_table("alumni_events")
    op.drop_table("alumni")
    op.execute("DROP FUNCTION m70_immutable_donation()")
    op.execute("DROP FUNCTION m70_opaque_ids(text[])")
