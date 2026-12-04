"""Frozen M45 credential response shapes."""

from datetime import date, datetime
from typing import Annotated, Literal

from pydantic import Field, StringConstraints

from nexus.core.schemas import Contract

Id = Annotated[str, StringConstraints(min_length=1, max_length=128)]
Name = Annotated[str, StringConstraints(min_length=1, max_length=200)]
Kind = Literal["certificate", "badge", "diploma", "micro_credential"]
Format = Literal["open_badges_3", "w3c_vc", "pdf_only"]


class CredentialTemplateOut(Contract):
    id: Id
    tenant_id: Id
    institution_id: Id
    code: str
    kind: Kind
    name: Name
    description: Annotated[str, StringConstraints(max_length=2000)]
    criteria: Annotated[str, StringConstraints(min_length=1, max_length=4000)]
    outcome_ids: Annotated[list[Id], Field(max_length=20)]
    image_asset_id: Id | None
    format: Format
    validity_months: Annotated[int, Field(ge=1, le=600)] | None
    status: Literal["draft", "active", "retired"]
    created_at: datetime
    updated_at: datetime


class CredentialProofOut(Contract):
    type: Literal["DataIntegrityProof", "Ed25519Signature2020"]
    verification_method: Annotated[str, StringConstraints(max_length=500)]
    created: datetime


class IssuedCredentialOut(Contract):
    id: Id
    tenant_id: Id
    template_id: Id
    learner_id: Id
    format: Format
    credential_uri: str
    issuer_id: Annotated[str, StringConstraints(max_length=500)]
    recipient_identity_hash: str
    issued_at: datetime
    expires_at: datetime | None
    status: Literal["issued", "revoked", "expired"]
    revoked_at: datetime | None
    revoked_reason: Annotated[str, StringConstraints(min_length=1, max_length=300)] | None
    verification_code: Annotated[str, StringConstraints(pattern=r"^[A-Z0-9]{8,16}$")]
    status_list_index: Annotated[int, Field(ge=0, le=9007199254740991)] | None
    proof: CredentialProofOut | None
    evidence_entry_ids: Annotated[list[Id], Field(max_length=10)]
    issued_by_staff_profile_id: Id


class HiddenCredentialsOut(Contract):
    credential_ids: Annotated[list[Id], Field(max_length=500)]


class CredentialVerificationOut(Contract):
    verification_code: Annotated[str, StringConstraints(min_length=1, max_length=64)]
    result: Literal["valid", "revoked", "expired", "not_found"]
    kind: Kind | None
    credential_name: Name | None
    institution_name: Name | None
    issued_on: date | None
    expires_on: date | None
