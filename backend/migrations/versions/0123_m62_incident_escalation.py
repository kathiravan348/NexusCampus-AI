"""Allow one permanent safeguarding link per behaviour incident."""

from alembic import op

revision = "0123_m62_incident_escalation"
down_revision = "0122_m85_offline_events"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("GRANT UPDATE (escalated_case_id, updated_at) ON behaviour_incidents TO nexus_app")
    op.execute("""
        CREATE FUNCTION m62_escalation_once() RETURNS trigger
        LANGUAGE plpgsql SET search_path TO pg_catalog AS $$
        BEGIN
            -- Privileged seed upserts may preserve an unlinked incident.
            IF (current_user = 'nexus_app' AND NEW.escalated_case_id IS NULL) OR
                (OLD.escalated_case_id IS NOT NULL AND NEW.escalated_case_id IS DISTINCT FROM OLD.escalated_case_id)
            THEN
                RAISE EXCEPTION 'Behaviour incident escalation is permanent' USING ERRCODE = 'insufficient_privilege';
            END IF;
            RETURN NEW;
        END
        $$
        """)
    op.execute(
        "CREATE TRIGGER behaviour_incidents_escalation_once BEFORE UPDATE ON behaviour_incidents "
        "FOR EACH ROW EXECUTE FUNCTION m62_escalation_once()"
    )


def downgrade() -> None:
    op.execute("DROP TRIGGER behaviour_incidents_escalation_once ON behaviour_incidents")
    op.execute("DROP FUNCTION m62_escalation_once()")
    op.execute("REVOKE UPDATE (escalated_case_id, updated_at) ON behaviour_incidents FROM nexus_app")
