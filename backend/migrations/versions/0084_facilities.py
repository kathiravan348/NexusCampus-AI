"""M59 facility bookings, maintenance tickets, plans and triages (NEX-448)."""

import sqlalchemy as sa
from alembic import op

revision = "0084_facilities"
down_revision = "0083_procurement_orders"
branch_labels = None
depends_on = None

TABLES = (
    "facility_bookings",
    "maintenance_tickets",
    "maintenance_plans",
    "maintenance_ai_triages",
)
_WHITESPACE = (
    r"U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005"
    r"\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'"
)


def _ref(table: str, column: str, target: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(
        [column, "tenant_id"],
        [f"{target}.id", f"{target}.tenant_id"],
        name=op.f(f"fk_{table}_{column}_tenant_id_{target}"),
    )


def _tenant_ref(table: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f(f"fk_{table}_tenant_id_tenants"))


def _check(table: str, name: str, rule: str) -> sa.CheckConstraint:
    return sa.CheckConstraint(rule, name=op.f(f"ck_{table}_{name}"))


def _trimmed(table: str, column: str) -> sa.CheckConstraint:
    return sa.CheckConstraint(
        f"{column} <> '' AND {column} = btrim({column}, {_WHITESPACE})",
        name=op.f(f"ck_{table}_{column}_valid"),
    )


def upgrade() -> None:
    op.execute("""
        CREATE FUNCTION m59_ticket_location_ok(
            tenant text, institution text, room text, asset text
        ) RETURNS boolean
        LANGUAGE sql STABLE SECURITY INVOKER
        SET search_path TO pg_catalog
        AS $$
            SELECT (
                room IS NULL OR EXISTS (
                    SELECT 1 FROM public.rooms AS r
                    WHERE r.id = room AND r.tenant_id = tenant AND r.institution_id = institution
                )
            ) AND (
                asset IS NULL OR EXISTS (
                    SELECT 1 FROM public.assets AS a
                    WHERE a.id = asset AND a.tenant_id = tenant AND a.institution_id = institution
                )
            )
        $$
        """)
    op.execute("""
        CREATE FUNCTION m59_photo_ids_ok(ids text[]) RETURNS boolean
        LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
        SET search_path TO pg_catalog
        AS $$
            SELECT cardinality(ids) = 0 OR (
                array_ndims(ids) = 1 AND array_lower(ids, 1) = 1 AND cardinality(ids) <= 5
                AND (SELECT count(DISTINCT id) = cardinality(ids) FROM unnest(ids) AS id)
                AND NOT EXISTS (SELECT 1 FROM unnest(ids) AS id WHERE length(id) NOT BETWEEN 1 AND 128)
            )
        $$
        """)
    op.execute(f"""
        CREATE FUNCTION m59_reasons_ok(reasons text[]) RETURNS boolean
        LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
        SET search_path TO pg_catalog
        AS $$
            SELECT array_ndims(reasons) = 1 AND array_lower(reasons, 1) = 1
                AND cardinality(reasons) BETWEEN 1 AND 5
                AND NOT EXISTS (
                    SELECT 1 FROM unnest(reasons) AS reason
                    WHERE reason IS NULL OR length(reason) NOT BETWEEN 1 AND 300
                        OR reason <> btrim(reason, {_WHITESPACE})
                )
        $$
        """)
    table = "facility_bookings"
    op.create_table(
        table,
        sa.Column("room_id", sa.String(length=128), nullable=False),
        sa.Column("booked_by_person_id", sa.String(length=128), nullable=False),
        sa.Column("purpose", sa.String(length=200), nullable=False),
        sa.Column("starts_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("ends_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("attendees", sa.Integer(), nullable=True),
        sa.Column("status", sa.String(length=9), nullable=False),
        sa.Column("decided_by_staff_profile_id", sa.String(length=128), nullable=True),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("rejection_note", sa.String(length=300), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        _check(table, "decided_at_present", "(decided_at IS NOT NULL) = (status IN ('confirmed', 'rejected'))"),
        _check(
            table,
            "decided_by_staff_profile_id_present",
            "(decided_by_staff_profile_id IS NOT NULL) = (status IN ('confirmed', 'rejected'))",
        ),
        _check(table, "rejection_note_present", "(rejection_note IS NOT NULL) = (status = 'rejected')"),
        _check(table, "interval_valid", "ends_at > starts_at AND ends_at - starts_at <= interval '14 days'"),
        _trimmed(table, "purpose"),
        _trimmed(table, "rejection_note"),
        _check(table, "status_valid", "status IN ('requested', 'confirmed', 'rejected', 'cancelled')"),
        _check(table, "attendees_valid", "attendees BETWEEN 1 AND 5000"),
        _check(table, "updated_at_valid", "updated_at >= created_at"),
        _ref(table, "booked_by_person_id", "people"),
        _ref(table, "decided_by_staff_profile_id", "role_profiles"),
        _ref(table, "room_id", "rooms"),
        _tenant_ref(table),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_facility_bookings")),
    )
    op.create_index(
        "ix_facility_bookings_booker", "facility_bookings", ["tenant_id", "booked_by_person_id", "id"], unique=False
    )
    table = "maintenance_tickets"
    op.create_table(
        table,
        sa.Column("client_id", sa.Uuid(), nullable=False),
        sa.Column("institution_id", sa.String(length=128), nullable=False),
        sa.Column("room_id", sa.String(length=128), nullable=True),
        sa.Column("asset_id", sa.String(length=128), nullable=True),
        sa.Column("location_text", sa.String(length=200), nullable=True),
        sa.Column("category", sa.String(length=10), nullable=False),
        sa.Column("priority", sa.String(length=6), nullable=False),
        sa.Column("description", sa.String(length=2000), nullable=False),
        sa.Column("photo_file_ids", sa.ARRAY(sa.Text()), nullable=False),
        sa.Column("reported_by_person_id", sa.String(length=128), nullable=False),
        sa.Column("reported_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("status", sa.String(length=11), nullable=False),
        sa.Column("assigned_to_staff_profile_id", sa.String(length=128), nullable=True),
        sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("resolution_note", sa.String(length=500), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        _check(table, "resolution_note_present", "(resolution_note IS NOT NULL) = (status IN ('resolved', 'closed'))"),
        _check(table, "resolved_at_present", "(resolved_at IS NOT NULL) = (status IN ('resolved', 'closed'))"),
        _check(
            table,
            "assignee_present",
            "status NOT IN ('assigned', 'in_progress', 'resolved', 'closed') "
            "OR assigned_to_staff_profile_id IS NOT NULL",
        ),
        _check(
            table,
            "category_valid",
            "category IN ('electrical', 'plumbing', 'carpentry', 'it', 'cleaning', 'hvac', 'civil', 'other')",
        ),
        _trimmed(table, "description"),
        _trimmed(table, "location_text"),
        _check(table, "priority_valid", "priority IN ('low', 'normal', 'high', 'urgent')"),
        _trimmed(table, "resolution_note"),
        _check(table, "status_valid", "status IN ('open', 'assigned', 'in_progress', 'on_hold', 'resolved', 'closed')"),
        _check(table, "reported_at_valid", "created_at >= reported_at"),
        _check(table, "photos_valid", "m59_photo_ids_ok(photo_file_ids)"),
        _check(
            table, "location_institution_valid", "m59_ticket_location_ok(tenant_id, institution_id, room_id, asset_id)"
        ),
        _check(table, "location_present", "num_nonnulls(room_id, asset_id, location_text) >= 1"),
        _check(table, "resolved_at_valid", "resolved_at >= reported_at"),
        _check(table, "updated_at_valid", "updated_at >= created_at"),
        _ref(table, "asset_id", "assets"),
        _ref(table, "assigned_to_staff_profile_id", "role_profiles"),
        _ref(table, "institution_id", "institutions"),
        _ref(table, "reported_by_person_id", "people"),
        _ref(table, "room_id", "rooms"),
        _tenant_ref(table),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_maintenance_tickets")),
        sa.UniqueConstraint("id", "tenant_id", name="uq_maintenance_tickets_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_maintenance_tickets_tenant_client"),
    )
    op.create_index(
        "ix_maintenance_tickets_reporter",
        "maintenance_tickets",
        ["tenant_id", "reported_by_person_id", "id"],
        unique=False,
    )
    table = "maintenance_plans"
    op.create_table(
        table,
        sa.Column("asset_id", sa.String(length=128), nullable=True),
        sa.Column("room_id", sa.String(length=128), nullable=True),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("every_days", sa.Integer(), nullable=False),
        sa.Column("next_due_on", sa.Date(), nullable=False),
        sa.Column("last_done_on", sa.Date(), nullable=True),
        sa.Column("assigned_to_staff_profile_id", sa.String(length=128), nullable=True),
        sa.Column("active", sa.Boolean(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        _trimmed(table, "title"),
        _check(table, "cadence_valid", "every_days BETWEEN 1 AND 1095"),
        _check(table, "due_on_valid", "last_done_on <= next_due_on"),
        _check(table, "target_valid", "num_nonnulls(asset_id, room_id) = 1"),
        _check(table, "updated_at_valid", "updated_at >= created_at"),
        _ref(table, "asset_id", "assets"),
        _ref(table, "assigned_to_staff_profile_id", "role_profiles"),
        _ref(table, "room_id", "rooms"),
        _tenant_ref(table),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_maintenance_plans")),
    )
    table = "maintenance_ai_triages"
    op.create_table(
        table,
        sa.Column("ticket_id", sa.String(length=128), nullable=False),
        sa.Column("ai_generated", sa.Boolean(), nullable=False),
        sa.Column("suggested_category", sa.String(length=10), nullable=False),
        sa.Column("suggested_priority", sa.String(length=6), nullable=False),
        sa.Column("reasons", sa.ARRAY(sa.Text()), nullable=False),
        sa.Column("decision", sa.String(length=8), nullable=False),
        sa.Column("final_category", sa.String(length=10), nullable=True),
        sa.Column("final_priority", sa.String(length=6), nullable=True),
        sa.Column("decided_by_staff_profile_id", sa.String(length=128), nullable=True),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        _check(table, "decided_at_present", "(decided_at IS NOT NULL) = (decision <> 'pending')"),
        _check(
            table,
            "decided_by_staff_profile_id_present",
            "(decided_by_staff_profile_id IS NOT NULL) = (decision <> 'pending')",
        ),
        _check(table, "final_category_present", "(final_category IS NOT NULL) = (decision = 'edited')"),
        _check(table, "final_priority_present", "(final_priority IS NOT NULL) = (decision = 'edited')"),
        _check(table, "decision_valid", "decision IN ('pending', 'accepted', 'edited', 'rejected')"),
        _check(
            table,
            "final_category_valid",
            "final_category IN ('electrical', 'plumbing', 'carpentry', 'it', 'cleaning', 'hvac', 'civil', 'other')",
        ),
        _check(table, "final_priority_valid", "final_priority IN ('low', 'normal', 'high', 'urgent')"),
        _check(
            table,
            "suggested_category_valid",
            "suggested_category IN ('electrical', 'plumbing', 'carpentry', 'it', 'cleaning', 'hvac', 'civil', 'other')",
        ),
        _check(table, "suggested_priority_valid", "suggested_priority IN ('low', 'normal', 'high', 'urgent')"),
        _check(table, "generated_valid", "ai_generated"),
        _check(table, "decided_at_valid", "decided_at >= created_at"),
        _check(table, "reasons_valid", "m59_reasons_ok(reasons)"),
        _ref(table, "decided_by_staff_profile_id", "role_profiles"),
        sa.ForeignKeyConstraint(
            ["tenant_id"], ["tenants.id"], name=op.f("fk_maintenance_ai_triages_tenant_id_tenants")
        ),
        _ref(table, "ticket_id", "maintenance_tickets"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_maintenance_ai_triages")),
    )
    op.create_index(
        "ix_maintenance_ai_triages_ticket", "maintenance_ai_triages", ["tenant_id", "ticket_id", "id"], unique=False
    )
    for table in TABLES:
        op.create_index(op.f(f"ix_{table}_tenant_id"), table, ["tenant_id"])
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON {table} "
            "USING (tenant_id = current_setting('app.tenant_id', true)) "
            "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
        )
        op.execute(f"GRANT SELECT ON {table} TO nexus_app")
    op.execute("GRANT INSERT, UPDATE ON facility_bookings, maintenance_tickets TO nexus_app")
    op.execute("GRANT UPDATE ON maintenance_ai_triages TO nexus_app")


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_table(table)
    op.execute("DROP FUNCTION m59_reasons_ok(text[])")
    op.execute("DROP FUNCTION m59_photo_ids_ok(text[])")
    op.execute("DROP FUNCTION m59_ticket_location_ok(text, text, text, text)")
