"""Narrow safety grants and enforce append-only pickup checks (D213)."""

from alembic import op

revision = "0119_stage6_safety_hardening"
down_revision = "0118_seal_stage6_futures_notes"
branch_labels = None
depends_on = None

_GRANTS = {
    "visitor_passes": (
        "status, id_document_kind, id_document_last4, badge_number, checked_in_at, "
        "checked_out_at, denied_reason, updated_at"
    ),
    "emergency_events": "status, ended_at, updated_at",
}


def upgrade() -> None:
    for table, columns in _GRANTS.items():
        op.execute(f"REVOKE UPDATE ON {table} FROM nexus_app")
        op.execute(f"GRANT UPDATE ({columns}) ON {table} TO nexus_app")
    op.execute("""
        CREATE FUNCTION m37_pickup_checks_append_only() RETURNS trigger
        LANGUAGE plpgsql SET search_path TO pg_catalog
        AS $$
        BEGIN
            RAISE EXCEPTION 'pickup_checks is append-only (% refused)', TG_OP
                USING ERRCODE = 'insufficient_privilege';
        END
        $$
        """)
    op.execute(
        "CREATE TRIGGER pickup_checks_append_only BEFORE UPDATE OR DELETE ON pickup_checks "
        "FOR EACH ROW EXECUTE FUNCTION m37_pickup_checks_append_only()"
    )
    op.execute(
        "CREATE TRIGGER pickup_checks_no_truncate BEFORE TRUNCATE ON pickup_checks "
        "FOR EACH STATEMENT EXECUTE FUNCTION m37_pickup_checks_append_only()"
    )


def downgrade() -> None:
    op.execute("DROP TRIGGER pickup_checks_no_truncate ON pickup_checks")
    op.execute("DROP TRIGGER pickup_checks_append_only ON pickup_checks")
    op.execute("DROP FUNCTION m37_pickup_checks_append_only()")
    for table, columns in _GRANTS.items():
        op.execute(f"REVOKE UPDATE ({columns}) ON {table} FROM nexus_app")
        op.execute(f"GRANT UPDATE ON {table} TO nexus_app")
