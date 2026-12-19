"""M53 hostel and append-only roll calls."""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import ARRAY, JSONB

revision: str = "0108_hostel"
down_revision: str | None = "0107_transport"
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
    op.execute(r"""
        CREATE FUNCTION m53_valid_proposals(proposals jsonb) RETURNS boolean
        LANGUAGE sql IMMUTABLE SET search_path TO pg_catalog AS $$
          SELECT CASE WHEN jsonb_typeof(proposals) <> 'array' THEN false ELSE
            jsonb_array_length(proposals) BETWEEN 1 AND 100
            AND NOT EXISTS (
                SELECT FROM jsonb_array_elements(proposals) AS p
                WHERE CASE WHEN jsonb_typeof(p) <> 'object' THEN true ELSE
                NOT (p ?& ARRAY['learnerId', 'roomId', 'bedNumber'])
                OR p - ARRAY['learnerId', 'roomId', 'bedNumber'] <> '{}'::jsonb
                OR jsonb_typeof(p -> 'learnerId') <> 'string'
                OR jsonb_typeof(p -> 'roomId') <> 'string'
                OR length(p ->> 'learnerId') + regexp_count(p ->> 'learnerId', U&'[\+010000-\+10FFFF]')
                    NOT BETWEEN 1 AND 128
                OR length(p ->> 'roomId') + regexp_count(p ->> 'roomId', U&'[\+010000-\+10FFFF]')
                    NOT BETWEEN 1 AND 128
                OR jsonb_typeof(p -> 'bedNumber') <> 'number'
                OR p ->> 'bedNumber' !~ '^([1-9]|1[0-2])([.]0+)?$' END
            )
            AND jsonb_array_length(proposals) = (
                SELECT count(DISTINCT p ->> 'learnerId') FROM jsonb_array_elements(proposals) AS p
            )
            AND jsonb_array_length(proposals) = (
                SELECT count(DISTINCT (p ->> 'roomId', p -> 'bedNumber'))
                FROM jsonb_array_elements(proposals) AS p
            )
          END
        $$
    """)
    op.execute(f"""
        CREATE FUNCTION m53_valid_reasons(reasons text[]) RETURNS boolean
        LANGUAGE sql IMMUTABLE SET search_path TO pg_catalog AS $$
          SELECT array_ndims(reasons) = 1 AND array_lower(reasons, 1) = 1
            AND NOT EXISTS (SELECT FROM unnest(reasons) AS r WHERE r IS NULL OR NOT ({_label("r", 300)}))
        $$
    """)
    op.create_table(
        "hostel_blocks",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("campus_id", sa.String(128), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("gender", sa.Text(), nullable=False),
        sa.Column("active", sa.Boolean(), nullable=False),
        sa.ForeignKeyConstraint(["campus_id", "tenant_id"], ["campuses.id", "campuses.tenant_id"]),
        sa.UniqueConstraint("id", "tenant_id", name="uq_hostel_blocks_ref_tenant"),
        sa.CheckConstraint(_label("name", 200), name=op.f("ck_hostel_blocks_rule_1")),
        sa.CheckConstraint("gender IN ('male','female','mixed')", name=op.f("ck_hostel_blocks_rule_2")),
    )
    op.create_index("ix_hostel_blocks_tenant_campus_id", "hostel_blocks", ["tenant_id", "campus_id"])
    op.create_table(
        "hostel_block_wardens",
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), primary_key=True, nullable=False),
        sa.Column("block_id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("position", sa.Integer(), primary_key=True, nullable=False),
        sa.Column("staff_profile_id", sa.String(128), nullable=False),
        sa.ForeignKeyConstraint(["block_id", "tenant_id"], ["hostel_blocks.id", "hostel_blocks.tenant_id"]),
        sa.ForeignKeyConstraint(["staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]),
        sa.UniqueConstraint(
            "tenant_id", "block_id", "staff_profile_id", name="uq_hostel_block_wardens_block_id_staff_profile_id"
        ),
        sa.CheckConstraint("position BETWEEN 0 AND 4", name=op.f("ck_hostel_block_wardens_rule_1")),
    )
    op.create_index("ix_hostel_block_wardens_tenant_block_id", "hostel_block_wardens", ["tenant_id", "block_id"])
    op.create_table(
        "hostel_rooms",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("block_id", sa.String(128), nullable=False),
        sa.Column("number", sa.Text(), nullable=False),
        sa.Column("floor", sa.Integer(), nullable=False),
        sa.Column("beds", sa.Integer(), nullable=False),
        sa.Column("accessible", sa.Boolean(), nullable=False),
        sa.Column("active", sa.Boolean(), nullable=False),
        sa.ForeignKeyConstraint(["block_id", "tenant_id"], ["hostel_blocks.id", "hostel_blocks.tenant_id"]),
        sa.UniqueConstraint("id", "tenant_id", name="uq_hostel_rooms_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "block_id", "number", name="uq_hostel_rooms_block_id_number"),
        sa.CheckConstraint(_label("number", 20), name=op.f("ck_hostel_rooms_rule_1")),
        sa.CheckConstraint("floor BETWEEN -2 AND 50", name=op.f("ck_hostel_rooms_rule_2")),
        sa.CheckConstraint("beds BETWEEN 1 AND 12", name=op.f("ck_hostel_rooms_rule_3")),
    )
    op.create_index("ix_hostel_rooms_tenant_block_id", "hostel_rooms", ["tenant_id", "block_id"])
    op.create_table(
        "bed_allocations",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("room_id", sa.String(128), nullable=False),
        sa.Column("bed_number", sa.Integer(), nullable=False),
        sa.Column("learner_id", sa.String(128), nullable=False),
        sa.Column("from_date", sa.Date(), nullable=False),
        sa.Column("to_date", sa.Date(), nullable=True),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("ended_reason", sa.Text(), nullable=True),
        sa.Column("allocated_by_staff_profile_id", sa.String(128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["room_id", "tenant_id"], ["hostel_rooms.id", "hostel_rooms.tenant_id"]),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["allocated_by_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_bed_allocations_ref_tenant"),
        sa.CheckConstraint("bed_number BETWEEN 1 AND 12", name=op.f("ck_bed_allocations_rule_1")),
        sa.CheckConstraint("to_date >= from_date", name=op.f("ck_bed_allocations_rule_2")),
        sa.CheckConstraint("status IN ('active','ended')", name=op.f("ck_bed_allocations_rule_3")),
        sa.CheckConstraint("(status = 'ended') = (ended_reason IS NOT NULL)", name=op.f("ck_bed_allocations_rule_4")),
        sa.CheckConstraint(_label("ended_reason", 200), name=op.f("ck_bed_allocations_rule_5")),
    )
    op.create_index("ix_bed_allocations_tenant_room_id", "bed_allocations", ["tenant_id", "room_id"])
    op.create_index("ix_bed_allocations_tenant_learner_id", "bed_allocations", ["tenant_id", "learner_id"])
    op.create_index(
        "uq_bed_allocations_active_learner_id",
        "bed_allocations",
        ["tenant_id", "learner_id"],
        unique=True,
        postgresql_where=sa.text("status = 'active'"),
    )
    op.create_index(
        "uq_bed_allocations_active_room_id_bed_number",
        "bed_allocations",
        ["tenant_id", "room_id", "bed_number"],
        unique=True,
        postgresql_where=sa.text("status = 'active'"),
    )
    op.create_table(
        "roll_calls",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), primary_key=True, nullable=False),
        sa.Column("block_id", sa.String(128), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("taken_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("taken_by_staff_profile_id", sa.String(128), nullable=False),
        sa.Column("client_id", sa.UUID(as_uuid=True), nullable=False),
        sa.Column("device_id", sa.String(128), nullable=True),
        sa.ForeignKeyConstraint(["block_id", "tenant_id"], ["hostel_blocks.id", "hostel_blocks.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["taken_by_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_roll_calls_client_id"),
        sa.CheckConstraint("kind IN ('night','morning','other')", name=op.f("ck_roll_calls_rule_1")),
        sa.CheckConstraint("id = client_id::text", name=op.f("ck_roll_calls_rule_2")),
    )
    op.create_index("ix_roll_calls_tenant_block_id", "roll_calls", ["tenant_id", "block_id"])
    op.create_index("ix_roll_calls_tenant_taken_at", "roll_calls", ["tenant_id", "taken_at"])
    op.create_table(
        "roll_call_marks",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("roll_call_id", sa.String(128), nullable=False),
        sa.Column("learner_id", sa.String(128), nullable=False),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("client_id", sa.UUID(as_uuid=True), nullable=False),
        sa.Column("device_id", sa.String(128), nullable=True),
        sa.ForeignKeyConstraint(["roll_call_id", "tenant_id"], ["roll_calls.id", "roll_calls.tenant_id"]),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.UniqueConstraint("id", "tenant_id", name="uq_roll_call_marks_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_roll_call_marks_client_id"),
        sa.CheckConstraint(
            "status IN ('present','absent','on_leave','sick_bay')", name=op.f("ck_roll_call_marks_rule_1")
        ),
    )
    op.create_index("ix_roll_call_marks_tenant_roll_call_id_at", "roll_call_marks", ["tenant_id", "roll_call_id", "at"])
    op.create_index("ix_roll_call_marks_tenant_learner_id", "roll_call_marks", ["tenant_id", "learner_id"])
    op.create_table(
        "out_passes",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("learner_id", sa.String(128), nullable=False),
        sa.Column("reason", sa.Text(), nullable=False),
        sa.Column("leave_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("return_by", sa.DateTime(timezone=True), nullable=False),
        sa.Column("collector_kind", sa.Text(), nullable=False),
        sa.Column("collector_ref_id", sa.String(128), nullable=True),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("guardian_approved_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("decided_by_staff_profile_id", sa.String(128), nullable=True),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("left_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("returned_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["decided_by_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_out_passes_ref_tenant"),
        sa.CheckConstraint("m87_valid_ciphertext(reason)", name=op.f("ck_out_passes_rule_1")),
        sa.CheckConstraint(
            "return_by > leave_at AND return_by <= leave_at + interval '720 hours'", name=op.f("ck_out_passes_rule_2")
        ),
        sa.CheckConstraint(
            "collector_kind IN ('guardian','authorised_person','staff','transport')", name=op.f("ck_out_passes_rule_3")
        ),
        sa.CheckConstraint(
            "(collector_kind IN ('guardian','authorised_person')) = (collector_ref_id IS NOT NULL)",
            name=op.f("ck_out_passes_rule_4"),
        ),
        sa.CheckConstraint(
            "status IN ('requested','approved','rejected','out','returned','overdue')",
            name=op.f("ck_out_passes_rule_5"),
        ),
        sa.CheckConstraint(
            "(status <> 'requested') = (decided_by_staff_profile_id IS NOT NULL)", name=op.f("ck_out_passes_rule_6")
        ),
        sa.CheckConstraint("(status <> 'requested') = (decided_at IS NOT NULL)", name=op.f("ck_out_passes_rule_7")),
        sa.CheckConstraint(
            "(status IN ('out','returned','overdue')) = (left_at IS NOT NULL)", name=op.f("ck_out_passes_rule_8")
        ),
        sa.CheckConstraint("(status = 'returned') = (returned_at IS NOT NULL)", name=op.f("ck_out_passes_rule_9")),
        sa.CheckConstraint("returned_at >= left_at", name=op.f("ck_out_passes_rule_10")),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_out_passes_rule_11")),
    )
    op.create_index("ix_out_passes_tenant_learner_id", "out_passes", ["tenant_id", "learner_id"])
    op.create_index("ix_out_passes_tenant_leave_at", "out_passes", ["tenant_id", "leave_at"])
    op.create_table(
        "mess_subscriptions",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("learner_id", sa.String(128), nullable=False),
        sa.Column("block_id", sa.String(128), nullable=False),
        sa.Column("services", ARRAY(sa.Text()), nullable=False),
        sa.Column("from_date", sa.Date(), nullable=False),
        sa.Column("to_date", sa.Date(), nullable=False),
        sa.Column("diet_tags", ARRAY(sa.Text()), nullable=False),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.ForeignKeyConstraint(["block_id", "tenant_id"], ["hostel_blocks.id", "hostel_blocks.tenant_id"]),
        sa.UniqueConstraint("id", "tenant_id", name="uq_mess_subscriptions_ref_tenant"),
        sa.CheckConstraint(
            "cardinality(services) BETWEEN 1 AND 4 AND services <@ ARRAY['breakfast','lunch','snack','dinner'] "
            "AND array_ndims(services) = 1 AND array_lower(services, 1) = 1 AND m54_unique_tags(services)",
            name=op.f("ck_mess_subscriptions_rule_1"),
        ),
        sa.CheckConstraint(
            "cardinality(diet_tags) BETWEEN 0 AND 6 AND diet_tags <@ ARRAY['vegetarian','vegan','halal',"
            "'kosher','jain','no_onion_garlic'] AND m54_unique_tags(diet_tags) "
            "AND (cardinality(diet_tags) = 0 OR (array_ndims(diet_tags) = 1 AND array_lower(diet_tags, 1) = 1))",
            name=op.f("ck_mess_subscriptions_rule_2"),
        ),
        sa.CheckConstraint("to_date >= from_date", name=op.f("ck_mess_subscriptions_rule_3")),
    )
    op.create_index("ix_mess_subscriptions_tenant_learner_id", "mess_subscriptions", ["tenant_id", "learner_id"])
    op.create_index("ix_mess_subscriptions_tenant_block_id", "mess_subscriptions", ["tenant_id", "block_id"])
    op.create_table(
        "allocation_suggestions",
        sa.Column("id", sa.String(128), primary_key=True, nullable=False),
        sa.Column("tenant_id", sa.String(128), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("block_id", sa.String(128), nullable=False),
        sa.Column("proposals", JSONB(), nullable=False),
        sa.Column("reasons", ARRAY(sa.Text()), nullable=False),
        sa.Column("decision", sa.Text(), nullable=False),
        sa.Column("decided_by_staff_profile_id", sa.String(128), nullable=True),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["block_id", "tenant_id"], ["hostel_blocks.id", "hostel_blocks.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["decided_by_staff_profile_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_allocation_suggestions_ref_tenant"),
        sa.CheckConstraint(
            "m53_valid_proposals(proposals)",
            name=op.f("ck_allocation_suggestions_rule_1"),
        ),
        sa.CheckConstraint(
            "cardinality(reasons) BETWEEN 1 AND 5 AND m53_valid_reasons(reasons)",
            name=op.f("ck_allocation_suggestions_rule_2"),
        ),
        sa.CheckConstraint(
            "decision IN ('pending','accepted','edited','rejected')", name=op.f("ck_allocation_suggestions_rule_3")
        ),
        sa.CheckConstraint(
            "(decision <> 'pending') = (decided_by_staff_profile_id IS NOT NULL)",
            name=op.f("ck_allocation_suggestions_rule_4"),
        ),
        sa.CheckConstraint(
            "(decision <> 'pending') = (decided_at IS NOT NULL)", name=op.f("ck_allocation_suggestions_rule_5")
        ),
        sa.CheckConstraint("decided_at >= created_at", name=op.f("ck_allocation_suggestions_rule_6")),
    )
    op.create_index("ix_allocation_suggestions_tenant_block_id", "allocation_suggestions", ["tenant_id", "block_id"])
    op.create_index(
        "ix_allocation_suggestions_tenant_created_at", "allocation_suggestions", ["tenant_id", "created_at"]
    )
    for table in (
        "hostel_blocks",
        "hostel_block_wardens",
        "hostel_rooms",
        "bed_allocations",
        "roll_calls",
        "roll_call_marks",
        "out_passes",
        "mess_subscriptions",
        "allocation_suggestions",
    ):
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON {table} USING (tenant_id = current_setting('app.tenant_id', true)) "
            "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
        )
        op.execute(f"GRANT SELECT ON {table} TO nexus_app")
        if table != "allocation_suggestions":
            op.execute(f"GRANT INSERT ON {table} TO nexus_app")
    op.execute("GRANT UPDATE (campus_id, name, gender, active) ON hostel_blocks TO nexus_app")
    op.execute("GRANT UPDATE (block_id, number, floor, beds, accessible, active) ON hostel_rooms TO nexus_app")
    op.execute("GRANT UPDATE (status, ended_reason, to_date) ON bed_allocations TO nexus_app")
    op.execute(
        "GRANT UPDATE (status, guardian_approved_at, decided_by_staff_profile_id, decided_at, updated_at) "
        "ON out_passes TO nexus_app"
    )
    op.execute(
        "GRANT UPDATE (learner_id, block_id, services, from_date, to_date, diet_tags) "
        "ON mess_subscriptions TO nexus_app"
    )
    op.execute(
        "GRANT UPDATE (decision, decided_by_staff_profile_id, decided_at) ON allocation_suggestions TO nexus_app"
    )
    op.execute("GRANT DELETE ON hostel_block_wardens TO nexus_app")
    op.execute("""
        CREATE FUNCTION m53_append_only() RETURNS trigger LANGUAGE plpgsql SET search_path TO pg_catalog AS $$
        BEGIN
            RAISE EXCEPTION 'Record is append-only' USING ERRCODE = 'insufficient_privilege';
        END $$
    """)
    for table in ("roll_calls", "roll_call_marks"):
        op.execute(
            f"CREATE TRIGGER {table}_append_only BEFORE UPDATE OR DELETE ON {table} "
            "FOR EACH ROW EXECUTE FUNCTION m53_append_only()"
        )
        op.execute(
            f"CREATE TRIGGER {table}_no_truncate BEFORE TRUNCATE ON {table} "
            "FOR EACH STATEMENT EXECUTE FUNCTION m53_append_only()"
        )


def downgrade() -> None:
    op.drop_table("allocation_suggestions")
    op.drop_table("mess_subscriptions")
    op.drop_table("out_passes")
    op.drop_table("roll_call_marks")
    op.drop_table("roll_calls")
    op.drop_table("bed_allocations")
    op.drop_table("hostel_rooms")
    op.drop_table("hostel_block_wardens")
    op.drop_table("hostel_blocks")
    op.execute("DROP FUNCTION m53_append_only()")
    op.execute("DROP FUNCTION m53_valid_reasons(text[])")
    op.execute("DROP FUNCTION m53_valid_proposals(jsonb)")
