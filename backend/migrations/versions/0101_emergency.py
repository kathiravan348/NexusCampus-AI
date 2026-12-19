"""M85 emergency events and append-only safety records."""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import ARRAY

revision: str = "0101_emergency"
down_revision: str | None = "0100_visitors"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None
ID_LENGTH = 128
_TABLES = (
    "emergency_events",
    "emergency_ai_drafts",
    "emergency_broadcasts",
    "muster_entries",
    "reunifications",
    "crisis_log_entries",
)
_APPEND_ONLY = ("muster_entries", "reunifications", "crisis_log_entries")


_UTF16_LENGTH = r"(length({column}) + regexp_count({column}, U&'[\+010000-\+10FFFF]'))"
_WHITESPACE = (
    r"U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005"
    r"\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'"
)


def _label(column: str, limit: int) -> str:
    length = _UTF16_LENGTH.format(column=column)
    return f"{length} BETWEEN 1 AND {limit} AND {column} = btrim({column}, {_WHITESPACE})"


def _ref(table: str, column: str, target: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(
        [column, "tenant_id"],
        [f"{target}.id", f"{target}.tenant_id"],
        name=op.f(f"fk_{table}_{column}_tenant_id_{target}"),
    )


def upgrade() -> None:
    table = "emergency_events"
    op.create_table(
        table,
        sa.Column("id", sa.String(ID_LENGTH), primary_key=True),
        sa.Column("tenant_id", sa.String(ID_LENGTH), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("campus_id", sa.String(ID_LENGTH), nullable=True),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("mode", sa.Text(), nullable=False),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("ended_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("started_by_staff_profile_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        _ref(table, "campus_id", "campuses"),
        _ref(table, "started_by_staff_profile_id", "role_profiles"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_emergency_events_ref_tenant"),
        sa.CheckConstraint(
            "kind IN ('fire','lockdown','shelter','weather','evacuation','medical','other')",
            name=op.f("ck_emergency_events_kind"),
        ),
        sa.CheckConstraint("mode IN ('drill','real')", name=op.f("ck_emergency_events_mode")),
        sa.CheckConstraint("status IN ('active','ended','cancelled')", name=op.f("ck_emergency_events_status")),
        sa.CheckConstraint(_label("title", 200), name=op.f("ck_emergency_events_title")),
        sa.CheckConstraint("(status = 'active') = (ended_at IS NULL)", name=op.f("ck_emergency_events_ended_iff")),
        sa.CheckConstraint("ended_at >= started_at", name=op.f("ck_emergency_events_ended_order")),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_emergency_events_updated_order")),
    )
    op.create_index("ix_emergency_events_tenant_started_at", table, ["tenant_id", "started_at"])

    table = "emergency_ai_drafts"
    op.create_table(
        table,
        sa.Column("id", sa.String(ID_LENGTH), primary_key=True),
        sa.Column("tenant_id", sa.String(ID_LENGTH), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("event_id", sa.String(ID_LENGTH), nullable=True),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("ai_generated", sa.Boolean(), nullable=False),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column("reasons", ARRAY(sa.Text()), nullable=False),
        sa.Column("decision", sa.Text(), nullable=False),
        sa.Column("decided_by_staff_profile_id", sa.String(ID_LENGTH), nullable=True),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        _ref(table, "event_id", "emergency_events"),
        _ref(table, "decided_by_staff_profile_id", "role_profiles"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_emergency_ai_drafts_ref_tenant"),
        sa.CheckConstraint("kind IN ('drill_checklist','broadcast_message')", name=op.f("ck_emergency_ai_drafts_kind")),
        sa.CheckConstraint("ai_generated", name=op.f("ck_emergency_ai_drafts_generated")),
        sa.CheckConstraint(_label("text", 2000), name=op.f("ck_emergency_ai_drafts_text")),
        sa.CheckConstraint(
            "cardinality(reasons) BETWEEN 1 AND 5 AND array_position(reasons, NULL) IS NULL",
            name=op.f("ck_emergency_ai_drafts_reasons"),
        ),
        sa.CheckConstraint(
            "decision IN ('pending','accepted','edited','rejected')",
            name=op.f("ck_emergency_ai_drafts_decision"),
        ),
        sa.CheckConstraint(
            "(decision = 'pending') = (decided_by_staff_profile_id IS NULL)",
            name=op.f("ck_emergency_ai_drafts_decider_iff"),
        ),
        sa.CheckConstraint(
            "(decision = 'pending') = (decided_at IS NULL)",
            name=op.f("ck_emergency_ai_drafts_decided_iff"),
        ),
        sa.CheckConstraint("decided_at >= created_at", name=op.f("ck_emergency_ai_drafts_decided_order")),
    )
    op.create_index("ix_emergency_ai_drafts_tenant_event_id", table, ["tenant_id", "event_id"])

    table = "emergency_broadcasts"
    op.create_table(
        table,
        sa.Column("id", sa.String(ID_LENGTH), primary_key=True),
        sa.Column("tenant_id", sa.String(ID_LENGTH), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("event_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("channels", ARRAY(sa.Text()), nullable=False),
        sa.Column("audiences", ARRAY(sa.Text()), nullable=False),
        sa.Column("message", sa.Text(), nullable=False),
        sa.Column("ai_draft_id", sa.String(ID_LENGTH), nullable=True),
        sa.Column("sent_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("sent_by_staff_profile_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("queued", sa.Integer(), nullable=False),
        sa.Column("delivered", sa.Integer(), nullable=False),
        sa.Column("failed", sa.Integer(), nullable=False),
        _ref(table, "event_id", "emergency_events"),
        _ref(table, "ai_draft_id", "emergency_ai_drafts"),
        _ref(table, "sent_by_staff_profile_id", "role_profiles"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_emergency_broadcasts_ref_tenant"),
        sa.CheckConstraint(
            "cardinality(channels) BETWEEN 1 AND 4 AND channels <@ "
            "ARRAY['push','sms','email','panel'] AND array_position(channels, NULL) IS NULL",
            name=op.f("ck_emergency_broadcasts_channels"),
        ),
        sa.CheckConstraint(
            "cardinality(audiences) BETWEEN 1 AND 4 AND audiences <@ "
            "ARRAY['staff','guardians','learners','visitors'] AND array_position(audiences, NULL) IS "
            "NULL",
            name=op.f("ck_emergency_broadcasts_audiences"),
        ),
        sa.CheckConstraint(_label("message", 500), name=op.f("ck_emergency_broadcasts_message")),
        sa.CheckConstraint(
            "queued >= 0 AND delivered >= 0 AND failed >= 0",
            name=op.f("ck_emergency_broadcasts_counts"),
        ),
    )
    op.create_index("ix_emergency_broadcasts_tenant_event_id", table, ["tenant_id", "event_id"])

    table = "muster_entries"
    op.create_table(
        table,
        sa.Column("id", sa.String(ID_LENGTH), primary_key=True),
        sa.Column("tenant_id", sa.String(ID_LENGTH), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("event_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("person_kind", sa.Text(), nullable=False),
        sa.Column("person_ref_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("assembly_point", sa.Text(), nullable=True),
        sa.Column("at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("client_id", sa.UUID(as_uuid=True), nullable=False),
        sa.Column("device_id", sa.String(ID_LENGTH), nullable=True),
        sa.Column("recorded_by_staff_profile_id", sa.String(ID_LENGTH), nullable=False),
        _ref(table, "event_id", "emergency_events"),
        _ref(table, "recorded_by_staff_profile_id", "role_profiles"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_muster_entries_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_muster_entries_tenant_client_id"),
        sa.CheckConstraint("person_kind IN ('learner','staff','visitor')", name=op.f("ck_muster_entries_person_kind")),
        sa.CheckConstraint(
            "status IN ('safe','missing','injured','off_site','released')",
            name=op.f("ck_muster_entries_status"),
        ),
        sa.CheckConstraint(_label("assembly_point", 60), name=op.f("ck_muster_entries_assembly_point")),
    )
    op.create_index("ix_muster_entries_tenant_event_id", table, ["tenant_id", "event_id"])

    table = "reunifications"
    op.create_table(
        table,
        sa.Column("id", sa.String(ID_LENGTH), primary_key=True),
        sa.Column("tenant_id", sa.String(ID_LENGTH), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("event_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("learner_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("collector_kind", sa.Text(), nullable=False),
        sa.Column("collector_ref_id", sa.String(ID_LENGTH), nullable=True),
        sa.Column("verification", sa.Text(), nullable=False),
        sa.Column("released_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("client_id", sa.UUID(as_uuid=True), nullable=False),
        sa.Column("device_id", sa.String(ID_LENGTH), nullable=True),
        sa.Column("recorded_by_staff_profile_id", sa.String(ID_LENGTH), nullable=False),
        _ref(table, "event_id", "emergency_events"),
        _ref(table, "learner_id", "learners"),
        _ref(table, "recorded_by_staff_profile_id", "role_profiles"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_reunifications_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_reunifications_tenant_client_id"),
        sa.UniqueConstraint("tenant_id", "event_id", "learner_id", name="uq_reunifications_tenant_event_learner"),
        sa.CheckConstraint(
            "collector_kind IN ('guardian','authorised_person','staff','transport')",
            name=op.f("ck_reunifications_collector_kind"),
        ),
        sa.CheckConstraint(
            "(collector_kind IN ('guardian','authorised_person')) = (collector_ref_id IS NOT NULL)",
            name=op.f("ck_reunifications_collector_iff"),
        ),
        sa.CheckConstraint(
            "verification IN ('photo_id','password','known_to_staff','pin')",
            name=op.f("ck_reunifications_verification"),
        ),
    )
    op.create_index("ix_reunifications_tenant_event_id", table, ["tenant_id", "event_id"])

    table = "crisis_log_entries"
    op.create_table(
        table,
        sa.Column("id", sa.String(ID_LENGTH), primary_key=True),
        sa.Column("tenant_id", sa.String(ID_LENGTH), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("event_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column("at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("author_staff_profile_id", sa.String(ID_LENGTH), nullable=False),
        _ref(table, "event_id", "emergency_events"),
        _ref(table, "author_staff_profile_id", "role_profiles"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_crisis_log_entries_ref_tenant"),
        sa.CheckConstraint("kind IN ('decision','update','action')", name=op.f("ck_crisis_log_entries_kind")),
        sa.CheckConstraint("m87_valid_ciphertext(text)", name=op.f("ck_crisis_log_entries_text_sealed")),
    )
    op.create_index("ix_crisis_log_entries_tenant_event_id", table, ["tenant_id", "event_id"])

    for table in _TABLES:
        op.create_index(op.f(f"ix_{table}_tenant_id"), table, ["tenant_id"])
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON {table} "
            "USING (tenant_id = current_setting('app.tenant_id', true)) "
            "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
        )
        op.execute(f"GRANT SELECT ON {table} TO nexus_app")
    op.execute("GRANT INSERT, UPDATE ON emergency_events TO nexus_app")
    op.execute("GRANT INSERT ON emergency_broadcasts, muster_entries, reunifications, crisis_log_entries TO nexus_app")
    op.execute(
        "GRANT UPDATE (decision, text, decided_by_staff_profile_id, decided_at) ON emergency_ai_drafts TO nexus_app"
    )
    op.execute("""
        CREATE FUNCTION m85_append_only() RETURNS trigger
        LANGUAGE plpgsql SET search_path TO pg_catalog AS $$
        BEGIN
            RAISE EXCEPTION 'Emergency record is append-only' USING ERRCODE = 'insufficient_privilege';
        END
        $$
        """)
    for table in _APPEND_ONLY:
        op.execute(
            f"CREATE TRIGGER {table}_append_only BEFORE UPDATE OR DELETE ON {table} "
            "FOR EACH ROW EXECUTE FUNCTION m85_append_only()"
        )
        op.execute(
            f"CREATE TRIGGER {table}_no_truncate BEFORE TRUNCATE ON {table} "
            "FOR EACH STATEMENT EXECUTE FUNCTION m85_append_only()"
        )


def downgrade() -> None:
    for table in reversed(_TABLES):
        op.drop_table(table)
    op.execute("DROP FUNCTION m85_append_only()")
