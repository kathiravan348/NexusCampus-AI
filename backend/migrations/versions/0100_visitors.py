"""M60 visitor passes, append-only gate log (L3) and gate restrictions (NEX-607).

All three tables are tenant-owned with forced RLS and composite tenant foreign keys. `gate_log_entries` is
append-only for every role via BEFORE UPDATE OR DELETE and BEFORE TRUNCATE triggers (D208 rule 3).
`visitor_passes.denied_reason` and `gate_restrictions.note` are sealed under `tenant_data` and checked with
`m87_valid_ciphertext`. `nexus_app` has no DELETE on any table and only column UPDATE (`active_to`) on
`gate_restrictions`.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0100_visitors"
down_revision: str | None = "0099_stage6_access"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

ID_LENGTH = 128
_TABLES = ("visitor_passes", "gate_log_entries", "gate_restrictions")
_UTF16_LENGTH = r"(length({column}) + regexp_count({column}, U&'[\+010000-\+10FFFF]'))"
_WHITESPACE = (
    r"U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005"
    r"\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'"
)


def _label(column: str, limit: int) -> str:
    length = _UTF16_LENGTH.format(column=column)
    return f"{length} BETWEEN 1 AND {limit} AND {column} = btrim({column}, {_WHITESPACE})"


def _check(table: str, name: str, condition: str) -> sa.CheckConstraint:
    return sa.CheckConstraint(condition, name=op.f(f"ck_{table}_{name}"))


def _ref(table: str, column: str, target: str) -> sa.ForeignKeyConstraint:
    name = op.f(f"fk_{table}_{column}_tenant_id_{target}")
    return sa.ForeignKeyConstraint([column, "tenant_id"], [f"{target}.id", f"{target}.tenant_id"], name=name)


def upgrade() -> None:
    table = "visitor_passes"
    op.create_table(
        table,
        sa.Column("id", sa.String(ID_LENGTH), primary_key=True),
        sa.Column("tenant_id", sa.String(ID_LENGTH), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("campus_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("visitor_name", sa.String(200), nullable=False),
        sa.Column("visitor_phone", sa.String(20), nullable=True),
        sa.Column("organisation", sa.String(100), nullable=True),
        sa.Column("kind", sa.String(20), nullable=False),
        sa.Column("purpose", sa.String(200), nullable=False),
        sa.Column("host_staff_profile_id", sa.String(ID_LENGTH), nullable=True),
        sa.Column("expected_from", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expected_to", sa.DateTime(timezone=True), nullable=False),
        sa.Column("status", sa.String(20), nullable=False),
        sa.Column("id_document_kind", sa.String(20), nullable=True),
        sa.Column("id_document_last4", sa.String(4), nullable=True),
        sa.Column("badge_number", sa.String(20), nullable=True),
        sa.Column("photo_file_id", sa.String(ID_LENGTH), nullable=True),
        sa.Column("checked_in_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("checked_out_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("denied_reason", sa.Text(), nullable=True),
        sa.Column("created_by_staff_profile_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        _ref(table, "campus_id", "campuses"),
        _ref(table, "host_staff_profile_id", "role_profiles"),
        _ref(table, "created_by_staff_profile_id", "role_profiles"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_visitor_passes_ref_tenant"),
        _check(table, "visitor_name_valid", _label("visitor_name", 200)),
        _check(table, "visitor_phone_valid", r"visitor_phone IS NULL OR visitor_phone ~ '^\+[1-9][0-9]{6,14}$'"),
        _check(table, "organisation_valid", f"organisation IS NULL OR {_label('organisation', 100)}"),
        _check(
            table,
            "kind_valid",
            "kind IN ('guest', 'guardian_visit', 'contractor', 'delivery', 'interviewee', 'official', 'other')",
        ),
        _check(table, "purpose_valid", _label("purpose", 200)),
        _check(
            table,
            "expected_window_valid",
            "expected_to > expected_from AND expected_to <= expected_from + interval '7 days'",
        ),
        _check(
            table,
            "status_valid",
            "status IN ('pre_registered', 'checked_in', 'checked_out', 'cancelled', 'denied')",
        ),
        _check(
            table,
            "id_document_kind_valid",
            "id_document_kind IS NULL OR id_document_kind IN ('national_id', 'passport', 'driving_licence', 'other')",
        ),
        _check(
            table,
            "id_document_last4_valid",
            "id_document_last4 IS NULL OR id_document_last4 ~ '^[A-Za-z0-9]{4}$'",
        ),
        _check(table, "id_document_pair", "(id_document_kind IS NULL) = (id_document_last4 IS NULL)"),
        _check(table, "badge_number_valid", f"badge_number IS NULL OR {_label('badge_number', 20)}"),
        _check(
            table,
            "photo_file_id_valid",
            "photo_file_id IS NULL OR photo_file_id ~ '^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,127}$'",
        ),
        _check(table, "checked_in_iff", "(status IN ('checked_in', 'checked_out')) = (checked_in_at IS NOT NULL)"),
        _check(table, "checked_out_iff", "(status = 'checked_out') = (checked_out_at IS NOT NULL)"),
        _check(
            table,
            "checked_out_order",
            "checked_in_at IS NULL OR checked_out_at IS NULL OR checked_out_at >= checked_in_at",
        ),
        _check(table, "denied_reason_iff", "(status = 'denied') = (denied_reason IS NOT NULL)"),
        _check(table, "denied_reason_sealed", "denied_reason IS NULL OR m87_valid_ciphertext(denied_reason)"),
        _check(table, "updated_at_valid", "updated_at >= created_at"),
    )
    op.create_index("ix_visitor_passes_tenant_expected_from", table, ["tenant_id", "expected_from"])

    table = "gate_log_entries"
    op.create_table(
        table,
        sa.Column("id", sa.String(ID_LENGTH), primary_key=True),
        sa.Column("tenant_id", sa.String(ID_LENGTH), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("campus_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("gate_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("direction", sa.String(8), nullable=False),
        sa.Column("subject_kind", sa.String(16), nullable=False),
        sa.Column("subject_ref_id", sa.String(ID_LENGTH), nullable=True),
        sa.Column("vehicle_plate", sa.String(15), nullable=True),
        sa.Column("method", sa.String(16), nullable=False),
        sa.Column("corrects_entry_id", sa.String(ID_LENGTH), nullable=True),
        sa.Column("client_id", sa.UUID(as_uuid=True), nullable=False),
        sa.Column("device_id", sa.String(ID_LENGTH), nullable=True),
        sa.Column("recorded_by_staff_profile_id", sa.String(ID_LENGTH), nullable=False),
        _ref(table, "campus_id", "campuses"),
        _ref(table, "corrects_entry_id", "gate_log_entries"),
        _ref(table, "recorded_by_staff_profile_id", "role_profiles"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_gate_log_entries_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_gate_log_entries_tenant_client_id"),
        sa.UniqueConstraint("tenant_id", "corrects_entry_id", name="uq_gate_log_entries_tenant_corrects"),
        _check(table, "gate_id_valid", "length(gate_id) BETWEEN 1 AND 128"),
        _check(table, "direction_valid", "direction IN ('in', 'out')"),
        _check(table, "subject_kind_valid", "subject_kind IN ('visitor', 'staff', 'learner', 'vehicle')"),
        _check(table, "subject_ref_iff", "(subject_kind = 'vehicle') = (subject_ref_id IS NULL)"),
        _check(table, "subject_ref_id_valid", "subject_ref_id IS NULL OR length(subject_ref_id) BETWEEN 1 AND 128"),
        _check(table, "vehicle_plate_iff", "(subject_kind = 'vehicle') = (vehicle_plate IS NOT NULL)"),
        _check(
            table,
            "vehicle_plate_valid",
            "vehicle_plate IS NULL OR vehicle_plate ~ '^[A-Z0-9][A-Z0-9 -]{1,14}$'",
        ),
        _check(table, "method_valid", "method IN ('badge', 'card', 'qr', 'manual')"),
        _check(table, "no_self_correction", "corrects_entry_id IS NULL OR corrects_entry_id <> id"),
        _check(table, "device_id_valid", "device_id IS NULL OR length(device_id) BETWEEN 1 AND 128"),
    )
    op.create_index("ix_gate_log_entries_tenant_at", table, ["tenant_id", "at"])

    table = "gate_restrictions"
    op.create_table(
        table,
        sa.Column("id", sa.String(ID_LENGTH), primary_key=True),
        sa.Column("tenant_id", sa.String(ID_LENGTH), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("kind", sa.String(20), nullable=False),
        sa.Column("subject_name", sa.String(200), nullable=False),
        sa.Column("learner_id", sa.String(ID_LENGTH), nullable=True),
        sa.Column("note", sa.Text(), nullable=False),
        sa.Column("active_from", sa.Date(), nullable=False),
        sa.Column("active_to", sa.Date(), nullable=True),
        sa.Column("created_by_staff_profile_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        _ref(table, "learner_id", "learners"),
        _ref(table, "created_by_staff_profile_id", "role_profiles"),
        _check(table, "kind_valid", "kind IN ('deny_entry', 'custody_limit', 'pickup_blocked')"),
        _check(table, "subject_name_valid", _label("subject_name", 200)),
        _check(table, "learner_id_iff", "(kind = 'deny_entry') = (learner_id IS NULL)"),
        _check(table, "note_sealed", "m87_valid_ciphertext(note)"),
        _check(table, "active_range_valid", "active_to IS NULL OR active_to >= active_from"),
    )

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

    op.execute("GRANT INSERT, UPDATE ON visitor_passes TO nexus_app")
    op.execute("GRANT INSERT ON gate_log_entries TO nexus_app")
    op.execute("GRANT INSERT ON gate_restrictions TO nexus_app")
    op.execute("GRANT UPDATE (active_to) ON gate_restrictions TO nexus_app")

    op.execute("""
        CREATE FUNCTION m60_gate_log_entries_append_only() RETURNS trigger
        LANGUAGE plpgsql SET search_path TO pg_catalog
        AS $$
        BEGIN
            RAISE EXCEPTION 'gate_log_entries is append-only (% refused)', TG_OP
                USING ERRCODE = 'insufficient_privilege';
        END
        $$
        """)
    op.execute(
        "CREATE TRIGGER gate_log_entries_append_only BEFORE UPDATE OR DELETE ON gate_log_entries "
        "FOR EACH ROW EXECUTE FUNCTION m60_gate_log_entries_append_only()"
    )
    op.execute(
        "CREATE TRIGGER gate_log_entries_no_truncate BEFORE TRUNCATE ON gate_log_entries "
        "FOR EACH STATEMENT EXECUTE FUNCTION m60_gate_log_entries_append_only()"
    )


def downgrade() -> None:
    for table in reversed(_TABLES):
        op.drop_table(table)
    op.execute("DROP FUNCTION m60_gate_log_entries_append_only()")
