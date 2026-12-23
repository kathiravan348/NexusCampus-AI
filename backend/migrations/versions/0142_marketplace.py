"""M76 marketplace: extensions, signed versions, reviews and the tenants' installs (NEX-694, D294)."""

import re
from collections.abc import Sequence

from alembic import op

revision: str = "0142_marketplace"
down_revision: str | None = "0141_lti"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLES = (
    "marketplace_extensions",
    "extension_versions",
    "extension_reviews",
    "extension_installs",
)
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
    _sql("""CREATE TABLE marketplace_extensions (
        id VARCHAR(128) NOT NULL,
        slug VARCHAR(64) NOT NULL,
        kind VARCHAR(16) NOT NULL,
        name TEXT NOT NULL,
        publisher TEXT NOT NULL,
        summary TEXT NOT NULL,
        status VARCHAR(16) NOT NULL,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL,
        CONSTRAINT pk_marketplace_extensions PRIMARY KEY (id),
        CONSTRAINT uq_marketplace_extensions_slug UNIQUE (slug),
        CONSTRAINT ck_marketplace_extensions_slug CHECK (slug ~ '^[a-z][a-z0-9-]{2,63}$'),
        CONSTRAINT ck_marketplace_extensions_kind CHECK (kind IN ('module', 'theme', 'language_pack')),
        CONSTRAINT ck_marketplace_extensions_name CHECK (<name,200>),
        CONSTRAINT ck_marketplace_extensions_publisher CHECK (<publisher,200>),
        CONSTRAINT ck_marketplace_extensions_summary CHECK (<summary,500>),
        CONSTRAINT ck_marketplace_extensions_status CHECK (status IN ('listed', 'unlisted', 'withdrawn'))
    )""")
    _sql(r"""CREATE TABLE extension_versions (
        id VARCHAR(128) NOT NULL,
        extension_id VARCHAR(128) NOT NULL,
        version VARCHAR(64) NOT NULL,
        package_file_id VARCHAR(128) NOT NULL,
        sha256 VARCHAR(64) NOT NULL,
        signature JSONB NOT NULL,
        permissions JSONB NOT NULL,
        api_scopes TEXT[] NOT NULL,
        locales TEXT[] NOT NULL,
        kind VARCHAR(16) NOT NULL,
        min_platform_version VARCHAR(64) NOT NULL,
        published_at TIMESTAMP WITH TIME ZONE NOT NULL,
        CONSTRAINT pk_extension_versions PRIMARY KEY (id),
        CONSTRAINT fk_extension_versions_extension_id_marketplace_extensions FOREIGN KEY(extension_id)
            REFERENCES marketplace_extensions (id),
        CONSTRAINT uq_extension_versions_ref_extension UNIQUE (id, extension_id),
        CONSTRAINT uq_extension_versions_version UNIQUE (extension_id, version),
        CONSTRAINT ck_extension_versions_version CHECK (version ~ '^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$'
            AND length(version) <= 64),
        CONSTRAINT ck_extension_versions_min_platform_version CHECK (min_platform_version ~
            '^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$' AND length(min_platform_version) <= 64),
        CONSTRAINT ck_extension_versions_sha256 CHECK (sha256 ~ '^[a-f0-9]{64}$'),
        CONSTRAINT ck_extension_versions_signature CHECK (signature->>'algorithm' = 'ed25519'),
        CONSTRAINT ck_extension_versions_kind CHECK (kind IN ('module', 'theme', 'language_pack')),
        CONSTRAINT ck_extension_versions_permissions CHECK (jsonb_typeof(permissions) = 'array' AND
            jsonb_array_length(permissions) <= 50),
        CONSTRAINT ck_extension_versions_api_scopes CHECK (cardinality(api_scopes) <= 50),
        CONSTRAINT ck_extension_versions_locales CHECK (cardinality(locales) <= 20),
        CONSTRAINT ck_extension_versions_language_pack CHECK ((kind = 'language_pack') = (cardinality(locales) >
            0)),
        CONSTRAINT ck_extension_versions_theme CHECK (kind <> 'theme' OR (permissions = '[]'::jsonb AND
            cardinality(api_scopes) = 0))
    )""")
    _sql("""CREATE TABLE extension_reviews (
        id VARCHAR(128) NOT NULL,
        version_id VARCHAR(128) NOT NULL,
        status VARCHAR(24) NOT NULL,
        checks JSONB NOT NULL,
        reviewer_id VARCHAR(128),
        notes TEXT,
        decided_at TIMESTAMP WITH TIME ZONE,
        CONSTRAINT pk_extension_reviews PRIMARY KEY (id),
        CONSTRAINT fk_extension_reviews_version_id_extension_versions FOREIGN KEY(version_id) REFERENCES
            extension_versions (id),
        CONSTRAINT ck_extension_reviews_status CHECK (status IN ('pending', 'approved', 'rejected',
            'changes_requested')),
        CONSTRAINT ck_extension_reviews_checks CHECK (jsonb_typeof(checks->'signatureValid') = 'boolean' AND
            jsonb_typeof(checks->'malwareScanClean') = 'boolean' AND
            jsonb_typeof(checks->'permissionsJustified') = 'boolean' AND jsonb_typeof(checks->'accessible') =
            'boolean'),
        CONSTRAINT ck_extension_reviews_decided CHECK ((status = 'pending') = (reviewer_id IS NULL) AND (status
            = 'pending') = (decided_at IS NULL)),
        CONSTRAINT ck_extension_reviews_all_checks CHECK (status <> 'approved' OR NOT jsonb_path_exists(checks,
            '$.* ? (@ != true)')),
        CONSTRAINT ck_extension_reviews_has_notes CHECK (status NOT IN ('rejected', 'changes_requested') OR
            notes IS NOT NULL),
        CONSTRAINT ck_extension_reviews_notes CHECK (<notes,2000>)
    )""")
    _sql("""CREATE INDEX ix_extension_reviews_version ON extension_reviews (version_id)""")
    _sql("""CREATE TABLE extension_installs (
        extension_id VARCHAR(128) NOT NULL,
        version_id VARCHAR(128) NOT NULL,
        status VARCHAR(16) NOT NULL,
        granted_permissions TEXT[] NOT NULL,
        grants JSONB NOT NULL,
        requested_by_staff_profile_id VARCHAR(128) NOT NULL,
        approved_by_staff_profile_id VARCHAR(128),
        approved_at TIMESTAMP WITH TIME ZONE,
        installed_at TIMESTAMP WITH TIME ZONE,
        removed_at TIMESTAMP WITH TIME ZONE,
        rejection_reason TEXT,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL,
        id VARCHAR(128) NOT NULL,
        tenant_id VARCHAR(128) NOT NULL,
        CONSTRAINT pk_extension_installs PRIMARY KEY (id),
        CONSTRAINT fk_extension_installs_requested_by_staff_profile_id_ten_e45e FOREIGN
            KEY(requested_by_staff_profile_id, tenant_id) REFERENCES role_profiles (id, tenant_id),
        CONSTRAINT fk_extension_installs_approved_by_staff_profile_id_tena_6937 FOREIGN
            KEY(approved_by_staff_profile_id, tenant_id) REFERENCES role_profiles (id, tenant_id),
        CONSTRAINT fk_extension_installs_version_id_extension_id_extension_578f FOREIGN KEY(version_id,
            extension_id) REFERENCES extension_versions (id, extension_id),
        CONSTRAINT uq_extension_installs_ref_tenant UNIQUE (id, tenant_id),
        CONSTRAINT ck_extension_installs_status CHECK (status IN ('requested', 'approved', 'installed',
            'rejected', 'removed')),
        CONSTRAINT ck_extension_installs_granted CHECK (cardinality(granted_permissions) <= 50),
        CONSTRAINT ck_extension_installs_grants CHECK (jsonb_typeof(grants) = 'array'),
        CONSTRAINT ck_extension_installs_rights_end CHECK (status IN ('approved', 'installed') OR
            (cardinality(granted_permissions) = 0 AND grants = '[]'::jsonb)),
        CONSTRAINT ck_extension_installs_approved CHECK ((status IN ('approved', 'installed', 'removed')) =
            (approved_by_staff_profile_id IS NOT NULL) AND (approved_by_staff_profile_id IS NULL) = (approved_at
            IS NULL)),
        CONSTRAINT ck_extension_installs_installed CHECK ((status IN ('installed', 'removed')) = (installed_at
            IS NOT NULL)),
        CONSTRAINT ck_extension_installs_removed CHECK ((status = 'removed') = (removed_at IS NOT NULL)),
        CONSTRAINT ck_extension_installs_removed_order CHECK (removed_at >= installed_at),
        CONSTRAINT ck_extension_installs_rejected CHECK ((status = 'rejected') = (rejection_reason IS NOT
            NULL)),
        CONSTRAINT ck_extension_installs_rejection_reason CHECK (<rejection_reason,300>),
        CONSTRAINT fk_extension_installs_tenant_id_tenants FOREIGN KEY(tenant_id) REFERENCES tenants (id)
    )""")
    _sql("""CREATE UNIQUE INDEX uq_extension_installs_open ON extension_installs (tenant_id, extension_id) WHERE
            status IN ('requested', 'approved', 'installed')""")
    # The catalogue is the same for every tenant and holds no tenant data: the app may read it, never write it.
    op.execute("GRANT SELECT ON marketplace_extensions, extension_versions, extension_reviews TO nexus_app")
    op.execute("ALTER TABLE extension_installs ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE extension_installs FORCE ROW LEVEL SECURITY")
    op.execute(
        "CREATE POLICY tenant_isolation ON extension_installs "
        "USING (tenant_id = current_setting('app.tenant_id', true)) "
        "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
    )
    op.execute("GRANT SELECT ON extension_installs TO nexus_app")
    op.execute("GRANT INSERT ON extension_installs TO nexus_app")
    op.execute(
        "GRANT UPDATE (status, granted_permissions, grants, approved_by_staff_profile_id, approved_at, installed_at, "
        "removed_at, rejection_reason) ON extension_installs TO nexus_app"
    )


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_table(table)
