"""Launch report to Nexus Control (NEX-817, D326): per tenant that is launching, how many institutions finished each
step and the last day. No names, no files, no people (V-6, V-7). The same switches as the health report stop it."""

from datetime import UTC, datetime
from typing import Any

import httpx2
from sqlalchemy import Connection, text

from nexus.agent.health import ReportResult, control_endpoint, post_report, report_skip_reason
from nexus.modules.m01.launch import STEPS
from nexus.settings import Settings

LAUNCH_ENDPOINT_PATH = "/control/api/v1/agent/launch"
#: The newest launches win when a cell holds more; Control keeps what it already knows about the others.
MAX_TENANTS = 1000


def _tenant(conn: Connection, tenant_id: str) -> dict[str, Any] | None:
    """The report of one tenant, or None when it is not launching: all live and nothing ever signed."""
    conn.execute(text("SELECT set_config('app.tenant_id', :t, true)"), {"t": tenant_id})
    total, live = conn.execute(text("SELECT count(*), count(live_at) FROM institutions")).one()
    signed = {
        row.step: row
        for row in conn.execute(
            text("SELECT step, count(*) AS n, max(signed_on) AS last FROM launch_signoffs GROUP BY step")
        )
    }
    if not total or (live == total and not signed):
        return None
    steps = []
    for key, _, _ in STEPS:
        row = signed.get(key)
        steps.append(
            {
                "key": key,
                "signed": row.n if row else 0,
                "lastSignedOn": row.last.isoformat() if row else None,
            }
        )
    return {"tenantId": tenant_id, "institutions": total, "live": live, "steps": steps}


def measure_launch(conn: Connection) -> dict[str, Any]:
    tenants = [str(t) for t in conn.execute(text("SELECT * FROM nexus_audit_tenants()")).scalars()]
    rows = [row for row in (_tenant(conn, tenant_id) for tenant_id in tenants) if row is not None]
    rows.sort(key=lambda row: max((s["lastSignedOn"] or "" for s in row["steps"]), default=""), reverse=True)
    return {
        "at": datetime.now(UTC).replace(microsecond=0).isoformat().replace("+00:00", "Z"),
        "tenants": rows[:MAX_TENANTS],
    }


def send_launch(conn: Connection, settings: Settings, *, transport: httpx2.BaseTransport | None = None) -> ReportResult:
    skip = report_skip_reason(settings)
    if skip is not None:
        return ReportResult(sent=False, message=skip)
    endpoint = control_endpoint(settings.control_url, LAUNCH_ENDPOINT_PATH)
    if endpoint is None:
        return ReportResult(
            sent=False, message="failed: invalid control URL (https required, http only on this machine)"
        )
    payload = measure_launch(conn)
    if not payload["tenants"]:
        return ReportResult(sent=False, message="skipped: no institution is launching")
    return post_report(settings, endpoint, payload, "launch report", transport)
