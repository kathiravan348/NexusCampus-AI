"""M87 awards, renewal checks, disbursements, sponsor reports and AI eligibility matches (NEX-481)."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import ARRAY

revision = "0089_aid_awards"
down_revision = "0088_aid"
branch_labels = None
depends_on = None

ID_LENGTH = 128
_TABLES = (
    "aid_awards",
    "aid_renewal_checks",
    "aid_disbursements",
    "aid_sponsor_reports",
    "aid_eligibility_matches",
)
_FILE_ID = "^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,127}$"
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


def _base(*, updated: bool = True) -> tuple[sa.Column, ...]:
    cols: list[sa.Column] = [
        sa.Column("id", sa.String(ID_LENGTH), primary_key=True),
        sa.Column("tenant_id", sa.String(ID_LENGTH), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
    ]
    if updated:
        cols.append(
            sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False)
        )
    return tuple(cols)


def upgrade() -> None:
    op.execute(r"""
        CREATE FUNCTION m87_valid_programme_ids(ids text[]) RETURNS boolean
        LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE SET search_path TO pg_catalog
        AS $$
            SELECT array_ndims(ids) = 1 AND array_lower(ids, 1) = 1 AND cardinality(ids) BETWEEN 1 AND 5
                AND (SELECT count(DISTINCT id) = cardinality(ids) FROM unnest(ids) AS id)
                AND NOT EXISTS (
                    SELECT 1 FROM unnest(ids) AS id
                    WHERE id !~ '^[A-Za-z0-9_-][A-Za-z0-9_.-]{0,127}$'
                )
        $$
        """)

    table = "aid_awards"
    op.create_table(
        table,
        *_base(),
        sa.Column("programme_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("application_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("learner_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("academic_year_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("currency", sa.String(3), nullable=False),
        sa.Column("amount", sa.BigInteger(), nullable=False),
        sa.Column("status", sa.String(9), nullable=False),
        sa.Column("offered_by_staff_profile_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("offered_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("responded_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("award_letter_file_id", sa.String(ID_LENGTH), nullable=True),
        sa.Column("end_reason", sa.String(300), nullable=True),
        _ref(table, "programme_id", "aid_programmes"),
        _ref(table, "application_id", "aid_applications"),
        _ref(table, "learner_id", "learners"),
        _ref(table, "academic_year_id", "academic_calendars"),
        _ref(table, "offered_by_staff_profile_id", "role_profiles"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_aid_awards_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "application_id", name="uq_aid_awards_tenant_application"),
        _check(table, "updated_at_valid", "updated_at >= created_at"),
        _check(table, "currency_valid", "currency ~ '^[A-Z]{3}$'"),
        _check(table, "amount_valid", "amount BETWEEN 1 AND 9007199254740991"),
        _check(table, "status_valid", "status IN ('offered', 'accepted', 'declined', 'active', 'suspended', 'ended')"),
        _check(table, "offerer_staff", "m87_staff(tenant_id, offered_by_staff_profile_id)"),
        _check(table, "responded_at_present", "(responded_at IS NOT NULL) = (status <> 'offered')"),
        _check(table, "responded_at_valid", "responded_at IS NULL OR responded_at >= offered_at"),
        _check(table, "award_letter_file_valid", f"award_letter_file_id ~ '{_FILE_ID}'"),
        _check(table, "end_reason_present", "(end_reason IS NOT NULL) = (status IN ('suspended', 'ended'))"),
        _check(table, "end_reason_valid", _label("end_reason", 300)),
    )
    op.create_index("ix_aid_awards_scope", table, ["tenant_id", "programme_id", "id"])

    table = "aid_renewal_checks"
    op.create_table(
        table,
        *_base(),
        sa.Column("award_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("academic_year_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("gpa", sa.Numeric(4, 2), nullable=True),
        sa.Column("attendance_percent", sa.SmallInteger(), nullable=True),
        sa.Column("result", sa.String(7), nullable=False),
        sa.Column("decided_by_staff_profile_id", sa.String(ID_LENGTH), nullable=True),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("note", sa.String(500), nullable=True),
        _ref(table, "award_id", "aid_awards"),
        _ref(table, "academic_year_id", "academic_calendars"),
        _ref(table, "decided_by_staff_profile_id", "role_profiles"),
        _check(table, "updated_at_valid", "updated_at >= created_at"),
        _check(table, "gpa_valid", "gpa BETWEEN 0 AND 10"),
        _check(table, "attendance_valid", "attendance_percent BETWEEN 0 AND 100"),
        _check(table, "result_valid", "result IN ('pending', 'met', 'not_met', 'waived')"),
        _check(table, "decider_present", "(decided_by_staff_profile_id IS NOT NULL) = (result <> 'pending')"),
        _check(
            table,
            "decider_staff",
            "decided_by_staff_profile_id IS NULL OR m87_staff(tenant_id, decided_by_staff_profile_id)",
        ),
        _check(table, "decided_at_present", "(decided_at IS NOT NULL) = (result <> 'pending')"),
        _check(table, "note_present", "result NOT IN ('not_met', 'waived') OR note IS NOT NULL"),
        _check(table, "note_valid", _label("note", 500)),
    )
    op.create_index("ix_aid_renewal_checks_scope", table, ["tenant_id", "award_id", "id"])

    table = "aid_disbursements"
    op.create_table(
        table,
        *_base(),
        sa.Column("award_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("currency", sa.String(3), nullable=False),
        sa.Column("amount", sa.BigInteger(), nullable=False),
        sa.Column("method", sa.String(13), nullable=False),
        sa.Column("fee_invoice_id", sa.String(ID_LENGTH), nullable=True),
        sa.Column("status", sa.String(9), nullable=False),
        sa.Column("scheduled_on", sa.Date(), nullable=False),
        sa.Column("posted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("reversal_reason", sa.String(300), nullable=True),
        _ref(table, "award_id", "aid_awards"),
        _ref(table, "fee_invoice_id", "fee_invoices"),
        _check(table, "updated_at_valid", "updated_at >= created_at"),
        _check(table, "currency_valid", "currency ~ '^[A-Z]{3}$'"),
        _check(table, "amount_valid", "amount BETWEEN 1 AND 9007199254740991"),
        _check(table, "method_valid", "method IN ('fee_credit', 'bank_transfer', 'cheque')"),
        _check(table, "fee_invoice_present", "(fee_invoice_id IS NOT NULL) = (method = 'fee_credit')"),
        _check(table, "status_valid", "status IN ('scheduled', 'posted', 'reversed')"),
        _check(table, "posted_at_present", "(posted_at IS NOT NULL) = (status IN ('posted', 'reversed'))"),
        _check(table, "reversal_reason_present", "(reversal_reason IS NOT NULL) = (status = 'reversed')"),
        _check(table, "reversal_reason_valid", _label("reversal_reason", 300)),
    )
    op.create_index("ix_aid_disbursements_scope", table, ["tenant_id", "award_id", "id"])

    table = "aid_sponsor_reports"
    op.create_table(
        table,
        *_base(),
        sa.Column("sponsor_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("period_start", sa.Date(), nullable=False),
        sa.Column("period_end", sa.Date(), nullable=False),
        sa.Column("currency", sa.String(3), nullable=False),
        sa.Column("award_count", sa.Integer(), nullable=False),
        sa.Column("disbursed_amount", sa.BigInteger(), nullable=False),
        sa.Column("status", sa.String(6), nullable=False),
        sa.Column("file_id", sa.String(ID_LENGTH), nullable=True),
        sa.Column("shared_by_staff_profile_id", sa.String(ID_LENGTH), nullable=True),
        sa.Column("shared_at", sa.DateTime(timezone=True), nullable=True),
        _ref(table, "sponsor_id", "aid_sponsors"),
        _ref(table, "shared_by_staff_profile_id", "role_profiles"),
        _check(table, "updated_at_valid", "updated_at >= created_at"),
        _check(table, "period_valid", "period_end >= period_start"),
        _check(table, "currency_valid", "currency ~ '^[A-Z]{3}$'"),
        _check(table, "award_count_valid", "award_count >= 0"),
        _check(table, "disbursed_amount_valid", "disbursed_amount BETWEEN 0 AND 9007199254740991"),
        _check(table, "status_valid", "status IN ('draft', 'shared')"),
        _check(table, "file_id_present", "(file_id IS NOT NULL) = (status = 'shared')"),
        _check(table, "file_id_valid", f"file_id ~ '{_FILE_ID}'"),
        _check(table, "sharer_present", "(shared_by_staff_profile_id IS NOT NULL) = (status = 'shared')"),
        _check(
            table,
            "sharer_staff",
            "shared_by_staff_profile_id IS NULL OR m87_staff(tenant_id, shared_by_staff_profile_id)",
        ),
        _check(table, "shared_at_present", "(shared_at IS NOT NULL) = (status = 'shared')"),
    )
    op.create_index("ix_aid_sponsor_reports_scope", table, ["tenant_id", "sponsor_id", "id"])

    table = "aid_eligibility_matches"
    op.create_table(
        table,
        *_base(updated=False),
        sa.Column("application_id", sa.String(ID_LENGTH), nullable=False),
        sa.Column("ai_generated", sa.Boolean(), nullable=False),
        sa.Column("suggested_programme_ids", ARRAY(sa.Text()), nullable=False),
        sa.Column("reasons", sa.Text(), nullable=False),
        sa.Column("decision", sa.String(8), nullable=False),
        sa.Column("decided_by_staff_profile_id", sa.String(ID_LENGTH), nullable=True),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        _ref(table, "application_id", "aid_applications"),
        _ref(table, "decided_by_staff_profile_id", "role_profiles"),
        _check(table, "ai_generated_true", "ai_generated IS TRUE"),
        _check(table, "programmes_valid", "m87_valid_programme_ids(suggested_programme_ids)"),
        _check(table, "reasons_sealed", "m87_valid_ciphertext(reasons)"),
        _check(table, "decision_valid", "decision IN ('pending', 'accepted', 'rejected')"),
        _check(table, "decider_present", "(decided_by_staff_profile_id IS NOT NULL) = (decision <> 'pending')"),
        _check(
            table,
            "decider_staff",
            "decided_by_staff_profile_id IS NULL OR m87_staff(tenant_id, decided_by_staff_profile_id)",
        ),
        _check(table, "decided_at_present", "(decided_at IS NOT NULL) = (decision <> 'pending')"),
        _check(table, "decided_at_valid", "decided_at IS NULL OR decided_at >= created_at"),
    )
    op.create_index("ix_aid_eligibility_matches_scope", table, ["tenant_id", "application_id", "id"])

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
    op.execute("GRANT UPDATE ON aid_eligibility_matches TO nexus_app")


def downgrade() -> None:
    for table in reversed(_TABLES):
        op.drop_table(table)
    op.execute("DROP FUNCTION m87_valid_programme_ids(text[])")
