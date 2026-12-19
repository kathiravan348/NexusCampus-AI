"""M64 activities and append-only house points."""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import ARRAY, JSONB

revision: str = "0109_activities"
down_revision: str | None = "0108_hostel"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_UTF16_LENGTH = r"(length({column}) + regexp_count({column}, U&'[\+010000-\+10FFFF]'))"
_WHITESPACE = (
    r"U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005"
    r"\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'"
)


def _label(column: str, limit: int) -> str:
    length = _UTF16_LENGTH.format(column=column)
    return f"{length} BETWEEN 1 AND {limit} AND {column} = btrim({column}, {_WHITESPACE})"


def upgrade() -> None:
    op.create_table(
        "campus_events",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("campus_id", sa.String(128), nullable=True),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("starts_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("ends_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("venue", sa.Text(), nullable=False),
        sa.Column("audiences", ARRAY(sa.Text()), nullable=False),
        sa.Column("capacity", sa.Integer(), nullable=True),
        sa.Column("ticket_price", sa.BigInteger(), nullable=True),
        sa.Column("currency", sa.Text(), nullable=True),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("created_by_staff_profile_id", sa.String(128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["campus_id", "tenant_id"], ["campuses.id", "campuses.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["created_by_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_campus_events_ref_tenant"),
        sa.CheckConstraint(_label("title", 200), name=op.f("ck_campus_events_rule_1")),
        sa.CheckConstraint(
            "kind IN ('academic','cultural','sports','community','open_day','other')",
            name=op.f("ck_campus_events_rule_2"),
        ),
        sa.CheckConstraint("ends_at > starts_at", name=op.f("ck_campus_events_rule_3")),
        sa.CheckConstraint(_label("venue", 100), name=op.f("ck_campus_events_rule_4")),
        sa.CheckConstraint(
            "cardinality(audiences) BETWEEN 1 AND 5 AND audiences <@ "
            "ARRAY['learners','staff','guardians','alumni','public'] AND array_ndims(audiences) = 1 "
            "AND array_lower(audiences, 1) = 1 AND m54_unique_tags(audiences)",
            name=op.f("ck_campus_events_rule_5"),
        ),
        sa.CheckConstraint("capacity BETWEEN 1 AND 100000", name=op.f("ck_campus_events_rule_6")),
        sa.CheckConstraint("ticket_price BETWEEN 0 AND 9007199254740991", name=op.f("ck_campus_events_rule_7")),
        sa.CheckConstraint("currency COLLATE \"C\" ~ '^[A-Z]{3}$'", name=op.f("ck_campus_events_rule_8")),
        sa.CheckConstraint("(ticket_price IS NULL) = (currency IS NULL)", name=op.f("ck_campus_events_rule_9")),
        sa.CheckConstraint(
            "status IN ('draft','published','cancelled','completed')", name=op.f("ck_campus_events_rule_10")
        ),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_campus_events_rule_11")),
    )
    op.create_index("ix_campus_events_tenant_starts_at", "campus_events", ["tenant_id", "starts_at"])
    op.create_table(
        "clubs",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("category", sa.Text(), nullable=False),
        sa.Column("meeting_pattern", sa.Text(), nullable=True),
        sa.Column("max_members", sa.Integer(), nullable=True),
        sa.Column("active", sa.Boolean(), nullable=False),
        sa.UniqueConstraint("id", "tenant_id", name="uq_clubs_ref_tenant"),
        sa.CheckConstraint(_label("name", 200), name=op.f("ck_clubs_rule_1")),
        sa.CheckConstraint(_label("category", 40), name=op.f("ck_clubs_rule_2")),
        sa.CheckConstraint(_label("meeting_pattern", 100), name=op.f("ck_clubs_rule_3")),
        sa.CheckConstraint("max_members BETWEEN 1 AND 500", name=op.f("ck_clubs_rule_4")),
    )
    op.create_index("ix_clubs_tenant_name", "clubs", ["tenant_id", "name"])
    op.create_table(
        "club_leaders",
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), primary_key=True, nullable=False),
        sa.Column("club_id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("position", sa.Integer(), primary_key=True, nullable=False),
        sa.Column("staff_profile_id", sa.String(128), nullable=False),
        sa.ForeignKeyConstraint(["club_id", "tenant_id"], ["clubs.id", "clubs.tenant_id"]),
        sa.ForeignKeyConstraint(["staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]),
        sa.UniqueConstraint("tenant_id", "club_id", "staff_profile_id", name="uq_club_leaders_staff"),
        sa.CheckConstraint("position BETWEEN 0 AND 4", name=op.f("ck_club_leaders_rule_1")),
    )
    op.create_index("ix_club_leaders_tenant_club_id", "club_leaders", ["tenant_id", "club_id"])
    op.create_table(
        "club_memberships",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("club_id", sa.String(128), nullable=False),
        sa.Column("learner_id", sa.String(128), nullable=False),
        sa.Column("role", sa.Text(), nullable=False),
        sa.Column("joined_on", sa.Date(), nullable=False),
        sa.Column("left_on", sa.Date(), nullable=True),
        sa.ForeignKeyConstraint(["club_id", "tenant_id"], ["clubs.id", "clubs.tenant_id"]),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.UniqueConstraint("id", "tenant_id", name="uq_club_memberships_ref_tenant"),
        sa.CheckConstraint("role IN ('member','captain','secretary')", name=op.f("ck_club_memberships_rule_1")),
        sa.CheckConstraint("left_on >= joined_on", name=op.f("ck_club_memberships_rule_2")),
    )
    op.create_index("ix_club_memberships_tenant_club_id", "club_memberships", ["tenant_id", "club_id"])
    op.create_index("ix_club_memberships_tenant_learner_id", "club_memberships", ["tenant_id", "learner_id"])
    op.create_index(
        "uq_club_memberships_open",
        "club_memberships",
        ["tenant_id", "club_id", "learner_id"],
        unique=True,
        postgresql_where=sa.text("left_on IS NULL"),
    )
    op.create_table(
        "event_registrations",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("event_id", sa.String(128), nullable=False),
        sa.Column("attendee_kind", sa.Text(), nullable=False),
        sa.Column("attendee_ref_id", sa.String(128), nullable=True),
        sa.Column("guest_name", sa.Text(), nullable=True),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("ticket_count", sa.Integer(), nullable=False),
        sa.Column("payment", sa.Text(), nullable=False),
        sa.Column("wallet_entry_id", sa.String(128), nullable=True),
        sa.Column("provider_reference", sa.Text(), nullable=True),
        sa.Column("checked_in_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("client_id", sa.UUID(as_uuid=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["event_id", "tenant_id"], ["campus_events.id", "campus_events.tenant_id"]),
        sa.ForeignKeyConstraint(["wallet_entry_id", "tenant_id"], ["wallet_entries.id", "wallet_entries.tenant_id"]),
        sa.UniqueConstraint("id", "tenant_id", name="uq_event_registrations_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "wallet_entry_id", name="uq_event_registrations_wallet_entry"),
        sa.CheckConstraint(
            "attendee_kind IN ('learner','staff','guardian','guest')", name=op.f("ck_event_registrations_rule_1")
        ),
        sa.CheckConstraint(
            "(attendee_kind <> 'guest') = (attendee_ref_id IS NOT NULL)", name=op.f("ck_event_registrations_rule_2")
        ),
        sa.CheckConstraint(
            "(attendee_kind = 'guest') = (guest_name IS NOT NULL)", name=op.f("ck_event_registrations_rule_3")
        ),
        sa.CheckConstraint(_label("guest_name", 200), name=op.f("ck_event_registrations_rule_4")),
        sa.CheckConstraint(
            "status IN ('registered','waitlisted','cancelled','attended','no_show')",
            name=op.f("ck_event_registrations_rule_5"),
        ),
        sa.CheckConstraint("ticket_count BETWEEN 1 AND 10", name=op.f("ck_event_registrations_rule_6")),
        sa.CheckConstraint("payment IN ('free','wallet','online')", name=op.f("ck_event_registrations_rule_7")),
        sa.CheckConstraint(
            "(payment = 'wallet') = (wallet_entry_id IS NOT NULL)", name=op.f("ck_event_registrations_rule_8")
        ),
        sa.CheckConstraint(
            "(payment = 'online') = (provider_reference IS NOT NULL)", name=op.f("ck_event_registrations_rule_9")
        ),
        sa.CheckConstraint(_label("provider_reference", 100), name=op.f("ck_event_registrations_rule_10")),
        sa.CheckConstraint(
            "(status = 'attended') = (checked_in_at IS NOT NULL)", name=op.f("ck_event_registrations_rule_11")
        ),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_event_registrations_rule_12")),
    )
    op.create_index("ix_event_registrations_tenant_event_id", "event_registrations", ["tenant_id", "event_id"])
    op.create_index("ix_event_registrations_tenant_created_at", "event_registrations", ["tenant_id", "created_at"])
    op.create_table(
        "houses",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("colour", sa.Text(), nullable=False),
        sa.Column("active", sa.Boolean(), nullable=False),
        sa.UniqueConstraint("id", "tenant_id", name="uq_houses_ref_tenant"),
        sa.CheckConstraint(_label("name", 40), name=op.f("ck_houses_rule_1")),
        sa.CheckConstraint("colour COLLATE \"C\" ~ '^#[0-9A-F]{6}$'", name=op.f("ck_houses_rule_2")),
    )
    op.create_index("ix_houses_tenant_name", "houses", ["tenant_id", "name"])
    op.create_table(
        "house_points",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("house_id", sa.String(128), nullable=False),
        sa.Column("points", sa.Integer(), nullable=False),
        sa.Column("reason", sa.Text(), nullable=False),
        sa.Column("learner_id", sa.String(128), nullable=True),
        sa.Column("event_id", sa.String(128), nullable=True),
        sa.Column("awarded_by_staff_profile_id", sa.String(128), nullable=False),
        sa.Column("at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["house_id", "tenant_id"], ["houses.id", "houses.tenant_id"]),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.ForeignKeyConstraint(["event_id", "tenant_id"], ["campus_events.id", "campus_events.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["awarded_by_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_house_points_ref_tenant"),
        sa.CheckConstraint("points BETWEEN -500 AND 500 AND points <> 0", name=op.f("ck_house_points_rule_1")),
        sa.CheckConstraint("m87_valid_ciphertext(reason)", name=op.f("ck_house_points_rule_2")),
    )
    op.create_index("ix_house_points_tenant_at", "house_points", ["tenant_id", "at"])
    op.create_index("ix_house_points_tenant_house_id", "house_points", ["tenant_id", "house_id"])
    op.create_table(
        "event_plan_drafts",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("event_id", sa.String(128), nullable=True),
        sa.Column("sections", JSONB(), nullable=False),
        sa.Column("reasons", ARRAY(sa.Text()), nullable=False),
        sa.Column("decision", sa.Text(), nullable=False),
        sa.Column("decided_by_staff_profile_id", sa.String(128), nullable=True),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["event_id", "tenant_id"], ["campus_events.id", "campus_events.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["decided_by_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_event_plan_drafts_ref_tenant"),
        sa.CheckConstraint(
            "CASE WHEN jsonb_typeof(sections) = 'array' THEN jsonb_array_length(sections) BETWEEN 1 AND 12 "
            "ELSE false END",
            name=op.f("ck_event_plan_drafts_rule_1"),
        ),
        sa.CheckConstraint(
            "cardinality(reasons) BETWEEN 1 AND 5 AND m53_valid_reasons(reasons)",
            name=op.f("ck_event_plan_drafts_rule_2"),
        ),
        sa.CheckConstraint(
            "decision IN ('pending','accepted','edited','rejected')", name=op.f("ck_event_plan_drafts_rule_3")
        ),
        sa.CheckConstraint(
            "(decision <> 'pending') = (decided_by_staff_profile_id IS NOT NULL)",
            name=op.f("ck_event_plan_drafts_rule_4"),
        ),
        sa.CheckConstraint(
            "(decision <> 'pending') = (decided_at IS NOT NULL)", name=op.f("ck_event_plan_drafts_rule_5")
        ),
        sa.CheckConstraint("decided_at >= created_at", name=op.f("ck_event_plan_drafts_rule_6")),
    )
    op.create_index("ix_event_plan_drafts_tenant_created_at", "event_plan_drafts", ["tenant_id", "created_at"])
    for table in (
        "campus_events",
        "clubs",
        "club_leaders",
        "club_memberships",
        "event_registrations",
        "houses",
        "house_points",
        "event_plan_drafts",
    ):
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON {table} USING (tenant_id = current_setting('app.tenant_id', true)) "
            "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
        )
        op.execute(f"GRANT SELECT ON {table} TO nexus_app")
        if table != "event_plan_drafts":
            op.execute(f"GRANT INSERT ON {table} TO nexus_app")
    op.execute(
        "GRANT UPDATE (campus_id, title, kind, starts_at, ends_at, venue, audiences, capacity, "
        "ticket_price, currency, status, updated_at) ON campus_events TO nexus_app"
    )
    op.execute("GRANT UPDATE (name, category, meeting_pattern, max_members, active) ON clubs TO nexus_app")
    op.execute("GRANT UPDATE (left_on) ON club_memberships TO nexus_app")
    op.execute("GRANT UPDATE (status, checked_in_at, client_id, updated_at) ON event_registrations TO nexus_app")
    op.execute(
        "GRANT UPDATE (decision, sections, decided_by_staff_profile_id, decided_at) ON event_plan_drafts TO nexus_app"
    )
    op.execute("GRANT DELETE ON club_leaders TO nexus_app")
    op.execute("""
        CREATE FUNCTION m64_append_only() RETURNS trigger LANGUAGE plpgsql SET search_path TO pg_catalog AS $$
        BEGIN
            RAISE EXCEPTION 'Record is append-only' USING ERRCODE = 'insufficient_privilege';
        END $$
    """)
    op.execute(
        "CREATE TRIGGER house_points_append_only BEFORE UPDATE OR DELETE ON house_points FOR EACH "
        "ROW EXECUTE FUNCTION m64_append_only()"
    )
    op.execute(
        "CREATE TRIGGER house_points_no_truncate BEFORE TRUNCATE ON house_points FOR EACH STATEMENT "
        "EXECUTE FUNCTION m64_append_only()"
    )


def downgrade() -> None:
    op.drop_table("event_plan_drafts")
    op.drop_table("house_points")
    op.drop_table("houses")
    op.drop_table("event_registrations")
    op.drop_table("club_memberships")
    op.drop_table("club_leaders")
    op.drop_table("clubs")
    op.drop_table("campus_events")
    op.execute("DROP FUNCTION m64_append_only()")
