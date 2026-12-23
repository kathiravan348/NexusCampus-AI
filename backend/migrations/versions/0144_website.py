"""M78 websites, pages and AI drafts (NEX-696, D296)."""

import re
from collections.abc import Sequence

from alembic import op

revision: str = "0144_website"
down_revision: str | None = "0143_extension_packages"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLES = (
    "websites",
    "website_pages",
    "website_page_drafts",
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
    _sql(r"""CREATE TABLE websites (
        institution_id VARCHAR(128) NOT NULL,
        name TEXT NOT NULL,
        default_locale VARCHAR(35) NOT NULL,
        locales TEXT[] NOT NULL,
        custom_domain VARCHAR(253),
        domain_verified_at TIMESTAMP WITH TIME ZONE,
        theme_id VARCHAR(128) NOT NULL,
        status VARCHAR(16) NOT NULL,
        published_at TIMESTAMP WITH TIME ZONE,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL,
        id VARCHAR(128) NOT NULL,
        tenant_id VARCHAR(128) NOT NULL,
        CONSTRAINT pk_websites PRIMARY KEY (id),
        CONSTRAINT fk_websites_institution_id_tenant_id_institutions FOREIGN KEY(institution_id, tenant_id)
            REFERENCES institutions (id, tenant_id),
        CONSTRAINT fk_websites_theme_id_themes FOREIGN KEY(theme_id) REFERENCES themes (id),
        CONSTRAINT uq_websites_ref_tenant UNIQUE (id, tenant_id),
        CONSTRAINT uq_websites_domain UNIQUE (tenant_id, custom_domain),
        CONSTRAINT ck_websites_name CHECK (<name,200>),
        CONSTRAINT ck_websites_locales CHECK (cardinality(locales) BETWEEN 1 AND 10 AND default_locale = ANY
            (locales)),
        CONSTRAINT ck_websites_domain CHECK (custom_domain ~ '^([a-z0-9-]{1,63}\.)+[a-z]{2,63}$' AND
            length(custom_domain) BETWEEN 4 AND 253),
        CONSTRAINT ck_websites_domain_verified CHECK (domain_verified_at IS NULL OR custom_domain IS NOT NULL),
        CONSTRAINT ck_websites_status CHECK (status IN ('draft', 'published', 'offline')),
        CONSTRAINT ck_websites_published CHECK ((status = 'published') = (published_at IS NOT NULL)),
        CONSTRAINT fk_websites_tenant_id_tenants FOREIGN KEY(tenant_id) REFERENCES tenants (id)
    )""")
    _sql("""CREATE UNIQUE INDEX uq_websites_verified_domain ON websites (custom_domain) WHERE domain_verified_at IS
            NOT NULL""")
    _sql("""CREATE TABLE website_pages (
        site_id VARCHAR(128) NOT NULL,
        locale VARCHAR(35) NOT NULL,
        kind VARCHAR(24) NOT NULL,
        path VARCHAR(200) NOT NULL,
        title TEXT NOT NULL,
        blocks JSONB NOT NULL,
        seo JSONB NOT NULL,
        status VARCHAR(16) NOT NULL,
        version INTEGER NOT NULL,
        published_at TIMESTAMP WITH TIME ZONE,
        published_by_staff_profile_id VARCHAR(128),
        updated_at TIMESTAMP WITH TIME ZONE NOT NULL,
        id VARCHAR(128) NOT NULL,
        tenant_id VARCHAR(128) NOT NULL,
        CONSTRAINT pk_website_pages PRIMARY KEY (id),
        CONSTRAINT fk_website_pages_site_id_tenant_id_websites FOREIGN KEY(site_id, tenant_id) REFERENCES
            websites (id, tenant_id),
        CONSTRAINT fk_website_pages_published_by_staff_profile_id_tenant_i_562a FOREIGN
            KEY(published_by_staff_profile_id, tenant_id) REFERENCES role_profiles (id, tenant_id),
        CONSTRAINT uq_website_pages_ref_tenant UNIQUE (id, tenant_id),
        CONSTRAINT uq_website_pages_version UNIQUE (site_id, locale, path, version),
        CONSTRAINT ck_website_pages_kind CHECK (kind IN ('standard', 'admissions_landing', 'news')),
        CONSTRAINT ck_website_pages_path CHECK (path ~
            '^/([a-z0-9]+(-[a-z0-9]+)*(/[a-z0-9]+(-[a-z0-9]+)*){0,3})?$' AND length(path) <= 200),
        CONSTRAINT ck_website_pages_title CHECK (<title,200>),
        CONSTRAINT ck_website_pages_blocks CHECK (jsonb_typeof(blocks) = 'array' AND jsonb_array_length(blocks)
            <= 100),
        CONSTRAINT ck_website_pages_form CHECK (jsonb_array_length(jsonb_path_query_array(blocks, '$[*] ?
            (@.type == "enquiry_form")')) = CASE WHEN kind = 'admissions_landing' THEN 1 ELSE 0 END),
        CONSTRAINT ck_website_pages_seo CHECK (jsonb_typeof(seo) = 'object'),
        CONSTRAINT ck_website_pages_status CHECK (status IN ('draft', 'published', 'archived')),
        CONSTRAINT ck_website_pages_version CHECK (version >= 1),
        CONSTRAINT ck_website_pages_published CHECK ((status = 'published') = (published_at IS NOT NULL) AND
            (status = 'published') = (published_by_staff_profile_id IS NOT NULL)),
        CONSTRAINT fk_website_pages_tenant_id_tenants FOREIGN KEY(tenant_id) REFERENCES tenants (id)
    )""")
    _sql("""CREATE UNIQUE INDEX uq_website_pages_place ON website_pages (site_id, locale, path, status) WHERE status
            <> 'archived'""")
    _sql("""CREATE TABLE website_page_drafts (
        site_id VARCHAR(128) NOT NULL,
        page_id VARCHAR(128),
        locale VARCHAR(35) NOT NULL,
        target VARCHAR(16) NOT NULL,
        proposed_title TEXT,
        proposed_blocks JSONB NOT NULL,
        proposed_seo JSONB,
        reasons TEXT[] NOT NULL,
        decision VARCHAR(16) NOT NULL,
        decided_by_staff_profile_id VARCHAR(128),
        decided_at TIMESTAMP WITH TIME ZONE,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL,
        id VARCHAR(128) NOT NULL,
        tenant_id VARCHAR(128) NOT NULL,
        CONSTRAINT pk_website_page_drafts PRIMARY KEY (id),
        CONSTRAINT fk_website_page_drafts_site_id_tenant_id_websites FOREIGN KEY(site_id, tenant_id) REFERENCES
            websites (id, tenant_id),
        CONSTRAINT fk_website_page_drafts_decided_by_staff_profile_id_tena_d123 FOREIGN
            KEY(decided_by_staff_profile_id, tenant_id) REFERENCES role_profiles (id, tenant_id),
        CONSTRAINT ck_website_page_drafts_target CHECK (target IN ('page', 'block_copy', 'seo')),
        CONSTRAINT ck_website_page_drafts_title CHECK (<proposed_title,200>),
        CONSTRAINT ck_website_page_drafts_blocks CHECK (jsonb_typeof(proposed_blocks) = 'array' AND
            jsonb_array_length(proposed_blocks) <= 50),
        CONSTRAINT ck_website_page_drafts_content CHECK (CASE WHEN target = 'seo' THEN proposed_seo IS NOT NULL
            ELSE proposed_blocks <> '[]'::jsonb END),
        CONSTRAINT ck_website_page_drafts_reasons CHECK (cardinality(reasons) BETWEEN 1 AND 5),
        CONSTRAINT ck_website_page_drafts_decision CHECK (decision IN ('pending', 'accepted', 'dismissed')),
        CONSTRAINT ck_website_page_drafts_decided CHECK ((decision = 'pending') = (decided_by_staff_profile_id
            IS NULL) AND (decision = 'pending') = (decided_at IS NULL)),
        CONSTRAINT ck_website_page_drafts_decided_order CHECK (decided_at >= created_at),
        CONSTRAINT fk_website_page_drafts_tenant_id_tenants FOREIGN KEY(tenant_id) REFERENCES tenants (id)
    )""")
    _sql("""CREATE INDEX ix_website_page_drafts_site ON website_page_drafts (site_id)""")
    for table in TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON {table} USING (tenant_id = current_setting('app.tenant_id', true)) "
            "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
        )
        op.execute(f"GRANT SELECT ON {table} TO nexus_app")
    op.execute("GRANT UPDATE (custom_domain, domain_verified_at, status, published_at) ON websites TO nexus_app")
    op.execute("GRANT INSERT, DELETE ON website_pages TO nexus_app")
    op.execute(
        "GRANT UPDATE (title, blocks, seo, status, published_at, published_by_staff_profile_id, updated_at) "
        "ON website_pages TO nexus_app"
    )
    # What was ever published is kept as it was: it can only be archived, and only a draft can be thrown away.
    op.execute("""
        CREATE FUNCTION nexus_website_page_keep() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
        BEGIN
            IF OLD.status <> 'draft' AND (NEW.status = 'draft' OR (OLD.status = 'archived' AND NEW.status <> 'archived')
                OR (OLD.title, OLD.blocks, OLD.seo) IS DISTINCT FROM (NEW.title, NEW.blocks, NEW.seo)) THEN
                RAISE EXCEPTION 'a published page never changes';
            END IF;
            RETURN NEW;
        END $$""")
    op.execute(
        "CREATE TRIGGER website_pages_keep BEFORE UPDATE ON website_pages "
        "FOR EACH ROW EXECUTE FUNCTION nexus_website_page_keep()"
    )
    # An institution gets its public enquiry form with its first admissions page (NEX-696).
    op.execute("GRANT INSERT ON enquiry_forms TO nexus_app")
    op.execute(
        "CREATE POLICY only_drafts_go ON website_pages AS RESTRICTIVE FOR DELETE TO nexus_app USING (status = 'draft')"
    )
    op.execute(
        "GRANT UPDATE (page_id, decision, decided_by_staff_profile_id, decided_at) ON website_page_drafts TO nexus_app"
    )
    # The app may not mark a name as proved: that is for the domain check (NEX-697).
    op.execute("""
        CREATE FUNCTION nexus_website_domain_reset() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
        BEGIN
            IF NEW.domain_verified_at IS NOT NULL AND current_user = 'nexus_app'
                AND (OLD.domain_verified_at IS DISTINCT FROM NEW.domain_verified_at
                     OR OLD.custom_domain IS DISTINCT FROM NEW.custom_domain) THEN
                RAISE EXCEPTION 'a domain is proved by its check only';
            END IF;
            RETURN NEW;
        END $$""")
    op.execute(
        "CREATE TRIGGER websites_domain BEFORE UPDATE ON websites "
        "FOR EACH ROW EXECUTE FUNCTION nexus_website_domain_reset()"
    )
    # Says only yes or no, and only about names whose owner proved them, or names inside the tenant.
    op.execute("""
        CREATE FUNCTION nexus_website_domain_taken(wanted text, own_site text) RETURNS boolean
        LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
            SELECT EXISTS (
                SELECT 1 FROM public.websites
                WHERE custom_domain = wanted AND id <> own_site
                  AND (domain_verified_at IS NOT NULL
                       OR tenant_id = pg_catalog.current_setting('app.tenant_id', true)))
        $$""")
    op.execute("REVOKE ALL ON FUNCTION nexus_website_domain_taken(text, text) FROM PUBLIC")
    op.execute("GRANT EXECUTE ON FUNCTION nexus_website_domain_taken(text, text) TO nexus_app")


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_table(table)
    op.execute("DROP FUNCTION nexus_website_domain_taken(text, text)")
    op.execute("DROP FUNCTION nexus_website_domain_reset()")
    op.execute("DROP FUNCTION nexus_website_page_keep()")
    op.execute("REVOKE INSERT ON enquiry_forms FROM nexus_app")
