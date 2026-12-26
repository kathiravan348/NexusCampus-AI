"""M92 recorder health (NEX-867, D348): how a recorder is, and problems with a start and an end."""

from collections.abc import Sequence

from alembic import op

revision: str = "0204_camera_health"
down_revision: str | None = "0203_cameras"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute("""ALTER TABLE camera_recorders
        ADD COLUMN health VARCHAR(16),
        ADD COLUMN checked_at TIMESTAMP WITH TIME ZONE,
        ADD COLUMN clock_offset_seconds BIGINT,
        ADD COLUMN reports VARCHAR(16)[] DEFAULT '{}' NOT NULL,
        ADD CONSTRAINT ck_camera_recorders_health CHECK (health IN ('ok', 'unreachable', 'sign_in_refused')),
        ADD CONSTRAINT ck_camera_recorders_checked CHECK (health IS NULL OR checked_at IS NOT NULL),
        ADD CONSTRAINT ck_camera_recorders_reports
            CHECK (reports <@ ARRAY['clock', 'signal', 'picture', 'recording']::varchar[])""")
    op.execute("GRANT UPDATE (health, checked_at, clock_offset_seconds, reports) ON camera_recorders TO nexus_app")
    op.execute("""CREATE TABLE camera_problems (
        id VARCHAR(128) NOT NULL,
        tenant_id VARCHAR(128) NOT NULL,
        institution_id VARCHAR(128) NOT NULL,
        campus_id VARCHAR(128) NOT NULL,
        recorder_id VARCHAR(128) NOT NULL,
        camera_id VARCHAR(128),
        kind VARCHAR(16) NOT NULL,
        started_at TIMESTAMP WITH TIME ZONE NOT NULL,
        ended_at TIMESTAMP WITH TIME ZONE,
        told_at TIMESTAMP WITH TIME ZONE,
        CONSTRAINT pk_camera_problems PRIMARY KEY (id),
        CONSTRAINT fk_camera_problems_tenant_id_tenants FOREIGN KEY(tenant_id) REFERENCES tenants (id),
        CONSTRAINT fk_camera_problems_institution_id_tenant_id_institutions FOREIGN KEY(institution_id, tenant_id)
            REFERENCES institutions (id, tenant_id),
        CONSTRAINT fk_camera_problems_campus_id_tenant_id_campuses FOREIGN KEY(campus_id, tenant_id)
            REFERENCES campuses (id, tenant_id),
        CONSTRAINT fk_camera_problems_recorder_id_tenant_id_camera_recorders FOREIGN KEY(recorder_id, tenant_id)
            REFERENCES camera_recorders (id, tenant_id),
        CONSTRAINT fk_camera_problems_camera_id_tenant_id_cameras FOREIGN KEY(camera_id, tenant_id)
            REFERENCES cameras (id, tenant_id),
        CONSTRAINT ck_camera_problems_kind CHECK (CASE WHEN camera_id IS NULL
            THEN kind IN ('offline', 'sign_in', 'clock') ELSE kind IN ('offline', 'covered', 'gap') END),
        CONSTRAINT ck_camera_problems_period CHECK (ended_at >= started_at)
    )""")
    op.execute("CREATE INDEX ix_camera_problems_tenant ON camera_problems (tenant_id, started_at)")
    op.execute(
        "CREATE UNIQUE INDEX uq_camera_problems_open ON camera_problems (recorder_id, camera_id, kind) "
        "NULLS NOT DISTINCT WHERE ended_at IS NULL"
    )
    op.execute("ALTER TABLE camera_problems ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE camera_problems FORCE ROW LEVEL SECURITY")
    op.execute(
        "CREATE POLICY tenant_isolation ON camera_problems "
        "USING (tenant_id = current_setting('app.tenant_id', true)) "
        "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
    )
    op.execute("GRANT SELECT, INSERT, UPDATE (ended_at, told_at) ON camera_problems TO nexus_app")


def downgrade() -> None:
    op.drop_table("camera_problems")
    op.execute(
        "ALTER TABLE camera_recorders DROP COLUMN reports, DROP COLUMN clock_offset_seconds, "
        "DROP COLUMN health, DROP COLUMN checked_at"
    )
