"""LTI 1.3 Advantage, shared rules (M75, E-8, D293). NexusCampus is the platform; the outside product is the tool.

Everything a tool may do hangs on its connection: when that is not `connected`, or M75 is off, launches, tokens and
calls all stop. A tool reaches the subject offerings it was registered for and the assessments linked to it.
"""

import base64
import json
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass
from datetime import UTC, datetime
from hmac import compare_digest
from typing import Any

from cryptography.hazmat.primitives.asymmetric.rsa import RSAPublicKey
from cryptography.hazmat.primitives.serialization import load_pem_public_key
from fastapi import Request
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from nexus.core import db
from nexus.core.entitlements import module_enabled
from nexus.core.errors import ApiError
from nexus.core.request_context import SAFE_METHODS, app_settings
from nexus.core.school_day import day_at
from nexus.core.tenancy import TenantContext, tenant_transaction
from nexus.core.vault import Vault, key_name
from nexus.modules.m02.models import Person, RoleProfile
from nexus.modules.m13.models import Enrolment, Learner
from nexus.modules.m15.models import SubjectOffering
from nexus.modules.m75.lti_models import LtiTool
from nexus.modules.m75.models import Connection
from nexus.modules.m83.grant_auth import GrantSigner, signer_of

CLAIM = "https://purl.imsglobal.org/spec/lti/claim/"
AGS = "https://purl.imsglobal.org/spec/lti-ags/"
NRPS = "https://purl.imsglobal.org/spec/lti-nrps/"
ROLE = "http://purl.imsglobal.org/vocab/lis/v2/membership#"
#: What a tool may ask for. Making or changing line items is not offered: assessments are made by people.
SCOPES = {
    "l": f"{AGS}scope/lineitem.readonly",
    "r": f"{AGS}scope/result.readonly",
    "s": f"{AGS}scope/score",
    "m": f"{NRPS}scope/contextmembership.readonly",
}


@dataclass(frozen=True)
class Member:
    person_id: str
    role: str  # Instructor or Learner
    name: str
    learner_id: str | None = None


def unauthorized() -> ApiError:
    return ApiError(401, "unauthorized", "This LTI request is not valid.")


def not_found() -> ApiError:
    return ApiError(404, "not_found", "Not found.")


def seal(signer: GrantSigner, prefix: str, values: dict[str, Any], seconds: int) -> str:
    """A signed value that can travel through a browser or a tool; it carries ids only and ends by itself."""
    body = json.dumps({**values, "exp": int(datetime.now(UTC).timestamp()) + seconds}).encode()
    payload = f"{prefix}.{base64.urlsafe_b64encode(body).decode().rstrip('=')}"
    return f"{payload}.{signer.sign(payload)}"


def unseal(signer: GrantSigner, prefix: str, value: str) -> dict[str, Any]:
    parts = value.split(".")
    if len(parts) != 3 or parts[0] != prefix or not value.isascii():
        raise unauthorized()
    if not compare_digest(parts[2], signer.sign(f"{prefix}.{parts[1]}")):
        raise unauthorized()
    found: dict[str, Any] = json.loads(base64.urlsafe_b64decode(parts[1] + "=" * (-len(parts[1]) % 4)))
    if found["exp"] <= datetime.now(UTC).timestamp():
        raise unauthorized()
    return found


async def active_tool(session: AsyncSession, tenant_id: str, tool_id: str) -> LtiTool | None:
    if not await module_enabled(session, tenant_id, "M75"):
        return None
    stmt = select(LtiTool).join(Connection, Connection.id == LtiTool.connection_id)
    return await session.scalar(stmt.where(LtiTool.id == tool_id, Connection.status == "connected"))


@asynccontextmanager
async def tool_call(request: Request, scope: str) -> AsyncIterator[tuple[AsyncSession, TenantContext, LtiTool]]:
    """The tenant transaction of a call made by a tool with its own token."""
    kind, _, value = request.headers.get("authorization", "").partition(" ")
    if kind.lower() != "bearer":
        raise unauthorized()
    claims = unseal(signer_of(request), "nlt1", value.strip())
    ctx = TenantContext(claims["t"], client=claims["o"])
    write = request.method not in SAFE_METHODS
    async with tenant_transaction(db.sessionmaker(), ctx, app_settings(request), write=write) as session:
        tool = await active_tool(session, ctx.tenant_id, claims["o"])
        if tool is None:
            raise unauthorized()
        if scope not in claims["s"]:
            raise ApiError(403, "forbidden", "The token does not hold this scope.")
        yield session, ctx, tool


async def offering_of(session: AsyncSession, tool: LtiTool, offering_id: str) -> SubjectOffering:
    row = await session.get(SubjectOffering, offering_id) if offering_id in tool.subject_offering_ids else None
    if row is None:
        raise not_found()
    return row


async def members_of(session: AsyncSession, offering: SubjectOffering) -> list[Member]:
    """The teachers and today's learners of an offering, one entry for a person."""
    today = day_at(Learner.institution_id)
    shown = select(Person.id, Person.legal_name, Person.preferred_name)
    teachers = await session.execute(
        shown.join(RoleProfile, RoleProfile.person_id == Person.id)
        .where(
            RoleProfile.id.in_(offering.staff_profile_ids),
            RoleProfile.kind == "staff",
            RoleProfile.status == "active",
        )
        .order_by(Person.id)
    )
    learners = await session.execute(
        shown.add_columns(Learner.id)
        .join(Learner, Learner.person_id == Person.id)
        .join(Enrolment, Enrolment.learner_id == Learner.id)
        .where(
            Enrolment.class_group_id == offering.class_group_id,
            Enrolment.status == "active",
            Learner.status == "enrolled",
            Enrolment.effective_from <= today,
            or_(Enrolment.effective_to.is_(None), Enrolment.effective_to >= today),
        )
        .order_by(Person.id)
    )
    found = {row[0]: Member(row[0], "Learner", row[2] or row[1], row[3]) for row in learners}
    found |= {row[0]: Member(row[0], "Instructor", row[2] or row[1]) for row in teachers}
    return sorted(found.values(), key=lambda item: item.person_id)


def _number(value: int) -> str:
    return base64.urlsafe_b64encode(value.to_bytes((value.bit_length() + 7) // 8)).decode().rstrip("=")


async def public_jwks(vault: Vault, tenant_id: str) -> dict[str, list[dict[str, str]]]:
    keys = []
    for number, pem in enumerate(await vault.public_key_pems(key_name(tenant_id, "lti_signing")), start=1):
        key = load_pem_public_key(pem.encode())
        assert isinstance(key, RSAPublicKey)
        numbers = key.public_numbers()
        keys.append(
            {
                "kty": "RSA",
                "use": "sig",
                "alg": "RS256",
                "kid": f"{tenant_id}-{number}",
                "n": _number(numbers.n),
                "e": _number(numbers.e),
            }
        )
    return {"keys": keys}


async def id_token(vault: Vault, tenant_id: str, claims: dict[str, Any]) -> str:
    """Signed by the tenant's RSA key inside OpenBao; the private key never leaves it."""
    name = key_name(tenant_id, "lti_signing")
    kid = f"{tenant_id}-{len(await vault.public_key_pems(name))}"

    def part(value: dict[str, Any]) -> str:
        raw = json.dumps(value, separators=(",", ":"), ensure_ascii=False).encode()
        return base64.urlsafe_b64encode(raw).decode().rstrip("=")

    signed = f"{part({'alg': 'RS256', 'typ': 'JWT', 'kid': kid})}.{part(claims)}"
    signature = await vault.rsa_sign(name, signed.encode())
    return f"{signed}.{base64.urlsafe_b64encode(signature).decode().rstrip('=')}"
