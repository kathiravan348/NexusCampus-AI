"""M75 LTI 1.3: tools, the assessments they may fill in, and their last scores (NEX-693, D293)."""

import re
from collections.abc import Sequence

from alembic import op

revision: str = "0141_lti"
down_revision: str | None = "0140_webhook_worker"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLES = (
    "lti_tools",
    "lti_line_items",
    "lti_scores",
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
    _sql("""CREATE TABLE lti_tools (
        connection_id VARCHAR(128) NOT NULL,
        client_id VARCHAR(48) NOT NULL,
        login_url TEXT NOT NULL,
        launch_url TEXT NOT NULL,
        jwks_url TEXT NOT NULL,
        redirect_urls TEXT[] NOT NULL,
        subject_offering_ids TEXT[] NOT NULL,
        shares_names BOOLEAN NOT NULL,
        responsible_staff_profile_id VARCHAR(128) NOT NULL,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL,
        id VARCHAR(128) NOT NULL,
        tenant_id VARCHAR(128) NOT NULL,
        CONSTRAINT pk_lti_tools PRIMARY KEY (id),
        CONSTRAINT fk_lti_tools_connection_id_tenant_id_integration_connections FOREIGN KEY(connection_id,
            tenant_id) REFERENCES integration_connections (id, tenant_id),
        CONSTRAINT fk_lti_tools_responsible_staff_profile_id_tenant_id_rol_949b FOREIGN
            KEY(responsible_staff_profile_id, tenant_id) REFERENCES role_profiles (id, tenant_id),
        CONSTRAINT uq_lti_tools_ref_tenant UNIQUE (id, tenant_id),
        CONSTRAINT uq_lti_tools_connection UNIQUE (tenant_id, connection_id),
        CONSTRAINT uq_lti_tools_client_id UNIQUE (client_id),
        CONSTRAINT ck_lti_tools_client_id CHECK (client_id ~ '^nxl_[a-z0-9]{16,40}$'),
        CONSTRAINT ck_lti_tools_login_url CHECK (login_url ~ '^https://' AND length(login_url) <= 2048),
        CONSTRAINT ck_lti_tools_launch_url CHECK (launch_url ~ '^https://' AND length(launch_url) <= 2048),
        CONSTRAINT ck_lti_tools_jwks_url CHECK (jwks_url ~ '^https://' AND length(jwks_url) <= 2048),
        CONSTRAINT ck_lti_tools_redirect_urls CHECK (cardinality(redirect_urls) BETWEEN 1 AND 10),
        CONSTRAINT ck_lti_tools_offerings CHECK (cardinality(subject_offering_ids) BETWEEN 1 AND 500),
        CONSTRAINT fk_lti_tools_tenant_id_tenants FOREIGN KEY(tenant_id) REFERENCES tenants (id)
    )""")
    _sql("""CREATE TABLE lti_line_items (
        tool_id VARCHAR(128) NOT NULL,
        assessment_id VARCHAR(128) NOT NULL,
        id VARCHAR(128) NOT NULL,
        tenant_id VARCHAR(128) NOT NULL,
        CONSTRAINT pk_lti_line_items PRIMARY KEY (id),
        CONSTRAINT fk_lti_line_items_tool_id_tenant_id_lti_tools FOREIGN KEY(tool_id, tenant_id) REFERENCES
            lti_tools (id, tenant_id),
        CONSTRAINT fk_lti_line_items_assessment_id_tenant_id_assessments FOREIGN KEY(assessment_id, tenant_id)
            REFERENCES assessments (id, tenant_id),
        CONSTRAINT uq_lti_line_items_assessment UNIQUE (tenant_id, assessment_id),
        CONSTRAINT fk_lti_line_items_tenant_id_tenants FOREIGN KEY(tenant_id) REFERENCES tenants (id)
    )""")
    _sql("""CREATE INDEX ix_lti_line_items_tool ON lti_line_items (tenant_id, tool_id)""")
    _sql("""CREATE TABLE lti_scores (
        tenant_id VARCHAR(128) NOT NULL,
        assessment_id VARCHAR(128) NOT NULL,
        learner_id VARCHAR(128) NOT NULL,
        scored_at TIMESTAMP WITH TIME ZONE NOT NULL,
        entered_at TIMESTAMP WITH TIME ZONE NOT NULL,
        CONSTRAINT pk_lti_scores PRIMARY KEY (tenant_id, assessment_id, learner_id),
        CONSTRAINT fk_lti_scores_assessment_id_tenant_id_assessments FOREIGN KEY(assessment_id, tenant_id)
            REFERENCES assessments (id, tenant_id),
        CONSTRAINT fk_lti_scores_learner_id_tenant_id_learners FOREIGN KEY(learner_id, tenant_id) REFERENCES
            learners (id, tenant_id),
        CONSTRAINT fk_lti_scores_tenant_id_tenants FOREIGN KEY(tenant_id) REFERENCES tenants (id)
    )""")
    for table in TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON {table} USING (tenant_id = current_setting('app.tenant_id', true)) "
            "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
        )
        op.execute(f"GRANT SELECT ON {table} TO nexus_app")
    op.execute("GRANT DELETE ON lti_tools, lti_line_items, lti_scores TO nexus_app")
    op.execute("GRANT INSERT, UPDATE ON lti_scores TO nexus_app")
    op.execute(
        "CREATE FUNCTION nexus_lti_tool_tenant(wanted text) RETURNS TABLE (id varchar, tenant_id varchar) "
        "LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ "
        "SELECT t.id, t.tenant_id FROM lti_tools t WHERE t.client_id = wanted $$"
    )
    op.execute("REVOKE ALL ON FUNCTION nexus_lti_tool_tenant(text) FROM PUBLIC")
    op.execute("GRANT EXECUTE ON FUNCTION nexus_lti_tool_tenant(text) TO nexus_app")


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_table(table)
    op.execute("DROP FUNCTION nexus_lti_tool_tenant(text)")
