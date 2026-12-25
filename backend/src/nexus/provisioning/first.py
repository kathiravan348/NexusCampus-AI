"""`nexus-first-institution`: creates an institution on a self-hosted install and invites its administrator (NEX-818).

Nexus Control does this on SaaS cells with a signed command; a self-hosted site refuses that command (D60), so its own
operator runs this one. Same five steps, safe to run again. Prints ids and step names only, never a name or e-mail.
"""

import argparse
import sys
from collections.abc import Sequence

import httpx2
from pydantic import ValidationError

from nexus.core.timing import utf8_console
from nexus.core.vault import HttpVault, Vault
from nexus.modules.m02.keycloak_admin import HttpKeycloakAdmin, KeycloakAdmin
from nexus.provisioning.tenant import ProvisionTenantArgs, StepReport, _run_async, provision_tenant
from nexus.settings import Settings, get_settings


def _parse(argv: Sequence[str] | None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(prog="nexus-first-institution", description="Create an institution on this site.")
    parser.add_argument("--id", required=True, help="short id that never changes, for example ten-greenfield")
    parser.add_argument("--name", required=True, help="name of the institution")
    parser.add_argument("--type", required=True, help="ey, k12, he, voc, tp, sk, onl or grp")
    parser.add_argument("--plan", default="enterprise", help="starter, standard or enterprise (default)")
    parser.add_argument("--admin-name", required=True, help="full name of the first administrator")
    parser.add_argument("--admin-email", required=True, help="work e-mail; the sign-in invitation goes there")
    return parser.parse_args(argv)


def main(
    argv: Sequence[str] | None = None,
    *,
    settings: Settings | None = None,
    vault: Vault | None = None,
    keycloak: KeycloakAdmin | None = None,
) -> None:
    utf8_console()
    given = _parse(argv)
    cfg = settings or get_settings()
    if cfg.install_mode == "saas":
        sys.exit("Refused: Nexus Control creates the institutions of a cloud cell.")
    try:
        args = ProvisionTenantArgs.model_validate(
            {
                "tenantId": given.id,
                "name": given.name,
                "institutionType": given.type,
                "region": cfg.region,
                "planCode": given.plan,
                "owner": {"legalName": given.admin_name, "workEmail": given.admin_email},
            }
        )
    except ValidationError as error:
        fields = sorted({".".join(str(part) for part in issue["loc"]) for issue in error.errors()})
        sys.exit(f"Check these values: {', '.join(fields)}")

    async def run() -> StepReport:
        async with httpx2.AsyncClient(timeout=20) as http:
            return await provision_tenant(
                cfg, vault or HttpVault(cfg, http), keycloak or HttpKeycloakAdmin(cfg, http), args
            )

    report: StepReport = _run_async(run())
    if report.reason is not None:
        sys.exit(f"Stopped at {report.failed_step or 'the start'}: {report.reason}. Correct it and run this again.")
    print(f"{report.tenant_id}: ready ({', '.join(report.steps_done)})")
