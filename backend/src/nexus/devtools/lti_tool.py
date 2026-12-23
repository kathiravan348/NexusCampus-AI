"""`nexus-lti-tool <tenant id> <connection id> …`: registers an LTI 1.3 tool for a service added in M75 (D293).

Prints what the maker of the tool needs. Nothing printed is secret: the tool signs in with its own key. Until a screen
exists an operator runs this for the institution. The named member of staff answers for the marks the tool sends.
"""

import argparse
import asyncio
import json
import sys
from datetime import UTC, datetime
from uuid import uuid4

import httpx2
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from nexus.core.audit import AuditInput, changes, record_audit
from nexus.core.ids import new_id
from nexus.core.tenancy import TENANT_SETTING, TenantContext
from nexus.core.timing import utf8_console
from nexus.core.vault import HttpVault, Vault, key_name
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m15.models import SubjectOffering
from nexus.modules.m20.models import Assessment
from nexus.modules.m75.lti_models import LtiLineItem, LtiTool
from nexus.modules.m75.models import Connection
from nexus.modules.m75.schemas import public_https
from nexus.settings import get_settings


async def register(owner_url: str, vault: Vault, args: argparse.Namespace) -> str:
    """Writes the tool and connects its service, all or nothing; returns the client id."""
    login, launch, jwks, *redirects = map(
        public_https, (args.login_url, args.launch_url, args.jwks_url, *args.redirect_url)
    )
    offerings, items = sorted(set(args.offering)), sorted(set(args.assessment))
    tenant, now, client_id = args.tenant, datetime.now(UTC), f"nxl_{uuid4().hex}"
    engine = create_async_engine(owner_url)
    try:
        async with async_sessionmaker(engine)() as db, db.begin():
            await db.execute(text("SELECT set_config(:n, :t, true)"), {"n": TENANT_SETTING, "t": tenant})
            service = await db.scalar(
                select(Connection)
                .where(Connection.id == args.connection, Connection.tenant_id == tenant)
                .with_for_update()
            )
            if service is None or service.kind != "lti" or service.status not in ("draft", "disconnected"):
                raise ValueError("the connection must be an LTI service that is not connected yet")
            if await db.scalar(select(LtiTool.id).where(LtiTool.connection_id == service.id)):
                raise ValueError("this service already has a tool; remove the service and add it again")
            teacher = await db.get(RoleProfile, args.staff)
            if teacher is None or (teacher.tenant_id, teacher.kind, teacher.status) != (tenant, "staff", "active"):
                raise ValueError("the responsible person must be an active member of staff")
            found = await db.scalars(
                select(SubjectOffering.id).where(SubjectOffering.tenant_id == tenant, SubjectOffering.id.in_(offerings))
            )
            if set(found) != set(offerings):
                raise ValueError("a subject offering is not known")
            free = await db.scalars(
                select(Assessment.id).where(
                    Assessment.tenant_id == tenant,
                    Assessment.id.in_(items),
                    Assessment.subject_offering_id.in_(offerings),
                    Assessment.rubric_id.is_(None),
                    Assessment.id.not_in(select(LtiLineItem.assessment_id).where(LtiLineItem.tenant_id == tenant)),
                )
            )
            if set(free) != set(items):
                raise ValueError("an assessment is not in these offerings, has a rubric or belongs to another tool")
            tool = LtiTool(
                id=new_id("ltt"),
                tenant_id=tenant,
                connection_id=service.id,
                client_id=client_id,
                login_url=login,
                launch_url=launch,
                jwks_url=jwks,
                redirect_urls=redirects,
                subject_offering_ids=offerings,
                shares_names=args.share_names,
                responsible_staff_profile_id=teacher.id,
                created_at=now,
            )
            db.add(tool)
            await db.flush()
            db.add_all(LtiLineItem(id=new_id("lli"), tenant_id=tenant, tool_id=tool.id, assessment_id=i) for i in items)
            service.status, service.connected_at = "connected", now
            event = AuditInput(
                action="m75.ltiTool.registered",
                actor_kind="system",
                target_type="ltiTool",
                target_id=tool.id,
                changes=changes("subjectOfferingIds", "assessmentIds", "sharesNames"),
            )
            await record_audit(db, TenantContext(tenant), event)
            await vault.create_import_key(key_name(tenant, "lti_signing"))  # last: without a key nothing is written
    finally:
        await engine.dispose()
    return client_id


async def _run(args: argparse.Namespace) -> None:
    settings = get_settings()
    async with httpx2.AsyncClient(timeout=30) as http:
        url = settings.migrate_database_url.get_secret_value()
        client_id = await register(url, HttpVault(settings, http), args)
    issuer = settings.api_public_url.rstrip("/")
    told = {
        "issuer": issuer,
        "client_id": client_id,
        "deployment_id": args.connection,
        "authorization_endpoint": f"{issuer}/api/v1/lti/authorize",
        "token_endpoint": f"{issuer}/api/v1/lti/token",
        "jwks_uri": f"{issuer}/api/v1/lti/tenants/{args.tenant}/jwks",
        "launch_addresses": [f"{issuer}/api/v1/lti/launch/{args.connection}/{item}" for item in args.offering],
    }
    print(json.dumps(told, indent=2))


def main() -> None:
    utf8_console()
    parser = argparse.ArgumentParser(description="Register an LTI 1.3 tool for a service of an institution.")
    parser.add_argument("tenant")
    parser.add_argument("connection")
    parser.add_argument("--login-url", required=True)
    parser.add_argument("--launch-url", required=True)
    parser.add_argument("--jwks-url", required=True)
    parser.add_argument("--redirect-url", action="append", required=True)
    parser.add_argument("--staff", required=True, help="role profile that answers for the marks the tool sends")
    parser.add_argument("--offering", action="append", required=True, help="subject offering the tool is used in")
    parser.add_argument("--assessment", action="append", default=[], help="assessment the tool may send scores for")
    parser.add_argument("--share-names", action="store_true", help="tell the tool the names of its users")
    try:
        asyncio.run(_run(parser.parse_args()), loop_factory=asyncio.SelectorEventLoop)
    except ValueError as exc:
        sys.exit(str(exc))


if __name__ == "__main__":
    main()
