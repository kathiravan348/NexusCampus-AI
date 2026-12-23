"""M77 apps, store pages, signing key references, builds and releases (NEX-698, D298)."""

import re
from collections.abc import Sequence

from alembic import op

revision: str = "0146_mobile_apps"
down_revision: str | None = "0145_public_site"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLES = (
    "mobile_app_files",
    "mobile_app_profiles",
    "mobile_app_signing_keys",
    "mobile_app_builds",
    "mobile_app_listings",
    "mobile_app_releases",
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
    _sql("""CREATE TABLE mobile_app_files (
        kind VARCHAR(16) NOT NULL,
        object_key VARCHAR(300) NOT NULL,
        content_type VARCHAR(100) NOT NULL,
        size_bytes BIGINT NOT NULL,
        sha256 VARCHAR(64) NOT NULL,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL,
        id VARCHAR(128) NOT NULL,
        tenant_id VARCHAR(128) NOT NULL,
        CONSTRAINT pk_mobile_app_files PRIMARY KEY (id),
        CONSTRAINT uq_mobile_app_files_ref_tenant UNIQUE (id, tenant_id),
        CONSTRAINT ck_mobile_app_files_kind CHECK (kind IN ('icon', 'screenshot', 'build')),
        CONSTRAINT ck_mobile_app_files_content CHECK (sha256 ~ '^[0-9a-f]{64}$' AND size_bytes > 0),
        CONSTRAINT fk_mobile_app_files_tenant_id_tenants FOREIGN KEY(tenant_id) REFERENCES tenants (id)
    )""")
    _sql(r"""CREATE TABLE mobile_app_profiles (
        institution_id VARCHAR(128) NOT NULL,
        app_name TEXT NOT NULL,
        short_name TEXT NOT NULL,
        bundle_id VARCHAR(155) NOT NULL,
        theme_id VARCHAR(128) NOT NULL,
        icon_file_id VARCHAR(128) NOT NULL,
        site_id VARCHAR(128),
        store_fingerprint_sha256 VARCHAR(64),
        default_locale VARCHAR(35) NOT NULL,
        locales TEXT[] NOT NULL,
        platforms TEXT[] NOT NULL,
        status VARCHAR(16) NOT NULL,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL,
        updated_at TIMESTAMP WITH TIME ZONE NOT NULL,
        id VARCHAR(128) NOT NULL,
        tenant_id VARCHAR(128) NOT NULL,
        CONSTRAINT pk_mobile_app_profiles PRIMARY KEY (id),
        CONSTRAINT fk_mobile_app_profiles_institution_id_tenant_id_institutions FOREIGN KEY(institution_id,
            tenant_id) REFERENCES institutions (id, tenant_id),
        CONSTRAINT fk_mobile_app_profiles_site_id_tenant_id_websites FOREIGN KEY(site_id, tenant_id) REFERENCES
            websites (id, tenant_id),
        CONSTRAINT fk_mobile_app_profiles_icon_file_id_tenant_id_mobile_app_files FOREIGN KEY(icon_file_id,
            tenant_id) REFERENCES mobile_app_files (id, tenant_id),
        CONSTRAINT fk_mobile_app_profiles_theme_id_themes FOREIGN KEY(theme_id) REFERENCES themes (id),
        CONSTRAINT uq_mobile_app_profiles_ref_tenant UNIQUE (id, tenant_id),
        CONSTRAINT uq_mobile_app_profiles_institution UNIQUE (institution_id),
        CONSTRAINT uq_mobile_app_profiles_bundle UNIQUE (bundle_id),
        CONSTRAINT ck_mobile_app_profiles_app_name CHECK (<app_name,30>),
        CONSTRAINT ck_mobile_app_profiles_short_name CHECK (<short_name,12>),
        CONSTRAINT ck_mobile_app_profiles_bundle_id CHECK (bundle_id ~ '^[a-z][a-z0-9]*(\.[a-z][a-z0-9_]*){2,}$'
            AND length(bundle_id) <= 155),
        CONSTRAINT ck_mobile_app_profiles_locales CHECK (cardinality(locales) BETWEEN 1 AND 10 AND
            default_locale = ANY (locales)),
        CONSTRAINT ck_mobile_app_profiles_platforms CHECK (cardinality(platforms) BETWEEN 1 AND 2 AND platforms
            <@ ARRAY['ios', 'android']::text[] AND (cardinality(platforms) = 1 OR platforms[1] <>
            platforms[2])),
        CONSTRAINT ck_mobile_app_profiles_store_fingerprint CHECK (store_fingerprint_sha256 ~ '^[0-9a-f]{64}$'),
        CONSTRAINT ck_mobile_app_profiles_status CHECK (status IN ('draft', 'active', 'retired')),
        CONSTRAINT ck_mobile_app_profiles_times CHECK (updated_at >= created_at),
        CONSTRAINT fk_mobile_app_profiles_tenant_id_tenants FOREIGN KEY(tenant_id) REFERENCES tenants (id)
    )""")
    _sql("""CREATE TABLE mobile_app_signing_keys (
        profile_id VARCHAR(128) NOT NULL,
        platform VARCHAR(16) NOT NULL,
        key_id VARCHAR(128) NOT NULL,
        fingerprint_sha256 VARCHAR(64) NOT NULL,
        certificate BYTEA NOT NULL,
        status VARCHAR(16) NOT NULL,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL,
        rotated_at TIMESTAMP WITH TIME ZONE,
        id VARCHAR(128) NOT NULL,
        tenant_id VARCHAR(128) NOT NULL,
        CONSTRAINT pk_mobile_app_signing_keys PRIMARY KEY (id),
        CONSTRAINT fk_mobile_app_signing_keys_profile_id_tenant_id_mobile__2874 FOREIGN KEY(profile_id,
            tenant_id) REFERENCES mobile_app_profiles (id, tenant_id),
        CONSTRAINT uq_mobile_app_signing_keys_ref_tenant UNIQUE (id, tenant_id),
        CONSTRAINT uq_mobile_app_signing_keys_key UNIQUE (tenant_id, key_id),
        CONSTRAINT ck_mobile_app_signing_keys_platform CHECK (platform IN ('ios', 'android')),
        CONSTRAINT ck_mobile_app_signing_keys_fingerprint CHECK (fingerprint_sha256 ~ '^[0-9a-f]{64}$'),
        CONSTRAINT ck_mobile_app_signing_keys_status CHECK (status IN ('active', 'rotated', 'revoked')),
        CONSTRAINT ck_mobile_app_signing_keys_ended CHECK ((status = 'active') = (rotated_at IS NULL) AND
            rotated_at >= created_at),
        CONSTRAINT fk_mobile_app_signing_keys_tenant_id_tenants FOREIGN KEY(tenant_id) REFERENCES tenants (id)
    )""")
    _sql("""CREATE UNIQUE INDEX uq_mobile_app_signing_keys_active ON mobile_app_signing_keys (profile_id, platform)
            WHERE status = 'active'""")
    _sql(r"""CREATE TABLE mobile_app_builds (
        profile_id VARCHAR(128) NOT NULL,
        platform VARCHAR(16) NOT NULL,
        version VARCHAR(64) NOT NULL,
        build_number INTEGER NOT NULL,
        pwa_version VARCHAR(64) NOT NULL,
        signing_key_id VARCHAR(128) NOT NULL,
        requested_by_staff_profile_id VARCHAR(128) NOT NULL,
        status VARCHAR(16) NOT NULL,
        artifact_file_id VARCHAR(128),
        failure_key VARCHAR(200),
        requested_at TIMESTAMP WITH TIME ZONE NOT NULL,
        finished_at TIMESTAMP WITH TIME ZONE,
        id VARCHAR(128) NOT NULL,
        tenant_id VARCHAR(128) NOT NULL,
        CONSTRAINT pk_mobile_app_builds PRIMARY KEY (id),
        CONSTRAINT fk_mobile_app_builds_profile_id_tenant_id_mobile_app_profiles FOREIGN KEY(profile_id,
            tenant_id) REFERENCES mobile_app_profiles (id, tenant_id),
        CONSTRAINT fk_mobile_app_builds_signing_key_id_tenant_id_mobile_ap_790c FOREIGN KEY(signing_key_id,
            tenant_id) REFERENCES mobile_app_signing_keys (id, tenant_id),
        CONSTRAINT fk_mobile_app_builds_requested_by_staff_profile_id_tena_12cb FOREIGN
            KEY(requested_by_staff_profile_id, tenant_id) REFERENCES role_profiles (id, tenant_id),
        CONSTRAINT fk_mobile_app_builds_artifact_file_id_tenant_id_mobile__f44a FOREIGN KEY(artifact_file_id,
            tenant_id) REFERENCES mobile_app_files (id, tenant_id),
        CONSTRAINT uq_mobile_app_builds_ref_tenant UNIQUE (id, tenant_id),
        CONSTRAINT uq_mobile_app_builds_number UNIQUE (profile_id, platform, build_number),
        CONSTRAINT ck_mobile_app_builds_platform CHECK (platform IN ('ios', 'android')),
        CONSTRAINT ck_mobile_app_builds_versions CHECK (version ~ '^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$'
            AND pwa_version ~ '^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$'),
        CONSTRAINT ck_mobile_app_builds_build_number CHECK (build_number >= 1),
        CONSTRAINT ck_mobile_app_builds_status CHECK (status IN ('queued', 'building', 'succeeded', 'failed',
            'cancelled')),
        CONSTRAINT ck_mobile_app_builds_finished CHECK ((status = 'succeeded') = (artifact_file_id IS NOT NULL)
            AND (status = 'failed') = (failure_key IS NOT NULL) AND (status IN ('queued', 'building')) =
            (finished_at IS NULL) AND finished_at >= requested_at),
        CONSTRAINT fk_mobile_app_builds_tenant_id_tenants FOREIGN KEY(tenant_id) REFERENCES tenants (id)
    )""")
    _sql("""CREATE UNIQUE INDEX uq_mobile_app_builds_under_way ON mobile_app_builds (profile_id, platform) WHERE
            status IN ('queued', 'building')""")
    _sql("""CREATE TABLE mobile_app_listings (
        profile_id VARCHAR(128) NOT NULL,
        platform VARCHAR(16) NOT NULL,
        locale VARCHAR(35) NOT NULL,
        title TEXT NOT NULL,
        short_description TEXT NOT NULL,
        description TEXT NOT NULL,
        privacy_policy_url TEXT NOT NULL,
        support_url TEXT NOT NULL,
        screenshot_file_ids TEXT[] NOT NULL,
        updated_at TIMESTAMP WITH TIME ZONE NOT NULL,
        id VARCHAR(128) NOT NULL,
        tenant_id VARCHAR(128) NOT NULL,
        CONSTRAINT pk_mobile_app_listings PRIMARY KEY (id),
        CONSTRAINT fk_mobile_app_listings_profile_id_tenant_id_mobile_app_profiles FOREIGN KEY(profile_id,
            tenant_id) REFERENCES mobile_app_profiles (id, tenant_id),
        CONSTRAINT uq_mobile_app_listings_place UNIQUE (profile_id, platform, locale),
        CONSTRAINT ck_mobile_app_listings_platform CHECK (platform IN ('ios', 'android')),
        CONSTRAINT ck_mobile_app_listings_texts CHECK (<title,30> AND <short_description,80> AND
            <description,4000>),
        CONSTRAINT ck_mobile_app_listings_urls CHECK (privacy_policy_url ~* '^https://' AND support_url ~*
            '^https://'),
        CONSTRAINT ck_mobile_app_listings_screenshots CHECK (cardinality(screenshot_file_ids) BETWEEN 2 AND 10),
        CONSTRAINT fk_mobile_app_listings_tenant_id_tenants FOREIGN KEY(tenant_id) REFERENCES tenants (id)
    )""")
    _sql("""CREATE TABLE mobile_app_releases (
        build_id VARCHAR(128) NOT NULL,
        platform VARCHAR(16) NOT NULL,
        track VARCHAR(16) NOT NULL,
        store_provider VARCHAR(40) NOT NULL,
        external_release_id VARCHAR(200),
        status VARCHAR(16) NOT NULL,
        submitted_by_staff_profile_id VARCHAR(128),
        submitted_at TIMESTAMP WITH TIME ZONE,
        released_at TIMESTAMP WITH TIME ZONE,
        rejection_reason TEXT,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL,
        id VARCHAR(128) NOT NULL,
        tenant_id VARCHAR(128) NOT NULL,
        CONSTRAINT pk_mobile_app_releases PRIMARY KEY (id),
        CONSTRAINT fk_mobile_app_releases_build_id_tenant_id_mobile_app_builds FOREIGN KEY(build_id, tenant_id)
            REFERENCES mobile_app_builds (id, tenant_id),
        CONSTRAINT fk_mobile_app_releases_submitted_by_staff_profile_id_te_b10c FOREIGN
            KEY(submitted_by_staff_profile_id, tenant_id) REFERENCES role_profiles (id, tenant_id),
        CONSTRAINT ck_mobile_app_releases_platform CHECK (platform IN ('ios', 'android')),
        CONSTRAINT ck_mobile_app_releases_track CHECK (track IN ('internal', 'beta', 'production')),
        CONSTRAINT ck_mobile_app_releases_store_provider CHECK (store_provider ~ '^[a-z][a-z0-9_]{1,39}$'),
        CONSTRAINT ck_mobile_app_releases_status CHECK (status IN ('ready', 'submitted', 'in_review',
            'released', 'rejected', 'withdrawn')),
        CONSTRAINT ck_mobile_app_releases_submitted CHECK ((status = 'ready') = (submitted_by_staff_profile_id
            IS NULL) AND (status = 'ready') = (submitted_at IS NULL)),
        CONSTRAINT ck_mobile_app_releases_released CHECK ((status = 'released') = (released_at IS NOT NULL) AND
            released_at >= submitted_at),
        CONSTRAINT ck_mobile_app_releases_rejected CHECK ((status = 'rejected') = (rejection_reason IS NOT
            NULL)),
        CONSTRAINT fk_mobile_app_releases_tenant_id_tenants FOREIGN KEY(tenant_id) REFERENCES tenants (id)
    )""")
    _sql("""CREATE UNIQUE INDEX uq_mobile_app_releases_track ON mobile_app_releases (build_id, track) WHERE status
            IN ('ready', 'submitted', 'in_review', 'released')""")
    for table in TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON {table} USING (tenant_id = current_setting('app.tenant_id', true)) "
            "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
        )
        op.execute(f"GRANT SELECT ON {table} TO nexus_app")
    op.execute(
        "GRANT UPDATE (app_name, short_name, default_locale, status, updated_at) ON mobile_app_profiles TO nexus_app"
    )
    op.execute("GRANT INSERT, UPDATE (status, rotated_at) ON mobile_app_signing_keys TO nexus_app")
    # The app asks for builds and stops them; only the build commands can give one a result (NEX-699).
    op.execute("GRANT INSERT, UPDATE (status, finished_at) ON mobile_app_builds TO nexus_app")
    op.execute(
        "GRANT UPDATE (title, short_description, description, privacy_policy_url, support_url, updated_at) "
        "ON mobile_app_listings TO nexus_app"
    )
    op.execute(
        "GRANT INSERT, UPDATE (status, submitted_by_staff_profile_id, submitted_at) ON mobile_app_releases TO nexus_app"
    )


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_table(table)
