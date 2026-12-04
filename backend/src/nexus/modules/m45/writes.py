"""Credential writes in the caller's tenant transaction."""

import hashlib
import json
import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta
from string import ascii_uppercase, digits
from typing import Literal, cast
from uuid import uuid4
from zoneinfo import ZoneInfo

from fastapi import Request
from sqlalchemy import func, insert, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import undefer

from nexus.core.audit import AuditInput, record_audit
from nexus.core.errors import ApiError
from nexus.core.ids import new_id
from nexus.core.permissions import Authorized
from nexus.core.vault import Vault, key_name
from nexus.modules.m01.models import Institution
from nexus.modules.m13.models import Learner
from nexus.modules.m34.service import require_key
from nexus.modules.m45 import service
from nexus.modules.m45.models import (
    CredentialHidden,
    CredentialTemplate,
    CredentialVerification,
    IssuedCredential,
    IssuedCredentialEvidence,
)
from nexus.modules.m45.schemas import (
    CredentialIssueIn,
    CredentialProofOut,
    CredentialRevokeIn,
    CredentialShareIn,
    Format,
    HiddenCredentialsOut,
    IssuedCredentialOut,
    parse_input,
)


def _missing() -> ApiError:
    return ApiError(404, "not_found", "The credential record was not found.")


def _conflict() -> ApiError:
    return ApiError(409, "conflict", "The credential cannot be changed.")


@dataclass(frozen=True)
class Writer:
    auth: Authorized
    profile_id: str
    now: datetime
    key: str

    @property
    def db(self) -> AsyncSession:
        return self.auth.ctx.db

    @property
    def tenant_id(self) -> str:
        return self.auth.ctx.tenant.tenant_id

    async def lock(self, scope: str, value: str) -> None:
        name = json.dumps(("m45", self.tenant_id, scope, value), separators=(",", ":"))
        await self.db.execute(select(func.pg_advisory_xact_lock(func.hashtextextended(name, 0))))

    async def audit(self, credential_id: str, action: str) -> None:
        await self.db.flush()
        await record_audit(
            self.db,
            self.auth.ctx.tenant,
            AuditInput(
                action=action,
                actor_kind="user",
                actor_id=self.auth.ctx.user_id,
                target_type="issuedCredential",
                target_id=credential_id,
                changes=(),
            ),
        )

    async def target(self, credential_id: str, *, own: bool = False) -> IssuedCredential | None:
        stmt = select(IssuedCredential).where(
            IssuedCredential.tenant_id == self.tenant_id, IssuedCredential.id == credential_id
        )
        if own:
            stmt = stmt.where(IssuedCredential.learner_id.in_(service._own_learners(self.auth)))
        return await self.db.scalar(stmt.options(undefer(IssuedCredential.request_keys)).with_for_update())


async def writer(auth: Authorized, kind: Literal["staff", "learner"], request: Request) -> Writer:
    now = service._now()
    profile_id = await service.active_profile(auth, kind, now)
    key = require_key((request.state.m45_request_key or "").strip() or None)
    scope = json.dumps((auth.ctx.tenant.tenant_id, auth.ctx.user_id, request.url.path, key), separators=(",", ":"))
    return Writer(auth, profile_id, now, hashlib.sha256(scope.encode()).hexdigest())


def _expires_at(now: datetime, months: int | None) -> datetime | None:
    if months is None:
        return None
    year, month = divmod(now.year * 12 + now.month - 1 + months, 12)
    return now.replace(year=year, month=month + 1, day=1) + timedelta(days=now.day - 1)


def _code() -> str:
    return "".join(secrets.choice(ascii_uppercase + digits) for _ in range(12))


def signing_payload(credential: IssuedCredentialOut) -> bytes:
    fields = credential.model_dump(mode="json", by_alias=True, exclude={"proof"})
    return json.dumps(fields, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()


async def _insert_issue(
    w: Writer, out: IssuedCredentialOut, template: CredentialTemplate, institution: Institution, signature: str | None
) -> bool:
    proof = out.proof
    zone = ZoneInfo(institution.time_zone)
    # A collision in the globally unique verification table must also undo this attempt's issued row.
    async with w.db.begin_nested() as attempt:
        inserted = await w.db.scalar(
            pg_insert(IssuedCredential)
            .values(
                **out.model_dump(exclude={"proof", "evidence_entry_ids"}),
                institution_id=template.institution_id,
                request_keys=[w.key],
                signature=signature,
                proof_type=proof.type if proof else None,
                proof_verification_method=proof.verification_method if proof else None,
                proof_created=proof.created if proof else None,
            )
            .on_conflict_do_nothing(index_elements=[IssuedCredential.verification_code, IssuedCredential.tenant_id])
            .returning(IssuedCredential.id)
        )
        if inserted is None:
            await attempt.rollback()
            return False
        verified = await w.db.scalar(
            pg_insert(CredentialVerification)
            .values(
                tenant_id=w.tenant_id,
                verification_code=out.verification_code,
                result="valid",
                kind=template.kind,
                credential_name=template.name,
                institution_name=institution.name,
                issued_on=out.issued_at.astimezone(zone).date(),
                expires_on=out.expires_at.astimezone(zone).date() if out.expires_at else None,
            )
            .on_conflict_do_nothing(index_elements=[CredentialVerification.verification_code])
            .returning(CredentialVerification.verification_code)
        )
        if verified is None:
            await attempt.rollback()
            return False
        if out.evidence_entry_ids:
            await w.db.execute(
                insert(IssuedCredentialEvidence),
                [
                    {
                        "tenant_id": w.tenant_id,
                        "credential_id": out.id,
                        "position": position,
                        "portfolio_entry_id": entry,
                    }
                    for position, entry in enumerate(out.evidence_entry_ids, start=1)
                ],
            )
    return True


async def issue(w: Writer, vault: Vault, body: bytes) -> tuple[IssuedCredentialOut, bool]:
    input = parse_input(CredentialIssueIn, body)
    await w.lock("issue", w.key)
    issued_in_tenant = select(IssuedCredential).where(IssuedCredential.tenant_id == w.tenant_id)
    replay = await w.db.scalar(issued_in_tenant.where(IssuedCredential.request_keys.contains([w.key])))
    if replay is not None:
        submitted = (input.template_id, input.learner_id, input.evidence_entry_ids)
        if submitted != (replay.template_id, replay.learner_id, replay.evidence_entry_ids):
            raise _conflict()
        return service._present(replay, w.now), False

    pair = (
        await w.db.execute(
            select(CredentialTemplate, Institution)
            .join(
                Institution,
                (Institution.id == CredentialTemplate.institution_id)
                & (Institution.tenant_id == CredentialTemplate.tenant_id),
            )
            .where(CredentialTemplate.tenant_id == w.tenant_id, CredentialTemplate.id == input.template_id)
        )
    ).one_or_none()
    learner = await w.db.scalar(
        select(Learner.id).where(Learner.tenant_id == w.tenant_id, Learner.id == input.learner_id)
    )
    if pair is None or learner is None:
        raise _missing()
    template, institution = pair
    if template.status != "active" or not await service.owns_evidence(w.auth, learner, input.evidence_entry_ids):
        raise _conflict()

    signing_key = key_name(w.tenant_id, f"credential_signing_{institution.id}")
    index = None
    if template.format != "pdf_only":
        await w.lock("status-list", institution.id)
        index = await w.db.scalar(
            select(func.coalesce(func.max(IssuedCredential.status_list_index), -1) + 1).where(
                IssuedCredential.tenant_id == w.tenant_id, IssuedCredential.institution_id == institution.id
            )
        )
        await vault.create_signing_key(signing_key)

    uri = uuid4().urn
    hash_key = key_name(w.tenant_id, "credential_recipient_hash")
    await vault.create_key(hash_key)
    salt = await vault.hmac(hash_key, uri)
    recipient = hashlib.sha256(f"{salt}:{learner}".encode()).hexdigest()
    out = IssuedCredentialOut(
        id=new_id("icr"),
        tenant_id=w.tenant_id,
        template_id=template.id,
        learner_id=learner,
        format=cast(Format, template.format),
        credential_uri=uri,
        issuer_id=f"did:web:credentials.example:{hashlib.sha256(signing_key.encode()).hexdigest()}",
        recipient_identity_hash=f"sha256${recipient}",
        issued_at=w.now,
        expires_at=_expires_at(w.now, template.validity_months),
        status="issued",
        revoked_at=None,
        revoked_reason=None,
        verification_code=_code(),
        status_list_index=index,
        proof=None,
        evidence_entry_ids=input.evidence_entry_ids,
        issued_by_staff_profile_id=w.profile_id,
    )
    for _ in range(5):
        signature = None
        if index is not None:
            signature = await vault.sign(signing_key, signing_payload(out))
            version = signature.split(":", 2)[1].removeprefix("v")
            proof = CredentialProofOut(
                type="DataIntegrityProof", verification_method=f"{out.issuer_id}#key-{version}", created=w.now
            )
            out = out.model_copy(update={"proof": proof})
        if await _insert_issue(w, out, template, institution, signature):
            await w.audit(out.id, "m45.credential.issued")
            return out, True
        out = out.model_copy(update={"verification_code": _code()})
    raise ApiError(503, "internal", "Could not allocate a verification code.")


async def revoke(w: Writer, credential_id: str, body: bytes) -> IssuedCredentialOut:
    row = await w.target(credential_id)
    if row is not None and w.key in row.request_keys:
        return service._present(row, w.now)
    input = parse_input(CredentialRevokeIn, body)
    if row is None:
        raise _missing()
    if service._present(row, w.now).status != "issued":
        raise _conflict()
    row.status, row.revoked_at, row.revoked_reason = "revoked", w.now, input.reason
    row.request_keys = [*row.request_keys, w.key]
    await w.db.execute(
        update(CredentialVerification)
        .where(
            CredentialVerification.tenant_id == w.tenant_id,
            CredentialVerification.verification_code == row.verification_code,
        )
        .values(result="revoked")
    )
    await w.audit(row.id, "m45.credential.revoked")
    return service._present(row, w.now)


async def share(w: Writer, credential_id: str, body: bytes) -> HiddenCredentialsOut:
    row = await w.target(credential_id, own=True)
    if row is not None and w.key in row.request_keys:
        return await service.hidden(w.auth)
    input = parse_input(CredentialShareIn, body)
    if row is None:
        raise _missing()
    hidden = await w.db.get(CredentialHidden, (w.tenant_id, row.learner_id, row.id))
    if input.shared and hidden is not None:
        await w.db.delete(hidden)
    if not input.shared and hidden is None:
        w.db.add(CredentialHidden(tenant_id=w.tenant_id, learner_id=row.learner_id, credential_id=row.id))
    row.request_keys = [*row.request_keys, w.key]
    await w.audit(row.id, "m45.credential.shared")
    return await service.hidden(w.auth)
