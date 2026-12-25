"""P15 launch reports (NEX-817, D326): counts and sign-off days that servers send; no institution data (V-7).

A server never says which customer it speaks for. That comes from Control's own record of the server, and on a shared
cell from the customer that holds the tenant in that region. A tenant Control does not know there is dropped.
"""

import logging
from datetime import UTC, datetime, timedelta
from typing import Annotated, Any, Literal, Self

from fastapi import APIRouter, Depends, Request, Response
from pydantic import Field, ValidationError, model_validator
from sqlalchemy import (
    ARRAY,
    CheckConstraint,
    Column,
    DateTime,
    ForeignKey,
    Integer,
    String,
    Table,
    Text,
    cast,
    delete,
    func,
    select,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import insert as pg_insert

from nexus.control.accounts import accounts
from nexus.control.fleet import AgentDeployment, agent_deployment, deployments, read_bounded
from nexus.control.resources import CamelModel, Resource, engine_of, mount
from nexus.control.rows import to_db
from nexus.control.staff import Id, IsoDate, UtcDateTime, metadata
from nexus.core.errors import ApiError, ApiErrorDetail

ID = 64
MAX_REPORT_BYTES = 768 * 1024
MIN_REPORT_INTERVAL = timedelta(seconds=60)
STEP_KEYS = ("imports", "training", "firstRollCall", "firstBilling")

log = logging.getLogger("nexus.control.launch")

launch_reports = Table(
    "launch_reports",
    metadata,
    Column("deployment_id", String(ID), ForeignKey(deployments.c.id), primary_key=True),
    Column("tenant_id", String(ID), primary_key=True),
    Column("account_id", String(ID), ForeignKey(accounts.c.id), nullable=False, index=True),
    Column("institutions", Integer, nullable=False),
    Column("live", Integer, nullable=False),
    Column("steps", JSONB, nullable=False),
    Column("reported_at", DateTime(timezone=True), nullable=False),
    CheckConstraint("institutions >= 1 AND live BETWEEN 0 AND institutions", name="launch_reports_counts"),
    CheckConstraint("jsonb_array_length(steps) = 4", name="launch_reports_steps"),
)

Count = Annotated[int, Field(ge=0, le=100_000, strict=True)]


class LaunchStepCount(CamelModel):
    key: Literal["imports", "training", "firstRollCall", "firstBilling"]
    signed: Count
    last_signed_on: IsoDate | None

    @model_validator(mode="after")
    def _day_and_count(self) -> Self:
        if (self.signed > 0) != (self.last_signed_on is not None):
            raise ValueError("a signed step has a day")
        return self


class TenantLaunch(CamelModel):
    tenant_id: Id
    institutions: Annotated[int, Field(ge=1, le=100_000, strict=True)]
    live: Count
    steps: Annotated[list[LaunchStepCount], Field(min_length=4, max_length=4)]

    @model_validator(mode="after")
    def _fits(self) -> Self:
        if tuple(step.key for step in self.steps) != STEP_KEYS:
            raise ValueError("each step once, in order")
        if max(self.live, *(step.signed for step in self.steps)) > self.institutions:
            raise ValueError("a count is higher than the number of institutions")
        return self


class LaunchReport(TenantLaunch):
    deployment_id: Id
    account_id: Id
    reported_at: UtcDateTime


class LaunchBody(CamelModel):
    at: UtcDateTime
    tenants: Annotated[list[TenantLaunch], Field(max_length=1000)]


router = APIRouter(prefix="/control/api/v1", tags=["P15 launch"])

LAUNCH_REPORTS = Resource(
    "launch-reports",
    launch_reports,
    LaunchReport,
    "ctl.project.read",
    {"accountId": "account_id"},
    key=None,
    order=launch_reports.c.account_id,
)
mount(router, LAUNCH_REPORTS)


async def _owners(conn: Any, deployment: Any, tenant_ids: list[str]) -> dict[str, str]:
    """Tenant → customer, from Control's records only."""
    if deployment.account_id is not None:
        return dict.fromkeys(tenant_ids, deployment.account_id)
    rows = await conn.execute(
        select(accounts.c.id, accounts.c.tenant_ids).where(
            accounts.c.delivery_model == "saas_shared",
            accounts.c.region == deployment.region,
            accounts.c.tenant_ids.op("&&")(cast(tenant_ids, ARRAY(Text))),
        )
    )
    return {tenant_id: row.id for row in rows for tenant_id in row.tenant_ids}


@router.post("/agent/launch", status_code=204)
async def agent_launch_report(
    request: Request, agent: Annotated[AgentDeployment, Depends(agent_deployment)]
) -> Response:
    """The launch report of one server, authenticated by its agent token."""
    if agent.air_gapped:
        raise ApiError(403, "forbidden", "Air-gapped deployments do not send reports.")
    raw = await read_bounded(request, MAX_REPORT_BYTES, "Launch report")
    try:
        body = LaunchBody.model_validate_json(raw)
    except ValidationError as exc:
        log.info("agent launch report deployment=%s outcome=invalid", agent.id)
        details = [
            ApiErrorDetail(path=".".join(str(p) for p in err["loc"]), message=str(err["msg"]))
            for err in exc.errors()[:20]
        ]
        raise ApiError(422, "invalid_request", "The launch report is not valid.", details) from None

    now = datetime.now(UTC)
    async with engine_of(request).begin() as conn:
        deployment = (
            await conn.execute(
                select(deployments.c.account_id, deployments.c.region, deployments.c.air_gapped)
                .where(deployments.c.id == agent.id)
                .with_for_update()
            )
        ).one()
        if deployment.air_gapped:
            raise ApiError(403, "forbidden", "Air-gapped deployments do not send reports.")
        last = await conn.scalar(
            select(func.max(launch_reports.c.reported_at)).where(launch_reports.c.deployment_id == agent.id)
        )
        if last is not None and now - last < MIN_REPORT_INTERVAL:
            raise ApiError(429, "rate_limited", "At most one launch report per 60 seconds is allowed.")
        sent = {tenant.tenant_id: tenant for tenant in body.tenants}
        owners = await _owners(conn, deployment, list(sent)) if sent else {}
        kept = 0
        for tenant_id, tenant in sent.items():
            account_id = owners.get(tenant_id)
            if account_id is None:
                continue
            kept += 1
            row = {
                **to_db(launch_reports, tenant.model_dump()),
                "deployment_id": agent.id,
                "account_id": account_id,
                "reported_at": now,
            }
            # After a move the new server speaks for the tenant of this customer.
            await conn.execute(
                delete(launch_reports).where(
                    launch_reports.c.account_id == account_id,
                    launch_reports.c.tenant_id == tenant_id,
                    launch_reports.c.deployment_id != agent.id,
                )
            )
            await conn.execute(
                pg_insert(launch_reports)
                .values(row)
                .on_conflict_do_update(index_elements=["deployment_id", "tenant_id"], set_=row)
            )
    log.info("agent launch report deployment=%s outcome=ok tenants=%s dropped=%s", agent.id, kept, len(sent) - kept)
    return Response(status_code=204)


def seed_rows(conn: Any, rows: list[dict[str, Any]]) -> int:
    """Upserts the demo launch reports, after the servers."""
    for raw in rows:
        row = to_db(launch_reports, LaunchReport.model_validate(raw).model_dump())
        conn.execute(
            pg_insert(launch_reports)
            .values(row)
            .on_conflict_do_update(index_elements=["deployment_id", "tenant_id"], set_=row)
        )
    return len(rows)
