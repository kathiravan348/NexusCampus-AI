"""M92 live view (NEX-869, D350): the log of every view."""

from collections.abc import Sequence

from alembic import op

revision: str = "0206_camera_viewings"
down_revision: str | None = "0205_camera_viewers"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute("""CREATE TABLE camera_viewings (
        id VARCHAR(128) NOT NULL,
        tenant_id VARCHAR(128) NOT NULL,
        institution_id VARCHAR(128) NOT NULL,
        campus_id VARCHAR(128) NOT NULL,
        camera_id VARCHAR(128) NOT NULL,
        viewer_id VARCHAR(128) NOT NULL,
        staff_profile_id VARCHAR(128) NOT NULL,
        started_at TIMESTAMP WITH TIME ZONE NOT NULL,
        connected_at TIMESTAMP WITH TIME ZONE,
        seen_at TIMESTAMP WITH TIME ZONE,
        ended_at TIMESTAMP WITH TIME ZONE,
        end_reason VARCHAR(16),
        CONSTRAINT pk_camera_viewings PRIMARY KEY (id),
        CONSTRAINT fk_camera_viewings_tenant_id_tenants FOREIGN KEY(tenant_id) REFERENCES tenants (id),
        CONSTRAINT fk_camera_viewings_institution_id_tenant_id_institutions FOREIGN KEY(institution_id, tenant_id)
            REFERENCES institutions (id, tenant_id),
        CONSTRAINT fk_camera_viewings_campus_id_tenant_id_campuses FOREIGN KEY(campus_id, tenant_id)
            REFERENCES campuses (id, tenant_id),
        CONSTRAINT fk_camera_viewings_camera_id_tenant_id_cameras FOREIGN KEY(camera_id, tenant_id)
            REFERENCES cameras (id, tenant_id),
        CONSTRAINT fk_camera_viewings_viewer_id_tenant_id_camera_viewers FOREIGN KEY(viewer_id, tenant_id)
            REFERENCES camera_viewers (id, tenant_id),
        CONSTRAINT fk_camera_viewings_staff_profile_id_tenant_id_role_profiles
            FOREIGN KEY(staff_profile_id, tenant_id) REFERENCES role_profiles (id, tenant_id),
        CONSTRAINT ck_camera_viewings_end_reason
            CHECK (end_reason IN ('closed', 'access_ended', 'hours_over', 'lost')),
        CONSTRAINT ck_camera_viewings_ended CHECK ((ended_at IS NULL) = (end_reason IS NULL)),
        CONSTRAINT ck_camera_viewings_period CHECK (ended_at >= started_at AND connected_at >= started_at)
    )""")
    op.execute("CREATE INDEX ix_camera_viewings_tenant ON camera_viewings (tenant_id, started_at)")
    # One view at a time for each person.
    op.execute(
        "CREATE UNIQUE INDEX uq_camera_viewings_open ON camera_viewings (staff_profile_id) WHERE ended_at IS NULL"
    )
    op.execute("ALTER TABLE camera_viewings ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE camera_viewings FORCE ROW LEVEL SECURITY")
    op.execute(
        "CREATE POLICY tenant_isolation ON camera_viewings "
        "USING (tenant_id = current_setting('app.tenant_id', true)) "
        "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
    )
    # A view that ended is final: the application can neither change nor lock its row any more.
    op.execute(
        "CREATE POLICY ended_is_final ON camera_viewings AS RESTRICTIVE FOR UPDATE "
        "USING (ended_at IS NULL) WITH CHECK (true)"
    )
    op.execute(
        "GRANT SELECT, INSERT, UPDATE (connected_at, seen_at, ended_at, end_reason) ON camera_viewings TO nexus_app"
    )


def downgrade() -> None:
    op.drop_table("camera_viewings")
