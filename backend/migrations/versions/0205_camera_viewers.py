"""M92 who may watch (NEX-868, D349): people chosen by name, and the confirmation that opens classrooms."""

from collections.abc import Sequence

from alembic import op

revision: str = "0205_camera_viewers"
down_revision: str | None = "0204_camera_health"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_TIME = "~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'"


def upgrade() -> None:
    op.execute("""CREATE TABLE camera_classroom_rules (
        id VARCHAR(128) NOT NULL,
        tenant_id VARCHAR(128) NOT NULL,
        institution_id VARCHAR(128) NOT NULL,
        basis TEXT NOT NULL,
        confirmed_by_staff_profile_id VARCHAR(128) NOT NULL,
        confirmed_at TIMESTAMP WITH TIME ZONE NOT NULL,
        ended_at TIMESTAMP WITH TIME ZONE,
        CONSTRAINT pk_camera_classroom_rules PRIMARY KEY (id),
        CONSTRAINT fk_camera_classroom_rules_tenant_id_tenants FOREIGN KEY(tenant_id) REFERENCES tenants (id),
        CONSTRAINT fk_camera_classroom_rules_institution_id_tenant_id_institutions
            FOREIGN KEY(institution_id, tenant_id) REFERENCES institutions (id, tenant_id),
        CONSTRAINT fk_camera_classroom_rules_confirmed_by_staff_profile_id FOREIGN KEY(
            confirmed_by_staff_profile_id, tenant_id) REFERENCES role_profiles (id, tenant_id),
        CONSTRAINT ck_camera_classroom_rules_basis CHECK (length(btrim(basis)) BETWEEN 1 AND 500),
        CONSTRAINT ck_camera_classroom_rules_period CHECK (ended_at >= confirmed_at)
    )""")
    op.execute("CREATE INDEX ix_camera_classroom_rules_tenant ON camera_classroom_rules (tenant_id, institution_id)")
    op.execute(
        "CREATE UNIQUE INDEX uq_camera_classroom_rules_open ON camera_classroom_rules (institution_id) "
        "WHERE ended_at IS NULL"
    )
    op.execute(f"""CREATE TABLE camera_viewers (
        id VARCHAR(128) NOT NULL,
        tenant_id VARCHAR(128) NOT NULL,
        institution_id VARCHAR(128) NOT NULL,
        campus_id VARCHAR(128) NOT NULL,
        staff_profile_id VARCHAR(128) NOT NULL,
        camera_ids VARCHAR(128)[] NOT NULL,
        weekdays INTEGER[] NOT NULL,
        start_time VARCHAR(5) NOT NULL,
        end_time VARCHAR(5) NOT NULL,
        "from" DATE NOT NULL,
        "to" DATE NOT NULL,
        chosen_by_staff_profile_id VARCHAR(128) NOT NULL,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL,
        ended_at TIMESTAMP WITH TIME ZONE,
        CONSTRAINT pk_camera_viewers PRIMARY KEY (id),
        CONSTRAINT uq_camera_viewers_ref_tenant UNIQUE (id, tenant_id),
        CONSTRAINT fk_camera_viewers_tenant_id_tenants FOREIGN KEY(tenant_id) REFERENCES tenants (id),
        CONSTRAINT fk_camera_viewers_institution_id_tenant_id_institutions FOREIGN KEY(institution_id, tenant_id)
            REFERENCES institutions (id, tenant_id),
        CONSTRAINT fk_camera_viewers_campus_id_tenant_id_campuses FOREIGN KEY(campus_id, tenant_id)
            REFERENCES campuses (id, tenant_id),
        CONSTRAINT fk_camera_viewers_staff_profile_id_tenant_id_role_profiles FOREIGN KEY(staff_profile_id, tenant_id)
            REFERENCES role_profiles (id, tenant_id),
        CONSTRAINT fk_camera_viewers_chosen_by_staff_profile_id FOREIGN KEY(chosen_by_staff_profile_id, tenant_id)
            REFERENCES role_profiles (id, tenant_id),
        CONSTRAINT ck_camera_viewers_cameras CHECK (cardinality(camera_ids) BETWEEN 1 AND 100
            AND array_position(camera_ids, NULL) IS NULL),
        CONSTRAINT ck_camera_viewers_weekdays CHECK (cardinality(weekdays) BETWEEN 1 AND 7
            AND weekdays <@ ARRAY[1, 2, 3, 4, 5, 6, 7]),
        CONSTRAINT ck_camera_viewers_hours CHECK (start_time {_TIME} AND end_time {_TIME}
            AND start_time COLLATE "C" < end_time COLLATE "C"),
        CONSTRAINT ck_camera_viewers_days CHECK ("to" BETWEEN "from" AND "from" + 366),
        CONSTRAINT ck_camera_viewers_not_self CHECK (staff_profile_id <> chosen_by_staff_profile_id),
        CONSTRAINT ck_camera_viewers_ended CHECK (ended_at >= created_at)
    )""")
    op.execute("CREATE INDEX ix_camera_viewers_tenant ON camera_viewers (tenant_id, staff_profile_id)")
    for table in ("camera_classroom_rules", "camera_viewers"):
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON {table} "
            "USING (tenant_id = current_setting('app.tenant_id', true)) "
            "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
        )
        op.execute(f"GRANT SELECT, INSERT, UPDATE (ended_at) ON {table} TO nexus_app")


def downgrade() -> None:
    op.drop_table("camera_viewers")
    op.drop_table("camera_classroom_rules")
