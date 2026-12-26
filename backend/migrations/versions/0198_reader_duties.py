"""Versioned reader responsibility and check history."""

from alembic import op

revision = "0198_reader_duties"
down_revision = "0197_reader_results"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""CREATE TABLE reader_duties(
        id varchar(128) PRIMARY KEY,tenant_id varchar(128) NOT NULL REFERENCES tenants(id),
        device_id varchar(128) NOT NULL, version integer NOT NULL CHECK(version>0),
        actor_id varchar(128) NOT NULL, admin_id varchar(128) NOT NULL, holder_id varchar(128) NOT NULL,
        backups varchar(128)[] NOT NULL, action varchar(16) NOT NULL,
        link_id varchar(128), day date, changed_at timestamptz NOT NULL,
        FOREIGN KEY(device_id,tenant_id) REFERENCES iot_devices(id,tenant_id),
        FOREIGN KEY(actor_id,tenant_id) REFERENCES role_profiles(id,tenant_id),
        FOREIGN KEY(admin_id,tenant_id) REFERENCES role_profiles(id,tenant_id),
        FOREIGN KEY(holder_id,tenant_id) REFERENCES role_profiles(id,tenant_id),
        FOREIGN KEY(link_id,tenant_id) REFERENCES attendance_reader_links(id,tenant_id),
        CHECK ((action IN ('missed','wrong') AND link_id IS NOT NULL AND day IS NOT NULL)
            OR (action IN ('assign','handover','takeover') AND link_id IS NULL AND day IS NULL)),
        CONSTRAINT uq_reader_version UNIQUE(tenant_id,device_id,version))""")
    op.execute("ALTER TABLE reader_duties ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE reader_duties FORCE ROW LEVEL SECURITY")
    op.execute(
        """CREATE POLICY tenant_isolation ON reader_duties USING(tenant_id=current_setting('app.tenant_id',true))"""
    )
    op.execute("GRANT SELECT,INSERT ON reader_duties TO nexus_app")
    op.execute("""CREATE TRIGGER reader_duties_append_only BEFORE UPDATE OR DELETE ON reader_duties
        FOR EACH ROW EXECUTE FUNCTION m80_append_only()""")
    op.execute("""CREATE TRIGGER reader_duties_no_truncate BEFORE TRUNCATE ON reader_duties
        FOR EACH STATEMENT EXECUTE FUNCTION m80_append_only()""")


def downgrade() -> None:
    op.drop_table("reader_duties")
