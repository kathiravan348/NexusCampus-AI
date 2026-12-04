"""Tenant credential mappings for migration 0060_credentials."""

from datetime import date, datetime

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.orm import Mapped, mapped_column, relationship

from nexus.core.models import ID_LENGTH, Base, id_column

VERIFICATION_CODE = r"^[A-Z0-9]{8,16}$"
RECIPIENT_HASH = r"^sha256\$[0-9a-f]{64}$"
CREDENTIAL_URI = r"^urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$"
KEY_REFERENCE = r"^(did:web:[A-Za-z0-9.%:-]+(#[A-Za-z0-9._-]+)?|https://[^[:space:]]+)$"
KINDS = "('certificate', 'badge', 'diploma', 'micro_credential')"
FORMATS = "('open_badges_3', 'w3c_vc', 'pdf_only')"


def _fk(column: str, target: str, *scope: str) -> ForeignKeyConstraint:
    return ForeignKeyConstraint(
        [column, "tenant_id", *scope], [f"{target}.id", f"{target}.tenant_id", *(f"{target}.{key}" for key in scope)]
    )


class TenantRow:
    tenant_id: Mapped[str] = mapped_column(String(ID_LENGTH), ForeignKey("tenants.id"), index=True)


class CredentialRow(TenantRow):
    id: Mapped[str] = id_column(primary_key=True)


class CredentialTemplate(CredentialRow, Base):
    __tablename__ = "credential_templates"
    __table_args__ = (
        _fk("institution_id", "institutions"),
        UniqueConstraint("id", "tenant_id", "institution_id", name="uq_credential_templates_institution"),
        CheckConstraint("code ~ '^[A-Z0-9-]{1,32}$'", name="code_valid"),
        CheckConstraint(f"kind IN {KINDS}", name="kind_valid"),
        CheckConstraint(f"format IN {FORMATS}", name="format_valid"),
        CheckConstraint("length(btrim(name)) > 0 AND name = btrim(name)", name="name_valid"),
        CheckConstraint("description = btrim(description)", name="description_valid"),
        CheckConstraint("length(btrim(criteria)) > 0 AND criteria = btrim(criteria)", name="criteria_valid"),
        CheckConstraint("m45_outcomes_valid(outcome_ids)", name="outcomes_valid"),
        CheckConstraint("image_asset_id <> ''", name="image_asset_valid"),
        CheckConstraint("validity_months BETWEEN 1 AND 600", name="validity_valid"),
        CheckConstraint("status IN ('draft', 'active', 'retired')", name="status_valid"),
        CheckConstraint("updated_at >= created_at", name="timestamps_valid"),
    )
    institution_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    code: Mapped[str] = mapped_column(String(32))
    kind: Mapped[str] = mapped_column(String(16))
    name: Mapped[str] = mapped_column(String(200))
    description: Mapped[str] = mapped_column(String(2000))
    criteria: Mapped[str] = mapped_column(String(4000))
    outcome_ids: Mapped[list[str]] = mapped_column(ARRAY(String(ID_LENGTH)))
    image_asset_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    format: Mapped[str] = mapped_column(String(13))
    validity_months: Mapped[int | None] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(7))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class IssuedCredential(CredentialRow, Base):
    __tablename__ = "issued_credentials"
    __table_args__ = (
        _fk("template_id", "credential_templates", "institution_id"),
        _fk("institution_id", "institutions"),
        _fk("learner_id", "learners"),
        _fk("issued_by_staff_profile_id", "role_profiles"),
        UniqueConstraint("id", "tenant_id", name="uq_issued_credentials_ref_tenant"),
        UniqueConstraint("id", "tenant_id", "learner_id", name="uq_issued_credentials_learner"),
        UniqueConstraint("verification_code", "tenant_id", name="uq_issued_credentials_verification"),
        UniqueConstraint("tenant_id", "institution_id", "status_list_index", name="uq_issued_credentials_status_list"),
        Index("ix_issued_credentials_learner", "tenant_id", "learner_id"),
        CheckConstraint(f"format IN {FORMATS}", name="format_valid"),
        CheckConstraint(f"credential_uri ~ '{CREDENTIAL_URI}'", name="uri_valid"),
        CheckConstraint(f"issuer_id ~ '{KEY_REFERENCE}'", name="issuer_valid"),
        CheckConstraint(f"recipient_identity_hash ~ '{RECIPIENT_HASH}'", name="hash_valid"),
        CheckConstraint(f"verification_code ~ '{VERIFICATION_CODE}'", name="code_valid"),
        CheckConstraint("expires_at > issued_at", name="expiry_valid"),
        CheckConstraint("status IN ('issued', 'revoked', 'expired')", name="status_valid"),
        CheckConstraint("status <> 'expired' OR expires_at IS NOT NULL", name="expired_has_expiry"),
        CheckConstraint(
            "(status = 'revoked') = (revoked_at IS NOT NULL) "
            "AND (status = 'revoked') = (revoked_reason IS NOT NULL) "
            "AND revoked_at >= issued_at AND revoked_reason = btrim(revoked_reason) AND length(revoked_reason) > 0",
            name="revocation_valid",
        ),
        CheckConstraint(
            "(format <> 'pdf_only') = (status_list_index IS NOT NULL) "
            "AND (format <> 'pdf_only') = (proof_type IS NOT NULL) "
            "AND (format <> 'pdf_only') = (proof_verification_method IS NOT NULL) "
            "AND (format <> 'pdf_only') = (proof_created IS NOT NULL) "
            "AND status_list_index BETWEEN 0 AND 9007199254740991 "
            "AND proof_type IN ('DataIntegrityProof', 'Ed25519Signature2020') "
            f"AND proof_verification_method ~ '{KEY_REFERENCE}'",
            name="proof_valid",
        ),
    )
    template_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    institution_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    learner_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    format: Mapped[str] = mapped_column(String(13))
    credential_uri: Mapped[str] = mapped_column(String(45))
    issuer_id: Mapped[str] = mapped_column(String(500))
    recipient_identity_hash: Mapped[str] = mapped_column(String(71))
    issued_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    status: Mapped[str] = mapped_column(String(7))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    revoked_reason: Mapped[str | None] = mapped_column(String(300))
    verification_code: Mapped[str] = mapped_column(String(16))
    status_list_index: Mapped[int | None] = mapped_column(BigInteger)
    proof_type: Mapped[str | None] = mapped_column(String(21))
    proof_verification_method: Mapped[str | None] = mapped_column(String(500))
    proof_created: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    signature: Mapped[str | None] = mapped_column(Text, deferred=True, deferred_raiseload=True)
    issued_by_staff_profile_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    request_keys: Mapped[list[str]] = mapped_column(ARRAY(String(64)), server_default="{}", deferred=True)
    evidence: Mapped[list["IssuedCredentialEvidence"]] = relationship(
        lazy="selectin", order_by="IssuedCredentialEvidence.position"
    )

    @property
    def evidence_entry_ids(self) -> list[str]:
        return [row.portfolio_entry_id for row in self.evidence]

    @property
    def proof(self) -> dict[str, str | datetime] | None:
        if self.proof_type is None or self.proof_verification_method is None or self.proof_created is None:
            return None
        return {
            "type": self.proof_type,
            "verification_method": self.proof_verification_method,
            "created": self.proof_created,
        }


class IssuedCredentialEvidence(TenantRow, Base):
    __tablename__ = "issued_credential_evidence"
    __table_args__ = (
        _fk("credential_id", "issued_credentials"),
        _fk("portfolio_entry_id", "portfolio_entries"),
        UniqueConstraint(
            "tenant_id", "credential_id", "portfolio_entry_id", name="uq_issued_credential_evidence_entry"
        ),
        CheckConstraint("position BETWEEN 1 AND 10", name="position_valid"),
    )
    tenant_id: Mapped[str] = mapped_column(String(ID_LENGTH), ForeignKey("tenants.id"), primary_key=True, index=True)
    credential_id: Mapped[str] = mapped_column(String(ID_LENGTH), primary_key=True)
    position: Mapped[int] = mapped_column(Integer, primary_key=True)
    portfolio_entry_id: Mapped[str] = mapped_column(String(ID_LENGTH))


class CredentialHidden(TenantRow, Base):
    __tablename__ = "credential_hidden"
    __table_args__ = (
        _fk("learner_id", "learners"),
        _fk("credential_id", "issued_credentials", "learner_id"),
    )
    tenant_id: Mapped[str] = mapped_column(String(ID_LENGTH), ForeignKey("tenants.id"), primary_key=True, index=True)
    learner_id: Mapped[str] = mapped_column(String(ID_LENGTH), primary_key=True)
    credential_id: Mapped[str] = mapped_column(String(ID_LENGTH), primary_key=True)


class CredentialVerification(TenantRow, Base):
    __tablename__ = "credential_verifications"
    __table_args__ = (
        ForeignKeyConstraint(
            ["verification_code", "tenant_id"], ["issued_credentials.verification_code", "issued_credentials.tenant_id"]
        ),
        CheckConstraint(f"verification_code ~ '{VERIFICATION_CODE}'", name="code_valid"),
        CheckConstraint("result IN ('valid', 'revoked', 'expired')", name="result_valid"),
        CheckConstraint(f"kind IN {KINDS}", name="kind_valid"),
        CheckConstraint(
            "length(btrim(credential_name)) > 0 AND credential_name = btrim(credential_name) "
            "AND length(btrim(institution_name)) > 0 AND institution_name = btrim(institution_name)",
            name="names_valid",
        ),
        CheckConstraint("result <> 'expired' OR expires_on IS NOT NULL", name="expired_has_expiry"),
    )
    verification_code: Mapped[str] = mapped_column(String(16), primary_key=True)
    result: Mapped[str] = mapped_column(String(7))
    kind: Mapped[str] = mapped_column(String(16))
    credential_name: Mapped[str] = mapped_column(String(200))
    institution_name: Mapped[str] = mapped_column(String(200))
    issued_on: Mapped[date] = mapped_column(Date)
    expires_on: Mapped[date | None] = mapped_column(Date)
