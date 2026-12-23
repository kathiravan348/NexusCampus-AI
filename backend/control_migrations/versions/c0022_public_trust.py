"""P14 public trust centre: parts, incidents, certificates and their reports, sub-processors (NEX-689, D269).

Revision ID: c0022_public_trust
Revises: c0021_payment_links
Create Date: 2026-12-23
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import ARRAY, JSONB

from nexus.control.settings import CONTROL_APP_ROLE

revision = "c0022_public_trust"
down_revision = "c0021_payment_links"
branch_labels = None
depends_on = None

ID = 128
STATES = "'operational', 'degraded', 'partial_outage', 'major_outage', 'maintenance'"
REGIONS = "'in', 'eu', 'us', 'me', 'apac'"
STEPS = "'investigating', 'identified', 'monitoring', 'resolved'"


def upgrade() -> None:
    op.create_table(
        "public_components",
        sa.Column("code", sa.String(64), primary_key=True),
        sa.Column("name_key", sa.String(128), nullable=False),
        sa.Column("region", sa.String(8), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.CheckConstraint("code ~ '^[a-z][a-z0-9_]{2,63}$'", name="public_components_code"),
        sa.CheckConstraint(f"region IN ({REGIONS})", name="public_components_region"),
        sa.CheckConstraint(f"status IN ({STATES})", name="public_components_status"),
    )
    op.create_table(
        "public_incidents",
        sa.Column("id", sa.String(ID), primary_key=True),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("impact", sa.String(16), nullable=False),
        sa.Column("component_codes", ARRAY(sa.Text()), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False, index=True),
        sa.Column("resolved_at", sa.DateTime(timezone=True)),
        sa.Column("updates", JSONB(), nullable=False),
        sa.CheckConstraint("length(btrim(title)) >= 1", name="public_incidents_title"),
        sa.CheckConstraint("impact IN ('minor', 'major', 'critical', 'maintenance')", name="public_incidents_impact"),
        sa.CheckConstraint("cardinality(component_codes) BETWEEN 1 AND 50", name="public_incidents_components"),
        sa.CheckConstraint(f"status IN ({STEPS})", name="public_incidents_status"),
        sa.CheckConstraint("(status = 'resolved') = (resolved_at IS NOT NULL)", name="public_incidents_resolved"),
        sa.CheckConstraint("resolved_at >= started_at", name="public_incidents_order"),
        sa.CheckConstraint("jsonb_array_length(updates) BETWEEN 1 AND 100", name="public_incidents_updates"),
    )
    op.create_table(
        "public_certificates",
        sa.Column("id", sa.String(ID), primary_key=True),
        sa.Column("standard", sa.String(16), nullable=False),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("issuer", sa.String(200), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("valid_from", sa.Date()),
        sa.Column("valid_until", sa.Date()),
        sa.Column("report_file_id", sa.String(ID), unique=True),
        sa.Column("report_access", sa.String(8), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False, server_default="1000"),
        sa.CheckConstraint(
            "standard IN ('iso_27001', 'iso_27701', 'soc2_type2', 'gdpr', 'dpdp', 'other')",
            name="public_certificates_standard",
        ),
        sa.CheckConstraint(
            "status IN ('planned', 'in_progress', 'certified', 'expired')", name="public_certificates_status"
        ),
        sa.CheckConstraint(
            "(status IN ('certified', 'expired')) = (valid_from IS NOT NULL) "
            "AND (valid_from IS NULL) = (valid_until IS NULL) AND (valid_until IS NULL OR valid_until > valid_from)",
            name="public_certificates_dates",
        ),
        sa.CheckConstraint("report_access IN ('public', 'nda', 'none')", name="public_certificates_access"),
        sa.CheckConstraint(
            "(report_access = 'none') = (report_file_id IS NULL) AND (report_file_id IS NULL OR status = 'certified')",
            name="public_certificates_report",
        ),
    )
    op.create_table(
        "public_report_files",
        sa.Column("id", sa.String(ID), primary_key=True),
        sa.Column(
            "certificate_id", sa.String(ID), sa.ForeignKey("public_certificates.id"), nullable=False, unique=True
        ),
        sa.Column("content", sa.LargeBinary(), nullable=False),
        sa.Column("added_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("octet_length(content) BETWEEN 5 AND 10485760", name="public_report_files_size"),
    )
    op.create_table(
        "public_sub_processors",
        sa.Column("id", sa.String(ID), primary_key=True),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("purpose", sa.String(300), nullable=False),
        sa.Column("data_categories", ARRAY(sa.Text()), nullable=False),
        sa.Column("countries", ARRAY(sa.Text()), nullable=False),
        sa.Column("regions", ARRAY(sa.Text()), nullable=False),
        sa.Column("since", sa.Date(), nullable=False),
        sa.Column("until", sa.Date()),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.CheckConstraint("until IS NULL OR until > since", name="public_sub_processors_dates"),
    )
    op.execute("""
        CREATE FUNCTION public_incident_keeps_updates() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            IF OLD.status = 'resolved' OR (
                SELECT jsonb_agg(item ORDER BY at) FROM jsonb_array_elements(NEW.updates) WITH ORDINALITY u(item, at)
                WHERE at <= jsonb_array_length(OLD.updates)
            ) IS DISTINCT FROM OLD.updates THEN
                RAISE EXCEPTION 'a published incident update is never changed';
            END IF;
            RETURN NEW;
        END $$
    """)
    op.execute(
        "CREATE TRIGGER public_incident_keeps_updates BEFORE UPDATE ON public_incidents "
        "FOR EACH ROW EXECUTE FUNCTION public_incident_keeps_updates()"
    )
    role = CONTROL_APP_ROLE
    op.execute(
        "GRANT SELECT ON public_components, public_incidents, public_certificates, public_report_files, "
        f"public_sub_processors TO {role}"
    )
    op.execute(f"GRANT UPDATE (status) ON public_components TO {role}")
    op.execute(f"GRANT INSERT, UPDATE (status, resolved_at, updates) ON public_incidents TO {role}")
    op.execute(f"GRANT INSERT, UPDATE ON public_certificates TO {role}")
    op.execute(f"GRANT DELETE ON public_report_files TO {role}")


def downgrade() -> None:
    for table in ("sub_processors", "report_files", "certificates", "incidents", "components"):
        op.drop_table(f"public_{table}")
    op.execute("DROP FUNCTION public_incident_keeps_updates()")
