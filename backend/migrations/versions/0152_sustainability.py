"""M81 usage totals, emission factors and carbon reports (NEX-704, D247, D278, D304)."""

import re
from collections.abc import Sequence

from alembic import op

revision: str = "0152_sustainability"
down_revision: str | None = "0151_device_gateway"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLES = (
    "esg_resource_records",
    "esg_emission_factors",
    "esg_carbon_reports",
    "esg_report_drafts",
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
    op.create_unique_constraint(op.f("uq_iot_energy_meters_ref_tenant"), "iot_energy_meters", ["id", "tenant_id"])
    _sql("""CREATE TABLE esg_resource_records (
        institution_id VARCHAR(128) NOT NULL,
        facility_id VARCHAR(128),
        category VARCHAR(16) NOT NULL,
        activity VARCHAR(16) NOT NULL,
        unit VARCHAR(8) NOT NULL,
        quantity DOUBLE PRECISION NOT NULL,
        source VARCHAR(8) NOT NULL,
        meter_id VARCHAR(128),
        participant_count INTEGER,
        period_start DATE NOT NULL,
        period_end DATE NOT NULL,
        recorded_by_staff_profile_id VARCHAR(128),
        created_at TIMESTAMP WITH TIME ZONE NOT NULL,
        id VARCHAR(128) NOT NULL,
        tenant_id VARCHAR(128) NOT NULL,
        CONSTRAINT pk_esg_resource_records PRIMARY KEY (id),
        CONSTRAINT fk_esg_resource_records_institution_id_tenant_id_institutions FOREIGN KEY(institution_id,
            tenant_id) REFERENCES institutions (id, tenant_id),
        CONSTRAINT fk_esg_resource_records_facility_id_tenant_id_rooms FOREIGN KEY(facility_id, tenant_id)
            REFERENCES rooms (id, tenant_id),
        CONSTRAINT fk_esg_resource_records_meter_id_tenant_id_iot_energy_meters FOREIGN KEY(meter_id, tenant_id)
            REFERENCES iot_energy_meters (id, tenant_id),
        CONSTRAINT fk_esg_resource_records_recorded_by_staff_profile_id_te_77a2 FOREIGN
            KEY(recorded_by_staff_profile_id, tenant_id) REFERENCES role_profiles (id, tenant_id),
        CONSTRAINT uq_esg_resource_records_meter UNIQUE (meter_id, period_start),
        CONSTRAINT ck_esg_resource_records_activity CHECK ((category = 'energy' AND unit = 'kwh' AND activity IN
            ('electricity', 'gas', 'diesel', 'solar_generated')) OR (category = 'water' AND unit = 'litres' AND
            activity IN ('mains', 'borewell', 'rainwater')) OR (category = 'waste' AND unit = 'kg' AND activity
            IN ('landfill', 'recycled', 'composted', 'hazardous')) OR (category = 'travel' AND unit = 'km' AND
            activity IN ('bus', 'car', 'two_wheeler', 'rail', 'air', 'walk_cycle'))),
        CONSTRAINT ck_esg_resource_records_quantity CHECK (quantity BETWEEN 0 AND 1e15),
        CONSTRAINT ck_esg_resource_records_source CHECK (source IN ('meter', 'manual', 'import')),
        CONSTRAINT ck_esg_resource_records_meter CHECK ((meter_id IS NOT NULL) = (source = 'meter')),
        CONSTRAINT ck_esg_resource_records_metered CHECK (source <> 'meter' OR category IN ('energy', 'water')),
        CONSTRAINT ck_esg_resource_records_recorder CHECK ((recorded_by_staff_profile_id IS NULL) = (source =
            'meter')),
        CONSTRAINT ck_esg_resource_records_participants CHECK ((participant_count IS NOT NULL) = (category =
            'travel')),
        CONSTRAINT ck_esg_resource_records_five_people CHECK (participant_count >= 5),
        CONSTRAINT ck_esg_resource_records_period CHECK (period_end BETWEEN period_start AND period_start +
            366),
        CONSTRAINT fk_esg_resource_records_tenant_id_tenants FOREIGN KEY(tenant_id) REFERENCES tenants (id)
    )""")
    _sql("""CREATE INDEX ix_esg_resource_records_tenant ON esg_resource_records (tenant_id, institution_id,
            activity, period_start)""")
    _sql("""CREATE TABLE esg_emission_factors (
        id VARCHAR(128) NOT NULL,
        tenant_id VARCHAR(128),
        activity VARCHAR(16) NOT NULL,
        unit VARCHAR(8) NOT NULL,
        kg_co2e_per_unit DOUBLE PRECISION NOT NULL,
        source_label TEXT NOT NULL,
        valid_from DATE NOT NULL,
        valid_to DATE,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL,
        CONSTRAINT pk_esg_emission_factors PRIMARY KEY (id),
        CONSTRAINT uq_esg_emission_factors_from UNIQUE (tenant_id, activity, valid_from),
        CONSTRAINT ck_esg_emission_factors_unit CHECK ((unit = 'kwh' AND activity IN ('electricity', 'gas',
            'diesel', 'solar_generated')) OR (unit = 'litres' AND activity IN ('mains', 'borewell',
            'rainwater')) OR (unit = 'kg' AND activity IN ('landfill', 'recycled', 'composted', 'hazardous')) OR
            (unit = 'km' AND activity IN ('bus', 'car', 'two_wheeler', 'rail', 'air', 'walk_cycle'))),
        CONSTRAINT ck_esg_emission_factors_amount CHECK (kg_co2e_per_unit BETWEEN 0 AND 1e15),
        CONSTRAINT ck_esg_emission_factors_source_label CHECK (<source_label,200>),
        CONSTRAINT ck_esg_emission_factors_valid_to CHECK (valid_to >= valid_from),
        CONSTRAINT fk_esg_emission_factors_tenant_id_tenants FOREIGN KEY(tenant_id) REFERENCES tenants (id)
    )""")
    _sql("""CREATE INDEX ix_esg_emission_factors_tenant ON esg_emission_factors (tenant_id, activity)""")
    _sql("""CREATE TABLE esg_carbon_reports (
        institution_id VARCHAR(128),
        period_start DATE NOT NULL,
        period_end DATE NOT NULL,
        lines JSONB NOT NULL,
        total_kg_co2e DOUBLE PRECISION NOT NULL,
        narrative TEXT,
        status VARCHAR(16) NOT NULL,
        approved_by_staff_profile_id VARCHAR(128),
        approved_at TIMESTAMP WITH TIME ZONE,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL,
        id VARCHAR(128) NOT NULL,
        tenant_id VARCHAR(128) NOT NULL,
        CONSTRAINT pk_esg_carbon_reports PRIMARY KEY (id),
        CONSTRAINT fk_esg_carbon_reports_institution_id_tenant_id_institutions FOREIGN KEY(institution_id,
            tenant_id) REFERENCES institutions (id, tenant_id),
        CONSTRAINT fk_esg_carbon_reports_approved_by_staff_profile_id_tena_290f FOREIGN
            KEY(approved_by_staff_profile_id, tenant_id) REFERENCES role_profiles (id, tenant_id),
        CONSTRAINT uq_esg_carbon_reports_ref_tenant UNIQUE (id, tenant_id),
        CONSTRAINT ck_esg_carbon_reports_lines CHECK (jsonb_typeof(lines) = 'array' AND
            jsonb_array_length(lines) BETWEEN 1 AND 21),
        CONSTRAINT ck_esg_carbon_reports_total CHECK (total_kg_co2e BETWEEN 0 AND 1e15),
        CONSTRAINT ck_esg_carbon_reports_narrative CHECK (<narrative,4000>),
        CONSTRAINT ck_esg_carbon_reports_status CHECK (status IN ('draft', 'approved', 'withdrawn')),
        CONSTRAINT ck_esg_carbon_reports_approver CHECK ((approved_by_staff_profile_id IS NULL) = (status =
            'draft')),
        CONSTRAINT ck_esg_carbon_reports_approved_at CHECK ((approved_at IS NULL) = (status = 'draft')),
        CONSTRAINT ck_esg_carbon_reports_approved_after CHECK (approved_at >= created_at),
        CONSTRAINT ck_esg_carbon_reports_period CHECK (period_end BETWEEN period_start AND period_start + 366),
        CONSTRAINT fk_esg_carbon_reports_tenant_id_tenants FOREIGN KEY(tenant_id) REFERENCES tenants (id)
    )""")
    _sql("""CREATE INDEX ix_esg_carbon_reports_tenant ON esg_carbon_reports (tenant_id, period_start)""")
    _sql("""CREATE UNIQUE INDEX uq_esg_carbon_reports_live ON esg_carbon_reports (tenant_id,
            coalesce(institution_id, ''), period_start, period_end) WHERE status <> 'withdrawn'""")
    _sql("""CREATE TABLE esg_report_drafts (
        report_id VARCHAR(128) NOT NULL,
        locale VARCHAR(35) NOT NULL,
        proposed_narrative TEXT NOT NULL,
        highlights TEXT[] NOT NULL,
        reasons TEXT[] NOT NULL,
        decision VARCHAR(16) NOT NULL,
        decided_by_staff_profile_id VARCHAR(128),
        decided_at TIMESTAMP WITH TIME ZONE,
        created_at TIMESTAMP WITH TIME ZONE NOT NULL,
        id VARCHAR(128) NOT NULL,
        tenant_id VARCHAR(128) NOT NULL,
        CONSTRAINT pk_esg_report_drafts PRIMARY KEY (id),
        CONSTRAINT fk_esg_report_drafts_report_id_tenant_id_esg_carbon_reports FOREIGN KEY(report_id, tenant_id)
            REFERENCES esg_carbon_reports (id, tenant_id) ON DELETE CASCADE,
        CONSTRAINT fk_esg_report_drafts_decided_by_staff_profile_id_tenant_d0e7 FOREIGN
            KEY(decided_by_staff_profile_id, tenant_id) REFERENCES role_profiles (id, tenant_id),
        CONSTRAINT ck_esg_report_drafts_narrative CHECK (<proposed_narrative,4000>),
        CONSTRAINT ck_esg_report_drafts_highlights CHECK (cardinality(highlights) BETWEEN 1 AND 5),
        CONSTRAINT ck_esg_report_drafts_reasons CHECK (cardinality(reasons) BETWEEN 1 AND 5),
        CONSTRAINT ck_esg_report_drafts_decision CHECK (decision IN ('pending', 'accepted', 'dismissed')),
        CONSTRAINT ck_esg_report_drafts_decider CHECK ((decided_by_staff_profile_id IS NULL) = (decision =
            'pending')),
        CONSTRAINT ck_esg_report_drafts_decided_at CHECK ((decided_at IS NULL) = (decision = 'pending')),
        CONSTRAINT ck_esg_report_drafts_decided_after CHECK (decided_at >= created_at),
        CONSTRAINT fk_esg_report_drafts_tenant_id_tenants FOREIGN KEY(tenant_id) REFERENCES tenants (id)
    )""")
    _sql("""CREATE INDEX ix_esg_report_drafts_tenant ON esg_report_drafts (tenant_id, report_id)""")
    for table in TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON {table} USING (tenant_id = current_setting('app.tenant_id', true)) "
            "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
        )
        op.execute(f"GRANT SELECT ON {table} TO nexus_app")
    # Everybody sees the platform's factors; nobody in the app changes one (0096 has no such second policy).
    op.execute("DROP POLICY tenant_isolation ON esg_emission_factors")
    op.execute(
        "CREATE POLICY tenant_isolation ON esg_emission_factors "
        "USING (tenant_id IS NULL OR tenant_id = current_setting('app.tenant_id', true)) "
        "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
    )
    for command in ("UPDATE", "DELETE"):
        op.execute(
            f"CREATE POLICY own_{command.lower()} ON esg_emission_factors AS RESTRICTIVE FOR {command} "
            "USING (tenant_id = current_setting('app.tenant_id', true))"
        )
    op.execute("GRANT INSERT, DELETE ON esg_resource_records, esg_emission_factors, esg_carbon_reports TO nexus_app")
    op.execute("GRANT UPDATE (valid_to) ON esg_emission_factors TO nexus_app")
    op.execute(
        "GRANT UPDATE (narrative, status, approved_by_staff_profile_id, approved_at) ON esg_carbon_reports TO nexus_app"
    )
    op.execute(
        "GRANT INSERT, UPDATE (decision, decided_by_staff_profile_id, decided_at) ON esg_report_drafts TO nexus_app"
    )
    op.execute("""
        CREATE FUNCTION m81_keep_approved() RETURNS trigger
        LANGUAGE plpgsql SET search_path TO pg_catalog AS $$
        BEGIN
            IF OLD.status = 'draft' THEN
                RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
            END IF;
            IF TG_OP = 'UPDATE' AND OLD.status = 'approved' AND NEW.status = 'withdrawn'
                AND to_jsonb(NEW) - 'status' = to_jsonb(OLD) - 'status' THEN
                RETURN NEW;
            END IF;
            RAISE EXCEPTION 'an approved carbon report can only be withdrawn'
                USING ERRCODE = 'insufficient_privilege';
        END $$""")
    op.execute(
        "CREATE TRIGGER esg_carbon_reports_keep_approved BEFORE UPDATE OR DELETE ON esg_carbon_reports "
        "FOR EACH ROW EXECUTE FUNCTION m81_keep_approved()"
    )


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_table(table)
    op.execute("DROP FUNCTION m81_keep_approved()")
    op.drop_constraint(op.f("uq_iot_energy_meters_ref_tenant"), "iot_energy_meters")
