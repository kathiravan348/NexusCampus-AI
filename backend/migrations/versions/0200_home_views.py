"""The numbers a member of staff put on their own home, and their last weekly summary (NEX-864, D344)."""

from alembic import op

revision = "0200_home_views"
down_revision = "0199_position_sources"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""CREATE TABLE home_views(
        tenant_id varchar(128) NOT NULL REFERENCES tenants(id), user_id varchar(128) NOT NULL,
        codes varchar(40)[] NOT NULL, weekly boolean NOT NULL, week date, summary jsonb,
        updated_at timestamptz NOT NULL,
        CONSTRAINT pk_home_views PRIMARY KEY(tenant_id,user_id),
        CONSTRAINT fk_home_views_user FOREIGN KEY(user_id,tenant_id) REFERENCES users(id,tenant_id),
        CONSTRAINT ck_home_views_codes CHECK(cardinality(codes)<=8),
        CONSTRAINT ck_home_views_weekly CHECK(NOT weekly OR cardinality(codes)>0),
        CONSTRAINT ck_home_views_summary CHECK((week IS NULL)=(summary IS NULL) AND (weekly OR week IS NULL)
            AND (summary IS NULL OR jsonb_typeof(summary)='array')))""")
    op.execute("ALTER TABLE home_views ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE home_views FORCE ROW LEVEL SECURITY")
    op.execute("""CREATE POLICY tenant_isolation ON home_views
        USING(tenant_id=current_setting('app.tenant_id',true))
        WITH CHECK(tenant_id=current_setting('app.tenant_id',true))""")
    op.execute("GRANT SELECT,INSERT,UPDATE ON home_views TO nexus_app")


def downgrade() -> None:
    op.drop_table("home_views")
