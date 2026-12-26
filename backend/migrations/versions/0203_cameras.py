"""M92 recorders and cameras (NEX-866, D346, D347)."""

import re
from collections.abc import Sequence

from alembic import op

revision: str = "0203_cameras"
down_revision: str | None = "0202_cameras_access"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLES = ("camera_recorders", "cameras")
_SPACE = (
    r"U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005"
    r"\2006\2007\2008\2009\200A\2028\2029\202F\3000\FEFF'"
)


def _label(match: re.Match[str]) -> str:
    """`<column,limit>`: a trimmed text of 1 to `limit` UTF-16 units, as in the contracts."""
    column, limit = match.groups()
    length = rf"(length({column}) + regexp_count({column}, U&'[\+010000-\+10FFFF]'))"
    return f"{length} BETWEEN 1 AND {limit} AND {column} = btrim({column}, {_SPACE})"


def _sql(statement: str) -> None:
    op.execute(re.sub(r"<(\w+),(\d+)>", _label, statement))


def upgrade() -> None:
    _sql("""CREATE TABLE camera_recorders (
        id VARCHAR(128) NOT NULL,
        tenant_id VARCHAR(128) NOT NULL,
        institution_id VARCHAR(128) NOT NULL,
        campus_id VARCHAR(128) NOT NULL,
        name TEXT NOT NULL,
        protocol VARCHAR(8) NOT NULL,
        access TEXT,
        active BOOLEAN NOT NULL,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL,
        CONSTRAINT pk_camera_recorders PRIMARY KEY (id),
        CONSTRAINT fk_camera_recorders_tenant_id_tenants FOREIGN KEY(tenant_id) REFERENCES tenants (id),
        CONSTRAINT fk_camera_recorders_institution_id_tenant_id_institutions FOREIGN KEY(institution_id, tenant_id)
            REFERENCES institutions (id, tenant_id),
        CONSTRAINT fk_camera_recorders_campus_id_tenant_id_campuses FOREIGN KEY(campus_id, tenant_id)
            REFERENCES campuses (id, tenant_id),
        CONSTRAINT uq_camera_recorders_ref_tenant UNIQUE (id, tenant_id),
        CONSTRAINT ck_camera_recorders_name CHECK (<name,100>),
        CONSTRAINT ck_camera_recorders_protocol CHECK (protocol IN ('onvif', 'rtsp')),
        CONSTRAINT ck_camera_recorders_access_sealed CHECK (access IS NULL OR m87_valid_ciphertext(access))
    )""")
    op.execute("CREATE INDEX ix_camera_recorders_tenant ON camera_recorders (tenant_id, created_at)")
    _sql("""CREATE TABLE cameras (
        id VARCHAR(128) NOT NULL,
        tenant_id VARCHAR(128) NOT NULL,
        institution_id VARCHAR(128) NOT NULL,
        campus_id VARCHAR(128) NOT NULL,
        recorder_id VARCHAR(128) NOT NULL,
        channel INTEGER NOT NULL,
        name TEXT NOT NULL,
        place_kind VARCHAR(16) NOT NULL,
        place_id VARCHAR(128),
        active BOOLEAN NOT NULL,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL,
        CONSTRAINT pk_cameras PRIMARY KEY (id),
        CONSTRAINT fk_cameras_tenant_id_tenants FOREIGN KEY(tenant_id) REFERENCES tenants (id),
        CONSTRAINT fk_cameras_institution_id_tenant_id_institutions FOREIGN KEY(institution_id, tenant_id)
            REFERENCES institutions (id, tenant_id),
        CONSTRAINT fk_cameras_campus_id_tenant_id_campuses FOREIGN KEY(campus_id, tenant_id)
            REFERENCES campuses (id, tenant_id),
        CONSTRAINT fk_cameras_recorder_id_tenant_id_camera_recorders FOREIGN KEY(recorder_id, tenant_id)
            REFERENCES camera_recorders (id, tenant_id),
        CONSTRAINT uq_cameras_ref_tenant UNIQUE (id, tenant_id),
        CONSTRAINT ck_cameras_name CHECK (<name,100>),
        CONSTRAINT ck_cameras_channel CHECK (channel BETWEEN 1 AND 512),
        CONSTRAINT ck_cameras_place_kind CHECK (place_kind IN ('entrance', 'corridor', 'outdoor', 'hall',
            'classroom', 'vehicle')),
        CONSTRAINT ck_cameras_place_id CHECK ((place_kind IN ('classroom', 'vehicle')) = (place_id IS NOT NULL))
    )""")
    op.execute("CREATE INDEX ix_cameras_tenant ON cameras (tenant_id, recorder_id, channel)")
    op.execute("CREATE UNIQUE INDEX uq_cameras_live_channel ON cameras (recorder_id, channel) WHERE active")
    for table in TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON {table} USING (tenant_id = current_setting('app.tenant_id', true)) "
            "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
        )
        op.execute(f"GRANT SELECT, INSERT ON {table} TO nexus_app")
    op.execute("GRANT UPDATE (name, active, access) ON camera_recorders TO nexus_app")
    # The place of a camera never changes, and no camera is deleted: a viewing refers to it.
    op.execute("GRANT UPDATE (name, active) ON cameras TO nexus_app")


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_table(table)
