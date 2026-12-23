"""M74 BI & reporting, and how fee payments are split over invoices (NEX-687)."""

import re
from collections.abc import Sequence

from alembic import op

revision: str = "0135_reporting"
down_revision: str | None = "0134_group_console"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLES = (
    "report_definitions",
    "report_runs",
    "report_schedules",
    "report_dashboards",
    "report_drafts",
    "fee_payment_allocations",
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
    _sql("""CREATE TABLE report_definitions (
        id VARCHAR(128) NOT NULL,
        tenant_id VARCHAR(128) NOT NULL,
        dataset_code VARCHAR(64) NOT NULL,
        columns VARCHAR(64)[] NOT NULL,
        filters JSONB NOT NULL,
        group_by VARCHAR(64)[] NOT NULL,
        aggregates JSONB NOT NULL,
        sort JSONB NOT NULL,
        owner_staff_profile_id VARCHAR(128) NOT NULL,
        name TEXT NOT NULL,
        visibility VARCHAR(16) NOT NULL,
        shared_role_ids VARCHAR(128)[] NOT NULL,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL,
        updated_at TIMESTAMP WITH TIME ZONE NOT NULL,
        CONSTRAINT pk_report_definitions PRIMARY KEY (id),
        CONSTRAINT fk_report_definitions_owner_staff_profile_id_tenant_id__3205 FOREIGN
            KEY(owner_staff_profile_id, tenant_id) REFERENCES role_profiles (id, tenant_id),
        CONSTRAINT uq_report_definitions_ref_tenant UNIQUE (id, tenant_id),
        CONSTRAINT ck_report_definitions_name CHECK (<name,200>),
        CONSTRAINT ck_report_definitions_dataset CHECK (dataset_code ~ '^[a-z][a-z0-9_]{2,63}$'),
        CONSTRAINT ck_report_definitions_shape CHECK (cardinality(columns) BETWEEN 1 AND 30 AND group_by <@
            columns AND cardinality(group_by) <= 3 AND jsonb_array_length(filters) <= 10 AND
            jsonb_array_length(aggregates) <= 10 AND jsonb_array_length(sort) <= 3),
        CONSTRAINT ck_report_definitions_visibility CHECK (visibility IN ('private', 'shared')),
        CONSTRAINT ck_report_definitions_shared CHECK ((visibility = 'shared') = (cardinality(shared_role_ids) >
            0) AND cardinality(shared_role_ids) <= 20),
        CONSTRAINT ck_report_definitions_updated CHECK (updated_at >= created_at),
        CONSTRAINT fk_report_definitions_tenant_id_tenants FOREIGN KEY(tenant_id) REFERENCES tenants (id)
    )""")
    _sql("""CREATE INDEX ix_report_definitions_owner ON report_definitions (tenant_id, owner_staff_profile_id)""")
    _sql("""CREATE TABLE report_runs (
        report_id VARCHAR(128) NOT NULL,
        requested_by_staff_profile_id VARCHAR(128) NOT NULL,
        status VARCHAR(16) NOT NULL,
        format VARCHAR(8) NOT NULL,
        row_count INTEGER,
        file_id VARCHAR(128),
        storage_key TEXT,
        error_code VARCHAR(60),
        started_at TIMESTAMP WITH TIME ZONE,
        finished_at TIMESTAMP WITH TIME ZONE,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL,
        id VARCHAR(128) NOT NULL,
        tenant_id VARCHAR(128) NOT NULL,
        CONSTRAINT pk_report_runs PRIMARY KEY (id),
        CONSTRAINT fk_report_runs_requested_by_staff_profile_id_tenant_id__e1a6 FOREIGN
            KEY(requested_by_staff_profile_id, tenant_id) REFERENCES role_profiles (id, tenant_id),
        CONSTRAINT ck_report_runs_status CHECK (status IN ('queued', 'running', 'succeeded', 'failed')),
        CONSTRAINT ck_report_runs_format CHECK (format IN ('screen', 'csv', 'xlsx', 'pdf')),
        CONSTRAINT ck_report_runs_rows CHECK ((status = 'succeeded') = (row_count IS NOT NULL) AND row_count >=
            0),
        CONSTRAINT ck_report_runs_file CHECK ((status = 'succeeded' AND format <> 'screen') = (file_id IS NOT
            NULL)),
        CONSTRAINT ck_report_runs_storage CHECK (storage_key IS NULL OR file_id IS NOT NULL),
        CONSTRAINT ck_report_runs_error CHECK ((status = 'failed') = (error_code IS NOT NULL)),
        CONSTRAINT ck_report_runs_started CHECK ((status <> 'queued') = (started_at IS NOT NULL)),
        CONSTRAINT ck_report_runs_finished CHECK ((status IN ('succeeded', 'failed')) = (finished_at IS NOT
            NULL)),
        CONSTRAINT ck_report_runs_order CHECK (finished_at >= started_at),
        CONSTRAINT fk_report_runs_tenant_id_tenants FOREIGN KEY(tenant_id) REFERENCES tenants (id)
    )""")
    _sql("""CREATE INDEX ix_report_runs_open ON report_runs (tenant_id, created_at) WHERE status IN ('queued',
            'running') OR storage_key IS NOT NULL""")
    _sql("""CREATE INDEX ix_report_runs_person ON report_runs (tenant_id, requested_by_staff_profile_id, created_at)""")
    _sql("""CREATE TABLE report_schedules (
        report_id VARCHAR(128) NOT NULL,
        frequency VARCHAR(8) NOT NULL,
        weekday SMALLINT,
        day_of_month SMALLINT,
        time_of_day VARCHAR(5) NOT NULL,
        time_zone VARCHAR(64) NOT NULL,
        recipient_staff_profile_ids VARCHAR(128)[] NOT NULL,
        format VARCHAR(8) NOT NULL,
        active BOOLEAN NOT NULL,
        next_run_at TIMESTAMP WITH TIME ZONE,
        created_by_staff_profile_id VARCHAR(128) NOT NULL,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL,
        id VARCHAR(128) NOT NULL,
        tenant_id VARCHAR(128) NOT NULL,
        CONSTRAINT pk_report_schedules PRIMARY KEY (id),
        CONSTRAINT fk_report_schedules_created_by_staff_profile_id_tenant__e401 FOREIGN
            KEY(created_by_staff_profile_id, tenant_id) REFERENCES role_profiles (id, tenant_id),
        CONSTRAINT fk_report_schedules_report_id_tenant_id_report_definitions FOREIGN KEY(report_id, tenant_id)
            REFERENCES report_definitions (id, tenant_id),
        CONSTRAINT ck_report_schedules_frequency CHECK (frequency IN ('daily', 'weekly', 'monthly')),
        CONSTRAINT ck_report_schedules_weekday CHECK ((frequency = 'weekly') = (weekday IS NOT NULL) AND weekday
            BETWEEN 0 AND 6),
        CONSTRAINT ck_report_schedules_month_day CHECK ((frequency = 'monthly') = (day_of_month IS NOT NULL) AND
            day_of_month BETWEEN 1 AND 28),
        CONSTRAINT ck_report_schedules_time CHECK (time_of_day ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
        CONSTRAINT ck_report_schedules_recipients CHECK (cardinality(recipient_staff_profile_ids) BETWEEN 1 AND
            20),
        CONSTRAINT ck_report_schedules_format CHECK (format IN ('csv', 'xlsx', 'pdf')),
        CONSTRAINT ck_report_schedules_next CHECK (active = (next_run_at IS NOT NULL)),
        CONSTRAINT fk_report_schedules_tenant_id_tenants FOREIGN KEY(tenant_id) REFERENCES tenants (id)
    )""")
    _sql("""CREATE INDEX ix_report_schedules_due ON report_schedules (tenant_id, next_run_at) WHERE active""")
    _sql("""CREATE TABLE report_dashboards (
        tiles JSONB NOT NULL,
        embed_origins TEXT[] NOT NULL,
        id VARCHAR(128) NOT NULL,
        tenant_id VARCHAR(128) NOT NULL,
        owner_staff_profile_id VARCHAR(128) NOT NULL,
        name TEXT NOT NULL,
        visibility VARCHAR(16) NOT NULL,
        shared_role_ids VARCHAR(128)[] NOT NULL,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL,
        updated_at TIMESTAMP WITH TIME ZONE NOT NULL,
        CONSTRAINT pk_report_dashboards PRIMARY KEY (id),
        CONSTRAINT fk_report_dashboards_owner_staff_profile_id_tenant_id_r_3936 FOREIGN
            KEY(owner_staff_profile_id, tenant_id) REFERENCES role_profiles (id, tenant_id),
        CONSTRAINT ck_report_dashboards_name CHECK (<name,200>),
        CONSTRAINT ck_report_dashboards_tiles CHECK (jsonb_typeof(tiles) = 'array' AND jsonb_array_length(tiles)
            <= 24),
        CONSTRAINT ck_report_dashboards_visibility CHECK (visibility IN ('private', 'shared')),
        CONSTRAINT ck_report_dashboards_shared CHECK ((visibility = 'shared') = (cardinality(shared_role_ids) >
            0) AND cardinality(shared_role_ids) <= 20),
        CONSTRAINT ck_report_dashboards_origins CHECK (cardinality(embed_origins) <= 5),
        CONSTRAINT ck_report_dashboards_updated CHECK (updated_at >= created_at),
        CONSTRAINT fk_report_dashboards_tenant_id_tenants FOREIGN KEY(tenant_id) REFERENCES tenants (id)
    )""")
    _sql("""CREATE INDEX ix_report_dashboards_owner ON report_dashboards (tenant_id, owner_staff_profile_id)""")
    _sql("""CREATE TABLE report_drafts (
        asked_by_staff_profile_id VARCHAR(128) NOT NULL,
        question TEXT NOT NULL,
        reasons TEXT[] NOT NULL,
        decision VARCHAR(16) NOT NULL,
        decided_by_staff_profile_id VARCHAR(128),
        decided_at TIMESTAMP WITH TIME ZONE,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL,
        id VARCHAR(128) NOT NULL,
        tenant_id VARCHAR(128) NOT NULL,
        dataset_code VARCHAR(64) NOT NULL,
        columns VARCHAR(64)[] NOT NULL,
        filters JSONB NOT NULL,
        group_by VARCHAR(64)[] NOT NULL,
        aggregates JSONB NOT NULL,
        sort JSONB NOT NULL,
        CONSTRAINT pk_report_drafts PRIMARY KEY (id),
        CONSTRAINT fk_report_drafts_asked_by_staff_profile_id_tenant_id_ro_f2d6 FOREIGN
            KEY(asked_by_staff_profile_id, tenant_id) REFERENCES role_profiles (id, tenant_id),
        CONSTRAINT fk_report_drafts_decided_by_staff_profile_id_tenant_id__29a0 FOREIGN
            KEY(decided_by_staff_profile_id, tenant_id) REFERENCES role_profiles (id, tenant_id),
        CONSTRAINT ck_report_drafts_question CHECK (<question,500>),
        CONSTRAINT ck_report_drafts_dataset CHECK (dataset_code ~ '^[a-z][a-z0-9_]{2,63}$'),
        CONSTRAINT ck_report_drafts_shape CHECK (cardinality(columns) BETWEEN 1 AND 30 AND group_by <@ columns
            AND cardinality(group_by) <= 3 AND jsonb_array_length(filters) <= 10 AND
            jsonb_array_length(aggregates) <= 10 AND jsonb_array_length(sort) <= 3),
        CONSTRAINT ck_report_drafts_reasons CHECK (cardinality(reasons) BETWEEN 1 AND 5),
        CONSTRAINT ck_report_drafts_decision CHECK (decision IN ('pending', 'accepted', 'edited', 'rejected')),
        CONSTRAINT ck_report_drafts_decided CHECK ((decision <> 'pending') = (decided_by_staff_profile_id IS NOT
            NULL) AND (decision <> 'pending') = (decided_at IS NOT NULL)),
        CONSTRAINT fk_report_drafts_tenant_id_tenants FOREIGN KEY(tenant_id) REFERENCES tenants (id)
    )""")
    _sql("""CREATE TABLE fee_payment_allocations (
        payment_id VARCHAR(128) NOT NULL,
        invoice_id VARCHAR(128) NOT NULL,
        tenant_id VARCHAR(128) NOT NULL,
        amount BIGINT NOT NULL,
        CONSTRAINT pk_fee_payment_allocations PRIMARY KEY (payment_id, invoice_id),
        CONSTRAINT fk_fee_payment_allocations_payment_id_tenant_id_fee_payments FOREIGN KEY(payment_id,
            tenant_id) REFERENCES fee_payments (id, tenant_id),
        CONSTRAINT fk_fee_payment_allocations_invoice_id_tenant_id_fee_invoices FOREIGN KEY(invoice_id,
            tenant_id) REFERENCES fee_invoices (id, tenant_id),
        CONSTRAINT ck_fee_payment_allocations_amount CHECK (amount > 0),
        CONSTRAINT fk_fee_payment_allocations_tenant_id_tenants FOREIGN KEY(tenant_id) REFERENCES tenants (id)
    )""")
    _sql("""CREATE INDEX ix_fee_payment_allocations_invoice ON fee_payment_allocations (tenant_id, invoice_id)""")
    for table in TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON {table} USING (tenant_id = current_setting('app.tenant_id', true)) "
            "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
        )
        op.execute(f"GRANT SELECT ON {table} TO nexus_app")
    op.execute("GRANT INSERT, DELETE ON report_definitions, report_schedules, report_dashboards TO nexus_app")
    op.execute("GRANT INSERT ON report_runs, fee_payment_allocations TO nexus_app")
    op.execute(
        "GRANT UPDATE (name, dataset_code, columns, filters, group_by, aggregates, sort, visibility, shared_role_ids, "
        "updated_at) ON report_definitions TO nexus_app"
    )
    op.execute(
        "GRANT UPDATE (status, row_count, file_id, storage_key, error_code, started_at, finished_at) "
        "ON report_runs TO nexus_app"
    )
    op.execute(
        "GRANT UPDATE (report_id, frequency, weekday, day_of_month, time_of_day, time_zone, "
        "recipient_staff_profile_ids, format, active, next_run_at) ON report_schedules TO nexus_app"
    )
    op.execute(
        "GRANT UPDATE (name, tiles, visibility, shared_role_ids, embed_origins, updated_at) "
        "ON report_dashboards TO nexus_app"
    )
    op.execute("GRANT UPDATE (decision, decided_by_staff_profile_id, decided_at) ON report_drafts TO nexus_app")


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_table(table)
