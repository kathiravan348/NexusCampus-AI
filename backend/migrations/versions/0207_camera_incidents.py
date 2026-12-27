"""M92 from an incident to the recorder (NEX-870, D351): when a visitor was refused, and what was found."""

from collections.abc import Sequence

from alembic import op

revision: str = "0207_camera_incidents"
down_revision: str | None = "0206_camera_viewings"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_READ = ("visitor_passes", "visitor_photos")


def upgrade() -> None:
    op.execute("ALTER TABLE visitor_passes ADD COLUMN denied_at timestamptz")
    op.execute(
        "ALTER TABLE visitor_passes ADD CONSTRAINT ck_visitor_passes_denied_at "
        "CHECK (denied_at IS NULL OR status = 'denied')"
    )
    # A refusal was the last change of a pass, unless its photo was removed later: then the time is not known.
    for table in _READ:
        op.execute(f"ALTER TABLE {table} NO FORCE ROW LEVEL SECURITY")
    op.execute(
        "UPDATE visitor_passes p SET denied_at = p.updated_at WHERE p.status = 'denied' AND NOT EXISTS "
        "(SELECT FROM visitor_photos f WHERE f.pass_id = p.id AND f.removed_at IS NOT NULL)"
    )
    for table in _READ:
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
    op.execute("GRANT UPDATE (denied_at) ON visitor_passes TO nexus_app")
    op.execute("""CREATE TABLE camera_incident_checks (
        id VARCHAR(128) NOT NULL,
        tenant_id VARCHAR(128) NOT NULL,
        institution_id VARCHAR(128) NOT NULL,
        campus_id VARCHAR(128) NOT NULL,
        incident_kind VARCHAR(16) NOT NULL,
        incident_id VARCHAR(128) NOT NULL,
        camera_id VARCHAR(128) NOT NULL,
        result VARCHAR(16) NOT NULL,
        staff_profile_id VARCHAR(128) NOT NULL,
        checked_at TIMESTAMP WITH TIME ZONE NOT NULL,
        CONSTRAINT pk_camera_incident_checks PRIMARY KEY (id),
        CONSTRAINT fk_camera_incident_checks_tenant_id_tenants FOREIGN KEY(tenant_id) REFERENCES tenants (id),
        CONSTRAINT fk_camera_incident_checks_institution_id_tenant_id_institutions
            FOREIGN KEY(institution_id, tenant_id) REFERENCES institutions (id, tenant_id),
        CONSTRAINT fk_camera_incident_checks_campus_id_tenant_id_campuses
            FOREIGN KEY(campus_id, tenant_id) REFERENCES campuses (id, tenant_id),
        CONSTRAINT fk_camera_incident_checks_camera_id_tenant_id_cameras
            FOREIGN KEY(camera_id, tenant_id) REFERENCES cameras (id, tenant_id),
        CONSTRAINT fk_camera_incident_checks_staff_profile_id_tenant_id_role_profiles
            FOREIGN KEY(staff_profile_id, tenant_id) REFERENCES role_profiles (id, tenant_id),
        CONSTRAINT ck_camera_incident_checks_incident_kind CHECK (incident_kind IN ('bus_sos', 'gate_refusal')),
        CONSTRAINT ck_camera_incident_checks_result CHECK (result IN ('found', 'not_found'))
    )""")
    op.execute(
        "CREATE INDEX ix_camera_incident_checks_tenant ON camera_incident_checks (tenant_id, incident_id, checked_at)"
    )
    op.execute("ALTER TABLE camera_incident_checks ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE camera_incident_checks FORCE ROW LEVEL SECURITY")
    op.execute(
        "CREATE POLICY tenant_isolation ON camera_incident_checks "
        "USING (tenant_id = current_setting('app.tenant_id', true)) "
        "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
    )
    op.execute("GRANT SELECT, INSERT ON camera_incident_checks TO nexus_app")


def downgrade() -> None:
    op.drop_table("camera_incident_checks")
    op.execute("REVOKE UPDATE (denied_at) ON visitor_passes FROM nexus_app")
    op.execute("ALTER TABLE visitor_passes DROP CONSTRAINT ck_visitor_passes_denied_at")
    op.drop_column("visitor_passes", "denied_at")
