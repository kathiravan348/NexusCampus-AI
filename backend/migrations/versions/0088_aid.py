"""M87 sponsors, aid programmes, applications and means tests (NEX-451)."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import ARRAY, JSONB

revision = "0088_aid"
down_revision = "0087_service_desk"
branch_labels = None
depends_on = None

ID_LENGTH = 128
_TABLES = ("aid_sponsors", "aid_programmes", "aid_applications", "aid_means_tests")
_UTF16_LENGTH = r"(length({column}) + regexp_count({column}, U&'[\+010000-\+10FFFF]'))"
_WHITESPACE = (
    r"U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005"
    r"\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'"
)


def _label(column: str, limit: int) -> str:
    length = _UTF16_LENGTH.format(column=column)
    return f"{length} BETWEEN 1 AND {limit} AND {column} = btrim({column}, {_WHITESPACE})"


def _check(table: str, name: str, condition: str) -> sa.CheckConstraint:
    return sa.CheckConstraint(condition, name=op.f(f"ck_{table}_{name}"))


def _ref(table: str, column: str, target: str) -> sa.ForeignKeyConstraint:
    name = op.f(f"fk_{table}_{column}_tenant_id_{target}")
    return sa.ForeignKeyConstraint([column, "tenant_id"], [f"{target}.id", f"{target}.tenant_id"], name=name)


def _base() -> tuple[sa.Column, ...]:
    return (
        sa.Column("id", sa.String(ID_LENGTH), primary_key=True),
        sa.Column("tenant_id", sa.String(ID_LENGTH), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
    )


def upgrade() -> None:
    op.execute(r"""
        CREATE FUNCTION m87_valid_ciphertext(value text) RETURNS boolean
        LANGUAGE plpgsql IMMUTABLE STRICT PARALLEL SAFE SET search_path TO pg_catalog
        AS $$
        DECLARE
            parts text[];
            wrapped bytea;
            body bytea;
        BEGIN
            parts := regexp_match(value, '^v1:([1-9][0-9]*):([A-Za-z0-9+/]+={0,2}):([A-Za-z0-9+/]+={0,2})$');
            IF parts IS NULL OR length(parts[2]) % 4 <> 0 OR length(parts[3]) % 4 <> 0 THEN
                RETURN false;
            END IF;
            wrapped := decode(parts[2], 'base64');
            body := decode(parts[3], 'base64');
            RETURN replace(encode(wrapped, 'base64'), chr(10), '') = parts[2]
                AND replace(encode(body, 'base64'), chr(10), '') = parts[3]
                AND encode(wrapped, 'escape') ~ ('^vault:v' || parts[1] || ':[A-Za-z0-9+/]{80}$')
                AND octet_length(body) >= 28;
        END
        $$
        """)
    op.execute(r"""
        CREATE FUNCTION m87_valid_file_ids(ids text[]) RETURNS boolean
        LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE SET search_path TO pg_catalog
        AS $$
            SELECT cardinality(ids) = 0 OR (
                array_ndims(ids) = 1 AND array_lower(ids, 1) = 1 AND cardinality(ids) <= 10
                AND (SELECT count(DISTINCT id) = cardinality(ids) FROM unnest(ids) AS id)
                AND NOT EXISTS (
                    SELECT 1 FROM unnest(ids) AS id
                    WHERE id !~ '^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,127}$'
                )
            )
        $$
        """)
    op.execute("""
        CREATE FUNCTION m87_valid_renewal(criteria jsonb) RETURNS boolean
        LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE SET search_path TO pg_catalog
        AS $$
            SELECT CASE WHEN jsonb_typeof(criteria) = 'object' THEN
                criteria ?& ARRAY['minGpa', 'minAttendancePercent']
                AND criteria - ARRAY['minGpa', 'minAttendancePercent'] = '{}'::jsonb
                AND CASE jsonb_typeof(criteria->'minGpa')
                    WHEN 'null' THEN true
                    WHEN 'number' THEN (criteria->>'minGpa')::numeric BETWEEN 0 AND 10
                        AND round((criteria->>'minGpa')::numeric, 2) = (criteria->>'minGpa')::numeric
                    ELSE false END
                AND CASE jsonb_typeof(criteria->'minAttendancePercent')
                    WHEN 'null' THEN true
                    WHEN 'number' THEN (criteria->>'minAttendancePercent')::numeric BETWEEN 0 AND 100
                        AND trunc((criteria->>'minAttendancePercent')::numeric)
                            = (criteria->>'minAttendancePercent')::numeric
                    ELSE false END
                ELSE false END
        $$
        """)
    op.execute("""
        CREATE FUNCTION m87_staff(tenant text, profile text) RETURNS boolean
        LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO pg_catalog
        AS $$
            SELECT EXISTS (
                SELECT 1 FROM public.role_profiles AS r
                WHERE r.tenant_id = tenant AND r.id = profile AND r.kind = 'staff'
            )
        $$
        """)
    table = "aid_sponsors"
    op.create_table(
        table,
        *_base(),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("kind", sa.String(11), nullable=False),
        sa.Column("external_ref", sa.String(100), nullable=True),
        sa.Column("contact_email", sa.String(254), nullable=True),
        sa.Column("active", sa.Boolean(), nullable=False),
        sa.UniqueConstraint("id", "tenant_id", name="uq_aid_sponsors_ref_tenant"),
        _check(table, "updated_at_valid", "updated_at >= created_at"),
        _check(table, "name_valid", _label("name", 200)),
        _check(table, "kind_valid", "kind IN ('government', 'csr', 'ngo', 'donor', 'institution')"),
        _check(table, "external_ref_valid", _label("external_ref", 100)),
        _check(table, "contact_email_valid", "contact_email ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'"),
    )
    table = "aid_programmes"
    op.create_table(
        table,
        *_base(),
        sa.Column("institution_id", sa.String(ID_LENGTH), nullable=True),
        sa.Column("code", sa.String(30), nullable=False),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("sponsor_id", sa.String(ID_LENGTH), nullable=True),
        sa.Column("kind", sa.String(10), nullable=False),
        sa.Column("currency", sa.String(3), nullable=False),
        sa.Column("max_award_amount", sa.BigInteger(), nullable=False),
        sa.Column("budget_amount", sa.BigInteger(), nullable=True),
        sa.Column("opens_on", sa.Date(), nullable=False),
        sa.Column("closes_on", sa.Date(), nullable=False),
        sa.Column("means_tested", sa.Boolean(), nullable=False),
        sa.Column("renewal", JSONB(none_as_null=True), nullable=True),
        sa.Column("active", sa.Boolean(), nullable=False),
        _ref(table, "institution_id", "institutions"),
        _ref(table, "sponsor_id", "aid_sponsors"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_aid_programmes_ref_tenant"),
        _check(table, "updated_at_valid", "updated_at >= created_at"),
        _check(table, "code_valid", "code ~ '^[A-Z0-9-]{2,30}$'"),
        _check(table, "name_valid", _label("name", 200)),
        _check(table, "kind_valid", "kind IN ('merit', 'need_based', 'sports', 'category', 'other')"),
        _check(table, "currency_valid", "currency ~ '^[A-Z]{3}$'"),
        _check(table, "max_award_valid", "max_award_amount BETWEEN 1 AND 9007199254740991"),
        _check(table, "budget_valid", "budget_amount BETWEEN max_award_amount AND 9007199254740991"),
        _check(table, "dates_valid", "closes_on >= opens_on"),
        _check(table, "renewal_valid", "m87_valid_renewal(renewal)"),
    )
    table = "aid_applications"
    op.create_table(
        table,
        *_base(),
        sa.Column("programme_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("learner_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("academic_year_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("client_id", sa.Uuid(), nullable=False),
        sa.Column("status", sa.String(12), nullable=False),
        sa.Column("statement", sa.Text(), nullable=True),
        sa.Column("document_file_ids", ARRAY(sa.Text()), nullable=False),
        sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("decided_by_staff_profile_id", sa.String(ID_LENGTH), nullable=True),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("decision_note", sa.String(500), nullable=True),
        _ref(table, "programme_id", "aid_programmes"),
        _ref(table, "learner_id", "learners"),
        _ref(table, "academic_year_id", "academic_calendars"),
        _ref(table, "decided_by_staff_profile_id", "role_profiles"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_aid_applications_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_aid_applications_tenant_client"),
        _check(table, "updated_at_valid", "updated_at >= created_at"),
        _check(
            table,
            "status_valid",
            "status IN ('draft', 'submitted', 'under_review', 'approved', 'rejected', 'withdrawn')",
        ),
        _check(table, "submitted_at_present", "(submitted_at IS NOT NULL) = (status <> 'draft')"),
        _check(
            table, "decider_present", "(decided_by_staff_profile_id IS NOT NULL) = (status IN ('approved', 'rejected'))"
        ),
        _check(
            table,
            "decider_staff",
            "decided_by_staff_profile_id IS NULL OR m87_staff(tenant_id, decided_by_staff_profile_id)",
        ),
        _check(table, "decided_at_present", "(decided_at IS NOT NULL) = (status IN ('approved', 'rejected'))"),
        _check(table, "rejection_note_present", "status <> 'rejected' OR decision_note IS NOT NULL"),
        _check(table, "decision_note_valid", _label("decision_note", 500)),
        _check(
            table, "timeline_valid", "submitted_at >= created_at AND (decided_at IS NULL OR decided_at >= submitted_at)"
        ),
        _check(table, "files_valid", "m87_valid_file_ids(document_file_ids)"),
        _check(table, "statement_sealed", "m87_valid_ciphertext(statement)"),
    )
    op.create_index("ix_aid_applications_scope", table, ["tenant_id", "learner_id", "id"])
    table = "aid_means_tests"
    op.create_table(
        table,
        *_base(),
        sa.Column("application_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("currency", sa.String(3), nullable=False),
        sa.Column("household_size", sa.SmallInteger(), nullable=False),
        sa.Column("annual_household_income", sa.Text(), nullable=False),
        sa.Column("dependants", sa.SmallInteger(), nullable=False),
        sa.Column("income_band", sa.String(12), nullable=False),
        sa.Column("evidence_file_ids", ARRAY(sa.Text()), nullable=False),
        sa.Column("assessed_by_staff_profile_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("assessed_at", sa.DateTime(timezone=True), nullable=False),
        _ref(table, "application_id", "aid_applications"),
        _ref(table, "assessed_by_staff_profile_id", "role_profiles"),
        _check(table, "updated_at_valid", "updated_at >= created_at"),
        _check(table, "currency_valid", "currency ~ '^[A-Z]{3}$'"),
        _check(table, "household_size_valid", "household_size BETWEEN 1 AND 30"),
        _check(table, "dependants_valid", "dependants BETWEEN 0 AND household_size - 1"),
        _check(table, "band_valid", "income_band IN ('low', 'lower_middle', 'middle', 'upper')"),
        _check(table, "income_sealed", "m87_valid_ciphertext(annual_household_income)"),
        _check(table, "files_valid", "m87_valid_file_ids(evidence_file_ids)"),
        _check(table, "assessor_staff", "m87_staff(tenant_id, assessed_by_staff_profile_id)"),
        _check(table, "assessment_time_valid", "assessed_at >= created_at"),
    )
    op.create_index("ix_aid_means_tests_scope", table, ["tenant_id", "application_id", "id"])

    for table in _TABLES:
        op.create_index(op.f(f"ix_{table}_tenant_id"), table, ["tenant_id"])
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON {table} "
            "USING (tenant_id = current_setting('app.tenant_id', true)) "
            "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
        )
        op.execute(f"GRANT SELECT ON {table} TO nexus_app")
    op.execute("GRANT INSERT, UPDATE ON aid_applications TO nexus_app")


def downgrade() -> None:
    for table in reversed(_TABLES):
        op.drop_table(table)
    op.execute("DROP FUNCTION m87_staff(text, text)")
    op.execute("DROP FUNCTION m87_valid_renewal(jsonb)")
    op.execute("DROP FUNCTION m87_valid_file_ids(text[])")
    op.execute("DROP FUNCTION m87_valid_ciphertext(text)")
