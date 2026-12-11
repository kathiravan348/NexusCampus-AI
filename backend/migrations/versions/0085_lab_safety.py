"""M89 read-only laboratory safety records (NEX-449).

Revision ID: 0085_lab_safety
Revises: 0084_facilities
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0085_lab_safety"
down_revision: str | None = "0084_facilities"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLES = ("lab_safety_log_entries", "lab_risk_checks", "equipment_calibrations")

_WHITESPACE = (
    r"U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005"
    r"\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'"
)


def _trimmed(column: str, name: str) -> sa.CheckConstraint:
    return sa.CheckConstraint(f"{column} <> '' AND {column} = btrim({column}, {_WHITESPACE})", name=op.f(name))


def upgrade() -> None:
    op.create_table(
        "lab_safety_log_entries",
        sa.Column("client_id", sa.Uuid(), nullable=False),
        sa.Column("institution_id", sa.String(length=128), nullable=False),
        sa.Column("room_id", sa.String(length=128), nullable=False),
        sa.Column("kind", sa.String(length=17), nullable=False),
        sa.Column("stock_item_id", sa.String(length=128), nullable=True),
        sa.Column("quantity", sa.Double(), nullable=True),
        sa.Column("unit", sa.String(length=4), nullable=True),
        sa.Column("note", sa.String(length=1000), nullable=True),
        sa.Column("logged_by_staff_profile_id", sa.String(length=128), nullable=False),
        sa.Column("occurred_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint(
            "kind IN ('chemical_use', 'chemical_disposal', 'spill', 'incident', 'inspection')",
            name=op.f("ck_lab_safety_log_entries_kind_valid"),
        ),
        sa.CheckConstraint(
            "kind NOT IN ('chemical_use', 'chemical_disposal') OR stock_item_id IS NOT NULL",
            name=op.f("ck_lab_safety_log_entries_chemical_stock_required"),
        ),
        sa.CheckConstraint(
            "kind NOT IN ('spill', 'incident') OR note IS NOT NULL",
            name=op.f("ck_lab_safety_log_entries_incident_note_required"),
        ),
        _trimmed("note", "ck_lab_safety_log_entries_note_valid"),
        sa.CheckConstraint("unit IN ('ml', 'l', 'g', 'kg', 'each')", name=op.f("ck_lab_safety_log_entries_unit_valid")),
        sa.CheckConstraint(
            "(quantity IS NOT NULL) = (stock_item_id IS NOT NULL)",
            name=op.f("ck_lab_safety_log_entries_quantity_present"),
        ),
        sa.CheckConstraint(
            "(unit IS NOT NULL) = (quantity IS NOT NULL)", name=op.f("ck_lab_safety_log_entries_unit_present")
        ),
        sa.CheckConstraint("created_at >= occurred_at", name=op.f("ck_lab_safety_log_entries_occurred_at_valid")),
        sa.CheckConstraint(
            "quantity > 0 AND quantity <= 100000", name=op.f("ck_lab_safety_log_entries_quantity_valid")
        ),
        sa.ForeignKeyConstraint(
            ["institution_id", "tenant_id"],
            ["institutions.id", "institutions.tenant_id"],
            name=op.f("fk_lab_safety_log_entries_institution_id_tenant_id_institutions"),
        ),
        sa.ForeignKeyConstraint(
            ["logged_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
            name=op.f("fk_lab_safety_log_entries_logged_by_staff_profile_id_tenant_id_role_profiles"),
        ),
        sa.ForeignKeyConstraint(
            ["room_id", "tenant_id"],
            ["rooms.id", "rooms.tenant_id"],
            name=op.f("fk_lab_safety_log_entries_room_id_tenant_id_rooms"),
        ),
        sa.ForeignKeyConstraint(
            ["stock_item_id", "tenant_id"],
            ["stock_items.id", "stock_items.tenant_id"],
            name=op.f("fk_lab_safety_log_entries_stock_item_id_tenant_id_stock_items"),
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id"], ["tenants.id"], name=op.f("fk_lab_safety_log_entries_tenant_id_tenants")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_lab_safety_log_entries")),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_lab_safety_log_entries_tenant_client"),
    )
    op.create_index(op.f("ix_lab_safety_log_entries_tenant_id"), "lab_safety_log_entries", ["tenant_id"], unique=False)
    op.create_table(
        "lab_risk_checks",
        sa.Column("room_id", sa.String(length=128), nullable=False),
        sa.Column("session_label", sa.String(length=200), nullable=False),
        sa.Column("items", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("outcome", sa.String(length=7), nullable=False),
        sa.Column("checked_by_staff_profile_id", sa.String(length=128), nullable=False),
        sa.Column("checked_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("block_note", sa.String(length=500), nullable=True),
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint(
            "(block_note IS NOT NULL) = (outcome = 'blocked')", name=op.f("ck_lab_risk_checks_block_note_present")
        ),
        sa.CheckConstraint(
            "CASE WHEN jsonb_typeof(items) = 'array' THEN jsonb_array_length(items) BETWEEN 1 AND 30 ELSE false END",
            name=op.f("ck_lab_risk_checks_items_size_valid"),
        ),
        _trimmed("block_note", "ck_lab_risk_checks_block_note_valid"),
        sa.CheckConstraint("outcome IN ('cleared', 'blocked')", name=op.f("ck_lab_risk_checks_outcome_valid")),
        _trimmed("session_label", "ck_lab_risk_checks_session_label_valid"),
        sa.CheckConstraint(
            "(outcome = 'blocked') = jsonb_path_exists(items, '$[*] ? (@.result == \"fail\")')",
            name=op.f("ck_lab_risk_checks_failed_item_outcome"),
        ),
        sa.CheckConstraint("created_at >= checked_at", name=op.f("ck_lab_risk_checks_checked_at_valid")),
        sa.ForeignKeyConstraint(
            ["checked_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
            name=op.f("fk_lab_risk_checks_checked_by_staff_profile_id_tenant_id_role_profiles"),
        ),
        sa.ForeignKeyConstraint(
            ["room_id", "tenant_id"],
            ["rooms.id", "rooms.tenant_id"],
            name=op.f("fk_lab_risk_checks_room_id_tenant_id_rooms"),
        ),
        sa.ForeignKeyConstraint(["tenant_id"], ["tenants.id"], name=op.f("fk_lab_risk_checks_tenant_id_tenants")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_lab_risk_checks")),
    )
    op.create_index("ix_lab_risk_checks_room", "lab_risk_checks", ["tenant_id", "room_id", "id"], unique=False)
    op.create_index(op.f("ix_lab_risk_checks_tenant_id"), "lab_risk_checks", ["tenant_id"], unique=False)
    op.create_table(
        "equipment_calibrations",
        sa.Column("asset_id", sa.String(length=128), nullable=False),
        sa.Column("kind", sa.String(length=23), nullable=False),
        sa.Column("performed_on", sa.Date(), nullable=False),
        sa.Column("valid_until", sa.Date(), nullable=True),
        sa.Column("result", sa.String(length=8), nullable=False),
        sa.Column("performed_by", sa.String(length=200), nullable=False),
        sa.Column("certificate_file_id", sa.String(length=128), nullable=True),
        sa.Column("note", sa.String(length=500), nullable=True),
        sa.Column("recorded_by_staff_profile_id", sa.String(length=128), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("id", sa.String(length=128), nullable=False),
        sa.Column("tenant_id", sa.String(length=128), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.CheckConstraint(
            "certificate_file_id <> '' AND certificate_file_id !~ '[/@:\\\\]'",
            name=op.f("ck_equipment_calibrations_certificate_file_id_valid"),
        ),
        sa.CheckConstraint(
            "kind IN ('calibration', 'maintenance_certificate', 'safety_test')",
            name=op.f("ck_equipment_calibrations_kind_valid"),
        ),
        _trimmed("note", "ck_equipment_calibrations_note_valid"),
        _trimmed("performed_by", "ck_equipment_calibrations_performed_by_valid"),
        sa.CheckConstraint(
            "result <> 'fail' OR note IS NOT NULL", name=op.f("ck_equipment_calibrations_failure_note_required")
        ),
        sa.CheckConstraint(
            "result IN ('pass', 'fail', 'adjusted')", name=op.f("ck_equipment_calibrations_result_valid")
        ),
        sa.CheckConstraint("updated_at >= created_at", name=op.f("ck_equipment_calibrations_updated_at_valid")),
        sa.CheckConstraint("valid_until > performed_on", name=op.f("ck_equipment_calibrations_valid_until_valid")),
        sa.ForeignKeyConstraint(
            ["asset_id", "tenant_id"],
            ["assets.id", "assets.tenant_id"],
            name=op.f("fk_equipment_calibrations_asset_id_tenant_id_assets"),
        ),
        sa.ForeignKeyConstraint(
            ["recorded_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
            name=op.f("fk_equipment_calibrations_recorded_by_staff_profile_id_tenant_id_role_profiles"),
        ),
        sa.ForeignKeyConstraint(
            ["tenant_id"], ["tenants.id"], name=op.f("fk_equipment_calibrations_tenant_id_tenants")
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_equipment_calibrations")),
    )
    op.create_index(
        "ix_equipment_calibrations_asset", "equipment_calibrations", ["tenant_id", "asset_id", "id"], unique=False
    )
    op.create_index(op.f("ix_equipment_calibrations_tenant_id"), "equipment_calibrations", ["tenant_id"], unique=False)

    for table in TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON {table} "
            "USING (tenant_id = current_setting('app.tenant_id', true)) "
            "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
        )
        op.execute(f"GRANT SELECT ON {table} TO nexus_app")


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_table(table)
