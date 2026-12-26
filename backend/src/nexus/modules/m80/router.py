"""M80 reads (D246): devices, certificates' dates, readings, door events, meters and energy ideas."""

from datetime import date
from typing import Annotated, get_args

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy import select

from nexus.core.pagination import Page, PageQuery, page_query
from nexus.core.permissions import Authorized
from nexus.modules.m47.service import read_page
from nexus.modules.m79.models import EdgeNode
from nexus.modules.m80 import duty_schemas, reader_duties, reader_schemas, reader_trial, readers, retention
from nexus.modules.m80.models import IotAccessEvent, IotDevice, IotIdentity, IotMeter, IotReading, IotSuggestion
from nexus.modules.m80.schemas import (
    AccessEventOut,
    Decision,
    DeviceOut,
    DeviceStatus,
    IdentityOut,
    Kind,
    MeterOut,
    Metric,
    Outcome,
    ReadingOut,
    ServerOption,
    SuggestionOut,
)
from nexus.modules.online import filter_value, own_filter, read_any

READ, MANAGE, ACCESS, ENERGY = "m80.devices.read", "m80.devices.manage", "m80.access.read", "m80.energy.decide"
router = APIRouter(prefix="/api/v1", tags=["m80"])
Reader = Annotated[Authorized, Depends(read_any("M80", READ, MANAGE, ACCESS, ENERGY), scope="function")]
FigureReader = Annotated[Authorized, Depends(read_any("M80", READ, MANAGE, ENERGY), scope="function")]
ManageReader = Annotated[Authorized, Depends(read_any("M80", MANAGE), scope="function")]
AccessReader = Annotated[Authorized, Depends(read_any("M80", ACCESS), scope="function")]
EnergyReader = Annotated[Authorized, Depends(read_any("M80", ENERGY), scope="function")]
Paging = Annotated[PageQuery, Depends(page_query)]
DeviceId = Annotated[str | None, Query(alias="deviceId")]
#: Campus servers that joined and are not retired: only these can carry a door reader.
IN_USE = EdgeNode.status.notin_(("enrolling", "retired"))


@router.get("/iot-devices")
async def devices(auth: Reader, page: Paging, kind: str | None = None, status: str | None = None) -> Page[DeviceOut]:
    query = select(IotDevice)
    if (wanted := filter_value(kind, "kind", get_args(Kind))) is not None:
        query = query.where(IotDevice.kind == wanted)
    if (state := filter_value(status, "status", get_args(DeviceStatus))) is not None:
        query = query.where(IotDevice.status == state)
    return await read_page(auth, query.order_by(IotDevice.created_at, IotDevice.id), DeviceOut, page)


@router.get("/iot-device-identities")
async def identities(auth: ManageReader, page: Paging, device_id: DeviceId = None) -> Page[IdentityOut]:
    query = select(IotIdentity)
    if (device := await own_filter(auth, IotDevice, device_id, "deviceId")) is not None:
        query = query.where(IotIdentity.device_id == device)
    return await read_page(auth, query.order_by(IotIdentity.issued_at, IotIdentity.id), IdentityOut, page)


@router.get("/iot-readings")
async def readings(
    auth: FigureReader, page: Paging, device_id: DeviceId = None, metric: str | None = None
) -> Page[ReadingOut]:
    query = select(IotReading)
    if (device := await own_filter(auth, IotDevice, device_id, "deviceId")) is not None:
        query = query.where(IotReading.device_id == device)
    if (wanted := filter_value(metric, "metric", get_args(Metric))) is not None:
        query = query.where(IotReading.metric == wanted)
    return await read_page(auth, query.order_by(IotReading.recorded_at.desc(), IotReading.id), ReadingOut, page)


@router.get("/iot-energy-meters")
async def meters(auth: FigureReader, page: Paging) -> Page[MeterOut]:
    return await read_page(auth, select(IotMeter).order_by(IotMeter.id), MeterOut, page)


@router.get("/iot-access-events")
async def access_events(
    auth: AccessReader, request: Request, page: Paging, device_id: DeviceId = None, outcome: str | None = None
) -> Page[AccessEventOut]:
    """Never by person: the list must not become one person's movement history (D246)."""
    if "subjectId" in request.query_params:
        filter_value("x", "subjectId", ())
    query = select(IotAccessEvent).where(retention.visible())
    if (device := await own_filter(auth, IotDevice, device_id, "deviceId")) is not None:
        query = query.where(IotAccessEvent.device_id == device)
    if (wanted := filter_value(outcome, "outcome", get_args(Outcome))) is not None:
        query = query.where(IotAccessEvent.outcome == wanted)
    order = (IotAccessEvent.occurred_at.desc(), IotAccessEvent.id)
    result = await read_page(auth, query.order_by(*order), AccessEventOut, page)
    # Device-provided replay identifiers are also unsuitable for display.
    return Page.of(
        [row.model_copy(update={"subject_id": None, "client_id": row.id}) for row in result.items], result.total, page
    )


@router.get("/iot-energy-suggestions")
async def suggestions(auth: EnergyReader, page: Paging, decision: str | None = None) -> Page[SuggestionOut]:
    query = select(IotSuggestion)
    if (wanted := filter_value(decision, "decision", get_args(Decision))) is not None:
        query = query.where(IotSuggestion.decision == wanted)
    order = (IotSuggestion.created_at.desc(), IotSuggestion.id)
    return await read_page(auth, query.order_by(*order), SuggestionOut, page)


@router.get("/iot-edge-nodes")
async def servers(auth: ManageReader) -> list[ServerOption]:
    rows = await auth.ctx.db.scalars(select(EdgeNode).where(IN_USE).order_by(EdgeNode.name, EdgeNode.id))
    return [ServerOption(id=row.id, name=row.name) for row in rows]


Supervisor = Annotated[Authorized, Depends(read_any("M80", readers.RIGHT), scope="function")]


@router.get("/attendance-reader-people")
async def reader_people(auth: ManageReader, page: Paging) -> Page[reader_schemas.Candidate]:
    items = list((await readers.people(auth)).values())
    return Page.of(items[page.offset : page.offset + page.page_size], len(items), page)


@router.get("/attendance-reader-links")
async def reader_links(auth: ManageReader, page: Paging) -> Page[reader_schemas.LinkOut]:
    items = await readers.links(auth)
    return Page.of(items[page.offset : page.offset + page.page_size], len(items), page)


@router.get("/attendance-reader-scans")
async def reader_scans(auth: Supervisor, page: Paging) -> Page[reader_schemas.ScanOut]:
    items = await readers.scans(auth)
    return Page.of(items[page.offset : page.offset + page.page_size], len(items), page)


@router.get("/door-retention")
async def door_retention(auth: ManageReader) -> retention.Answer:
    return retention.Answer(days=await retention.current(auth.ctx.db))


@router.get("/reader-duties")
async def duties(auth: Supervisor, page: Paging) -> Page[duty_schemas.Rota]:
    items = await reader_duties.listing(auth)
    return Page.of(items[page.offset : page.offset + page.page_size], len(items), page)


@router.get("/reader-trial")
async def trial(
    auth: Supervisor,
    page: Paging,
    device_id: Annotated[str, Query(alias="deviceId", pattern=r"^[a-zA-Z0-9_-]{1,128}$")],
    first: date,
) -> Page[reader_trial.Trial]:
    items = await reader_trial.week(auth, device_id, first)
    return Page.of(items[page.offset : page.offset + page.page_size], len(items), page)
