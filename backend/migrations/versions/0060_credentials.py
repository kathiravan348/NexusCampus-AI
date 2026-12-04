"""M45 tenant credential storage and single-code public verification."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import ARRAY

revision = "0060_credentials"
down_revision = "0059_surveys"
branch_labels = None
depends_on = None

_ID = 128
_CODE = "^[A-Z0-9]{8,16}$"
_URI = "^urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$"
_HASH = r"^sha256\$[0-9a-f]{64}$"
_KEY_REF = r"^(did:web:[A-Za-z0-9.%:-]+(#[A-Za-z0-9._-]+)?|https://[^[:space:]]+)$"
_KINDS = "('certificate', 'badge', 'diploma', 'micro_credential')"
_FORMATS = "('open_badges_3', 'w3c_vc', 'pdf_only')"
_TABLES = (
    "credential_templates",
    "issued_credentials",
    "issued_credential_evidence",
    "credential_hidden",
    "credential_verifications",
)


def _id(name: str = "id", *, primary: bool = False, nullable: bool = False) -> sa.Column[str]:
    return sa.Column(name, sa.String(_ID), nullable=nullable, primary_key=primary)


def _tenant(*, primary: bool = False) -> sa.Column[str]:
    return sa.Column("tenant_id", sa.String(_ID), sa.ForeignKey("tenants.id"), nullable=False, primary_key=primary)


def _fk(column: str, target: str, *scope: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(
        [column, "tenant_id", *scope], [f"{target}.id", f"{target}.tenant_id", *(f"{target}.{key}" for key in scope)]
    )


def upgrade() -> None:
    op.execute(
        """
        CREATE FUNCTION m45_outcomes_valid(ids varchar[]) RETURNS boolean
        LANGUAGE sql IMMUTABLE STRICT SET search_path = pg_catalog
        AS $$
            SELECT coalesce(array_ndims(ids), 1) = 1 AND cardinality(ids) <= 20
                AND cardinality(ids) = (SELECT count(DISTINCT id) FROM unnest(ids) AS item(id) WHERE id <> '')
        $$
        """
    )
    op.create_table(
        "credential_templates",
        _id(primary=True),
        _tenant(),
        _id("institution_id"),
        sa.Column("code", sa.String(32), nullable=False),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("description", sa.String(2000), nullable=False),
        sa.Column("criteria", sa.String(4000), nullable=False),
        sa.Column("outcome_ids", ARRAY(sa.String(_ID)), nullable=False),
        _id("image_asset_id", nullable=True),
        sa.Column("format", sa.String(13), nullable=False),
        sa.Column("validity_months", sa.Integer),
        sa.Column("status", sa.String(7), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        _fk("institution_id", "institutions"),
        sa.UniqueConstraint("id", "tenant_id", "institution_id", name="uq_credential_templates_institution"),
        sa.CheckConstraint("code ~ '^[A-Z0-9-]{1,32}$'", name="code_valid"),
        sa.CheckConstraint(f"kind IN {_KINDS}", name="kind_valid"),
        sa.CheckConstraint(f"format IN {_FORMATS}", name="format_valid"),
        sa.CheckConstraint("length(btrim(name)) > 0 AND name = btrim(name)", name="name_valid"),
        sa.CheckConstraint("description = btrim(description)", name="description_valid"),
        sa.CheckConstraint("length(btrim(criteria)) > 0 AND criteria = btrim(criteria)", name="criteria_valid"),
        sa.CheckConstraint("m45_outcomes_valid(outcome_ids)", name="outcomes_valid"),
        sa.CheckConstraint("image_asset_id <> ''", name="image_asset_valid"),
        sa.CheckConstraint("validity_months BETWEEN 1 AND 600", name="validity_valid"),
        sa.CheckConstraint("status IN ('draft', 'active', 'retired')", name="status_valid"),
        sa.CheckConstraint("updated_at >= created_at", name="timestamps_valid"),
    )
    _issued_tables()
    _verification_table()
    for table in _TABLES:
        op.create_index(f"ix_{table}_tenant_id", table, ["tenant_id"])
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"ALTER TABLE {table} FORCE ROW LEVEL SECURITY")
        op.execute(
            f"CREATE POLICY tenant_isolation ON {table} "
            "USING (tenant_id = current_setting('app.tenant_id', true)) "
            "WITH CHECK (tenant_id = current_setting('app.tenant_id', true))"
        )
        op.execute(f"GRANT SELECT ON {table} TO nexus_app")
    op.execute(
        "GRANT INSERT ON issued_credentials, issued_credential_evidence, credential_hidden, "
        "credential_verifications TO nexus_app"
    )
    op.execute("GRANT UPDATE (status, revoked_at, revoked_reason, request_keys) ON issued_credentials TO nexus_app")
    op.execute("GRANT UPDATE (result) ON credential_verifications TO nexus_app")
    op.execute("GRANT DELETE ON credential_hidden TO nexus_app")


def _issued_tables() -> None:
    op.create_table(
        "issued_credentials",
        _id(primary=True),
        _tenant(),
        _id("template_id"),
        _id("institution_id"),
        _id("learner_id"),
        sa.Column("format", sa.String(13), nullable=False),
        sa.Column("credential_uri", sa.String(45), nullable=False),
        sa.Column("issuer_id", sa.String(500), nullable=False),
        sa.Column("recipient_identity_hash", sa.String(71), nullable=False),
        sa.Column("issued_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True)),
        sa.Column("status", sa.String(7), nullable=False),
        sa.Column("revoked_at", sa.DateTime(timezone=True)),
        sa.Column("revoked_reason", sa.String(300)),
        sa.Column("verification_code", sa.String(16), nullable=False),
        sa.Column("status_list_index", sa.BigInteger),
        sa.Column("proof_type", sa.String(21)),
        sa.Column("proof_verification_method", sa.String(500)),
        sa.Column("proof_created", sa.DateTime(timezone=True)),
        sa.Column("signature", sa.Text),
        _id("issued_by_staff_profile_id"),
        sa.Column("request_keys", ARRAY(sa.String(64)), server_default="{}", nullable=False),
        _fk("template_id", "credential_templates", "institution_id"),
        _fk("institution_id", "institutions"),
        _fk("learner_id", "learners"),
        _fk("issued_by_staff_profile_id", "role_profiles"),
        sa.UniqueConstraint("id", "tenant_id", name="uq_issued_credentials_ref_tenant"),
        sa.UniqueConstraint("id", "tenant_id", "learner_id", name="uq_issued_credentials_learner"),
        sa.UniqueConstraint("verification_code", "tenant_id", name="uq_issued_credentials_verification"),
        sa.UniqueConstraint(
            "tenant_id", "institution_id", "status_list_index", name="uq_issued_credentials_status_list"
        ),
        sa.CheckConstraint(f"format IN {_FORMATS}", name="format_valid"),
        sa.CheckConstraint(f"credential_uri ~ '{_URI}'", name="uri_valid"),
        sa.CheckConstraint(f"issuer_id ~ '{_KEY_REF}'", name="issuer_valid"),
        sa.CheckConstraint(f"recipient_identity_hash ~ '{_HASH}'", name="hash_valid"),
        sa.CheckConstraint(f"verification_code ~ '{_CODE}'", name="code_valid"),
        sa.CheckConstraint("expires_at > issued_at", name="expiry_valid"),
        sa.CheckConstraint("status IN ('issued', 'revoked', 'expired')", name="status_valid"),
        sa.CheckConstraint("status <> 'expired' OR expires_at IS NOT NULL", name="expired_has_expiry"),
        sa.CheckConstraint(
            "(status = 'revoked') = (revoked_at IS NOT NULL) "
            "AND (status = 'revoked') = (revoked_reason IS NOT NULL) "
            "AND revoked_at >= issued_at AND revoked_reason = btrim(revoked_reason) AND length(revoked_reason) > 0",
            name="revocation_valid",
        ),
        sa.CheckConstraint(
            "(format <> 'pdf_only') = (status_list_index IS NOT NULL) "
            "AND (format <> 'pdf_only') = (proof_type IS NOT NULL) "
            "AND (format <> 'pdf_only') = (proof_verification_method IS NOT NULL) "
            "AND (format <> 'pdf_only') = (proof_created IS NOT NULL) "
            "AND status_list_index BETWEEN 0 AND 9007199254740991 "
            "AND proof_type IN ('DataIntegrityProof', 'Ed25519Signature2020') "
            f"AND proof_verification_method ~ '{_KEY_REF}'",
            name="proof_valid",
        ),
    )
    op.create_index("ix_issued_credentials_learner", "issued_credentials", ["tenant_id", "learner_id"])
    op.create_table(
        "issued_credential_evidence",
        _tenant(primary=True),
        _id("credential_id", primary=True),
        sa.Column("position", sa.Integer, primary_key=True),
        _id("portfolio_entry_id"),
        _fk("credential_id", "issued_credentials"),
        _fk("portfolio_entry_id", "portfolio_entries"),
        sa.UniqueConstraint(
            "tenant_id", "credential_id", "portfolio_entry_id", name="uq_issued_credential_evidence_entry"
        ),
        sa.CheckConstraint("position BETWEEN 1 AND 10", name="position_valid"),
    )
    op.create_table(
        "credential_hidden",
        _tenant(primary=True),
        _id("learner_id", primary=True),
        _id("credential_id", primary=True),
        _fk("learner_id", "learners"),
        _fk("credential_id", "issued_credentials", "learner_id"),
    )


def _verification_table() -> None:
    op.create_table(
        "credential_verifications",
        sa.Column("verification_code", sa.String(16), primary_key=True),
        _tenant(),
        sa.Column("result", sa.String(7), nullable=False),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("credential_name", sa.String(200), nullable=False),
        sa.Column("institution_name", sa.String(200), nullable=False),
        sa.Column("issued_on", sa.Date, nullable=False),
        sa.Column("expires_on", sa.Date),
        sa.ForeignKeyConstraint(
            ["verification_code", "tenant_id"], ["issued_credentials.verification_code", "issued_credentials.tenant_id"]
        ),
        sa.CheckConstraint(f"verification_code ~ '{_CODE}'", name="code_valid"),
        sa.CheckConstraint("result IN ('valid', 'revoked', 'expired')", name="result_valid"),
        sa.CheckConstraint(f"kind IN {_KINDS}", name="kind_valid"),
        sa.CheckConstraint(
            "length(btrim(credential_name)) > 0 AND credential_name = btrim(credential_name) "
            "AND length(btrim(institution_name)) > 0 AND institution_name = btrim(institution_name)",
            name="names_valid",
        ),
        sa.CheckConstraint("result <> 'expired' OR expires_on IS NOT NULL", name="expired_has_expiry"),
    )
    op.execute(
        """
        CREATE FUNCTION nexus_public_credential_verification(requested_code text, checked_at timestamptz)
        RETURNS TABLE (
            verification_code varchar, result varchar, kind varchar, credential_name varchar,
            institution_name varchar, issued_on date, expires_on date
        )
        LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp
        AS $$
            SELECT v.verification_code,
                CASE WHEN v.result = 'valid' AND v.expires_on IS NOT NULL AND c.expires_at <= checked_at
                    THEN 'expired'::varchar ELSE v.result END,
                v.kind, v.credential_name, v.institution_name, v.issued_on, v.expires_on
            FROM public.credential_verifications AS v
            JOIN public.issued_credentials AS c USING (verification_code, tenant_id)
            WHERE v.verification_code = requested_code
        $$
        """
    )
    op.execute("REVOKE ALL ON FUNCTION nexus_public_credential_verification(text, timestamptz) FROM PUBLIC")
    op.execute("GRANT EXECUTE ON FUNCTION nexus_public_credential_verification(text, timestamptz) TO nexus_app")


def downgrade() -> None:
    op.execute("DROP FUNCTION nexus_public_credential_verification(text, timestamptz)")
    for table in reversed(_TABLES):
        op.drop_table(table)
    op.execute("DROP FUNCTION m45_outcomes_valid(varchar[])")
