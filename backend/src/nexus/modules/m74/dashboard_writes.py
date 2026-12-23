"""M74 dashboards (NEX-779, 780; D267, D268). Only the owner writes; closed reports are never named."""

from datetime import UTC, datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Request

from nexus.core.ids import new_id
from nexus.modules.m74 import service
from nexus.modules.m74.models import Dashboard
from nexus.modules.m74.schemas import DashboardIn, DashboardOut, EmbedIn
from nexus.modules.m74.write_router import shared_roles
from nexus.modules.online import Writer, all_fields, invalid_field, online_writer, parse

router = APIRouter(prefix="/api/v1", tags=["m74"])
Dashboards = Annotated[Writer, Depends(online_writer("M74", service.DASHBOARDS), scope="function")]
HEIGHT = 4
MAX_TILES = 24


def place(tiles: list[tuple[bool, dict[str, Any]]]) -> list[dict[str, Any]]:
    """Tiles in reading order, two halves or one full width per line."""
    x = y = 0
    placed = []
    for wide, tile in tiles:
        if wide and x > 0:
            x, y = 0, y + HEIGHT
        placed.append({**tile, "x": x, "y": y, "w": 12 if wide else 6, "h": HEIGHT})
        if wide or x > 0:
            x, y = 0, y + HEIGHT
        else:
            x = 6
    return placed


async def fill(row: Dashboard, request: Request, open_reports: set[str]) -> None:
    """Sets name and tiles; a tile that is hidden from the owner now is kept."""
    kept = [tile for tile in row.tiles if tile["reportId"] not in open_reports]
    body = parse(DashboardIn, await request.body())
    if len(body.tiles) + len(kept) > MAX_TILES or any(tile.report_id not in open_reports for tile in body.tiles):
        raise invalid_field("tiles")
    new = [(tile.wide, {"id": new_id("til"), "reportId": tile.report_id, "chart": tile.chart}) for tile in body.tiles]
    row.name = body.name
    row.tiles = place([*new, *((tile["w"] > 6, tile) for tile in kept)])


@router.post("/report-dashboards", status_code=201)
async def add(writer: Dashboards, request: Request) -> DashboardOut:
    open_reports = set(await (await service.viewer_of(writer.auth)).reports())
    now = datetime.now(UTC)
    row = Dashboard(
        id=new_id("dsh"),
        tenant_id=writer.auth.ctx.tenant.tenant_id,
        owner_staff_profile_id=writer.staff_id,
        tiles=[],
        visibility="private",
        shared_role_ids=[],
        embed_origins=[],
        created_at=now,
        updated_at=now,
    )
    await fill(row, request, open_reports)
    writer.auth.ctx.db.add(row)
    await writer.audit("dashboard", row.id, *all_fields(DashboardOut))
    return service.dashboard_out(row, open_reports)


@router.patch("/report-dashboards/{row_id}")
async def change(writer: Dashboards, request: Request, row_id: str) -> DashboardOut:
    viewer = await service.viewer_of(writer.auth)
    row = await viewer.dashboard(row_id)
    open_reports = set(await viewer.reports())
    await fill(row, request, open_reports)
    row.updated_at = datetime.now(UTC)
    await writer.audit("dashboard", row.id, "name", "tiles", "updatedAt")
    return service.dashboard_out(row, open_reports)


@router.post("/report-dashboards/{row_id}/sharing")
async def share(writer: Dashboards, request: Request, row_id: str) -> DashboardOut:
    viewer = await service.viewer_of(writer.auth)
    row = await viewer.dashboard(row_id)
    row.shared_role_ids = await shared_roles(writer, request)
    row.visibility = "shared" if row.shared_role_ids else "private"
    row.updated_at = datetime.now(UTC)
    await writer.audit("dashboard", row.id, "visibility", "sharedRoleIds", "updatedAt")
    return service.dashboard_out(row, set(await viewer.reports()))


@router.post("/report-dashboards/{row_id}/embed")
async def embed(writer: Dashboards, request: Request, row_id: str) -> DashboardOut:
    viewer = await service.viewer_of(writer.auth)
    row = await viewer.dashboard(row_id)
    row.embed_origins = parse(EmbedIn, await request.body()).allowed_origins
    row.updated_at = datetime.now(UTC)
    await writer.audit("dashboard", row.id, "embed", "updatedAt")
    return service.dashboard_out(row, set(await viewer.reports()))


@router.delete("/report-dashboards/{row_id}")
async def remove(writer: Dashboards, row_id: str) -> DashboardOut:
    viewer = await service.viewer_of(writer.auth)
    row = await viewer.dashboard(row_id)
    answer = service.dashboard_out(row, set(await viewer.reports()))
    await writer.auth.ctx.db.delete(row)
    await writer.audit("dashboard", row_id, "removed")
    return answer
