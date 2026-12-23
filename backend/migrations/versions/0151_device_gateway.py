"""M80 device gateway and vehicle trackers (NEX-703, D303)."""

import re
from collections.abc import Sequence

from alembic import op

revision: str = "0151_device_gateway"
down_revision: str | None = "0150_smart_campus"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLES = ("vehicle_trackers",)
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
    _sql("""CREATE TABLE vehicle_trackers (
        id VARCHAR(128) NOT NULL,
        tenant_id VARCHAR(128) NOT NULL,
        vehicle_id VARCHAR(128) NOT NULL,
        certificate_fingerprint VARCHAR(64) NOT NULL,
        certificate TEXT NOT NULL,
        issued_at TIMESTAMP WITH TIME ZONE NOT NULL,
        expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
        revoked_at TIMESTAMP WITH TIME ZONE,
        CONSTRAINT pk_vehicle_trackers PRIMARY KEY (id),
        CONSTRAINT fk_vehicle_trackers_vehicle_id_tenant_id_vehicles FOREIGN KEY(vehicle_id, tenant_id)
            REFERENCES vehicles (id, tenant_id),
        CONSTRAINT uq_vehicle_trackers_fingerprint UNIQUE (certificate_fingerprint),
        CONSTRAINT ck_vehicle_trackers_fingerprint CHECK (certificate_fingerprint ~ '^[a-f0-9]{64}$'),
        CONSTRAINT ck_vehicle_trackers_expires_at CHECK (expires_at > issued_at AND expires_at <= issued_at +
            interval '400 days'),
        CONSTRAINT ck_vehicle_trackers_revoked_at CHECK (revoked_at >= issued_at),
        CONSTRAINT fk_vehicle_trackers_tenant_id_tenants FOREIGN KEY(tenant_id) REFERENCES tenants (id)
    )""")
    _sql("""CREATE INDEX ix_vehicle_trackers_tenant ON vehicle_trackers (tenant_id, vehicle_id)""")
    _sql("""CREATE UNIQUE INDEX uq_vehicle_trackers_live ON vehicle_trackers (vehicle_id) WHERE revoked_at IS NULL""")
    for table in TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON {table} USING (tenant_id = current_setting('app.tenant_id', true)) "
            "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
        )
        op.execute(f"GRANT SELECT ON {table} TO nexus_app")
    op.execute("GRANT INSERT ON vehicle_positions TO nexus_app")
    # A device has no session, so nobody knows its tenant yet: this looks it up by the certificate it names.
    # `withdrawn`: ended without another one that started in that moment.
    op.execute("""
        CREATE FUNCTION nexus_device_of(fingerprint varchar)
        RETURNS TABLE (tenant_id varchar, device_id varchar, vehicle_id varchar, certificate text,
            ends_at timestamptz, withdrawn boolean)
        LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
            SELECT i.tenant_id, i.device_id, NULL::varchar, i.certificate, least(i.expires_at, i.revoked_at),
                i.revoked_at IS NOT NULL AND NOT EXISTS (
                    SELECT 1 FROM public.iot_device_identities n
                    WHERE n.device_id = i.device_id AND n.issued_at = i.revoked_at)
            FROM public.iot_device_identities i WHERE i.certificate_fingerprint = fingerprint
            UNION ALL
            SELECT t.tenant_id, NULL::varchar, t.vehicle_id, t.certificate, least(t.expires_at, t.revoked_at),
                t.revoked_at IS NOT NULL AND NOT EXISTS (
                    SELECT 1 FROM public.vehicle_trackers n
                    WHERE n.vehicle_id = t.vehicle_id AND n.issued_at = t.revoked_at)
            FROM public.vehicle_trackers t WHERE t.certificate_fingerprint = fingerprint
        $$""")
    op.execute("REVOKE ALL ON FUNCTION nexus_device_of(varchar) FROM PUBLIC")
    op.execute("GRANT EXECUTE ON FUNCTION nexus_device_of(varchar) TO nexus_app")


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_table(table)
    op.execute("DROP FUNCTION nexus_device_of(varchar)")
    op.execute("REVOKE INSERT ON vehicle_positions FROM nexus_app")
