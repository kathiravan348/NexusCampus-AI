"""M80 changes (D277, D302): adding and retiring devices, their certificates, deciding energy ideas."""

from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Request
from sqlalchemy import select, update

from nexus.core.ids import new_id
from nexus.modules.m78.pages import now
from nexus.modules.m79.models import EdgeNode
from nexus.modules.m80 import adapters, duty_schemas, reader_duties, reader_schemas, readers, retention
from nexus.modules.m80.certificates import new_identity
from nexus.modules.m80.models import UNITS, IotDevice, IotIdentity, IotMeter, IotSuggestion
from nexus.modules.m80.router import ENERGY, IN_USE, MANAGE
from nexus.modules.m80.schemas import DecisionIn, DeviceIn, DeviceNameIn, DeviceOut, IdentityOut, SuggestionOut
from nexus.modules.m83.keys import cipher_of
from nexus.modules.online import Writer, conflict, invalid_field, online_writer, out, own_row, parse

router = APIRouter(prefix="/api/v1", tags=["m80"])
Manager = Annotated[Writer, Depends(online_writer("M80", MANAGE), scope="function")]
Decider = Annotated[Writer, Depends(online_writer("M80", ENERGY), scope="function")]
#: Until a real provider is connected (D216 rule 6), devices speak our own open protocol (NEX-703).
PROVIDER = "nexus"


async def _withdraw(writer: Writer, device: IotDevice, at: datetime, *, rotated: bool = False) -> None:
    """Ends the live certificate and forgets its key."""
    live = update(IotIdentity).where(IotIdentity.device_id == device.id, IotIdentity.revoked_at.is_(None))
    await writer.auth.ctx.db.execute(live.values(revoked_at=at, private_key=None, rotated=rotated))


@router.post("/iot-devices", status_code=201)
async def add(writer: Manager, request: Request) -> DeviceOut:
    body = parse(DeviceIn, await request.body())
    db = writer.auth.ctx.db
    if body.edge_node_id is not None:
        server = None
        if "\x00" not in body.edge_node_id:
            server = await db.scalar(select(EdgeNode.id).where(EdgeNode.id == body.edge_node_id, IN_USE))
        if server is None:
            raise invalid_field("edgeNodeId")
    if await db.scalar(select(IotDevice.id).where(IotDevice.external_id == body.external_id)) is not None:
        raise conflict()
    device = IotDevice(
        id=new_id("iod"),
        tenant_id=writer.auth.ctx.tenant.tenant_id,
        name=body.name,
        kind=body.kind,
        provider_key=PROVIDER,
        external_id=body.external_id,
        edge_node_id=body.edge_node_id,
        status="pending",
        created_at=now(),
    )
    db.add(device)
    await db.flush()
    fields = ["name", "kind", "externalId", "edgeNodeId"]
    if body.utility is not None:
        unit = UNITS[body.utility]
        db.add(
            IotMeter(id=new_id("iom"), tenant_id=device.tenant_id, device_id=device.id, utility=body.utility, unit=unit)
        )
        fields.append("utility")
    await writer.audit("iotDevice", device.id, *fields)
    return out(DeviceOut, device)


@router.patch("/iot-devices/{row_id}")
async def rename(writer: Manager, request: Request, row_id: str) -> DeviceOut:
    device = await own_row(writer.auth, IotDevice, row_id)
    body = parse(DeviceNameIn, await request.body())
    if device.status == "retired":
        raise conflict()
    device.name = body.name
    await writer.audit("iotDevice", device.id, "name")
    return out(DeviceOut, device)


@router.delete("/iot-devices/{row_id}")
async def remove(writer: Manager, row_id: str) -> DeviceOut:
    """Only a device that never started; its meter goes with it."""
    device = await own_row(writer.auth, IotDevice, row_id)
    if device.status != "pending":
        raise conflict()
    answer = out(DeviceOut, device)
    await writer.audit("iotDevice", device.id, "removed")
    await writer.auth.ctx.db.delete(device)
    return answer


@router.post("/iot-devices/{row_id}/certificate", status_code=201)
async def certify(writer: Manager, request: Request, row_id: str) -> IdentityOut:
    """The first certificate starts the device; a new one ends the old one."""
    device = await own_row(writer.auth, IotDevice, row_id)
    if device.status == "retired":
        raise conflict()
    # Only an uninterrupted rotation permits late delivery from the old certificate.
    at = now().replace(microsecond=0)
    await _withdraw(writer, device, at, rotated=True)
    identity = await new_identity(cipher_of(request), device, at)
    writer.auth.ctx.db.add(identity)
    fields = ["certificate"]
    if device.status == "pending":
        device.status, device.installed_at = "active", at
        fields += ["status", "installedAt"]
    await writer.audit("iotDevice", device.id, *fields)
    return out(IdentityOut, identity)


@router.post("/iot-devices/{row_id}/certificate/withdraw")
async def withdraw(writer: Manager, row_id: str) -> IdentityOut:
    """Cuts the device off at once, until it gets a new certificate."""
    device = await own_row(writer.auth, IotDevice, row_id)
    live = select(IotIdentity).where(IotIdentity.device_id == device.id, IotIdentity.revoked_at.is_(None))
    identity = await writer.auth.ctx.db.scalar(live.with_for_update())
    if identity is None:
        raise conflict()
    identity.revoked_at, identity.private_key = now(), None
    await writer.audit("iotDevice", device.id, "certificate")
    return out(IdentityOut, identity)


@router.post("/iot-devices/{row_id}/retire")
async def retire(writer: Manager, row_id: str) -> DeviceOut:
    """For good, together with its certificate."""
    device = await own_row(writer.auth, IotDevice, row_id)
    if device.status in ("pending", "retired"):
        raise conflict()
    at = now()
    await _withdraw(writer, device, at)
    device.status, device.retired_at = "retired", at
    await writer.audit("iotDevice", device.id, "status", "retiredAt", "certificate")
    return out(DeviceOut, device)


@router.post("/iot-energy-suggestions/{row_id}/decision")
async def decide(writer: Decider, request: Request, row_id: str) -> SuggestionOut:
    """Once, in the decider's name. No device changes by it."""
    row = await own_row(writer.auth, IotSuggestion, row_id)
    decision = parse(DecisionIn, await request.body()).decision
    if row.decision != "pending":
        raise conflict()
    row.decision, row.decided_by_staff_profile_id, row.decided_at = decision, writer.staff_id, now()
    await writer.audit("iotEnergySuggestion", row.id, "decision", "decidedByStaffProfileId", "decidedAt")
    return out(SuggestionOut, row)


@router.post("/iot-simulations")
async def simulate_device(writer: Manager, request: Request) -> adapters.Report:
    result = adapters.simulate(parse(adapters.Simulation, await request.body()))
    await writer.audit("deviceSimulation", new_id("sim"), "adapter", "scenario")
    return result


@router.post("/attendance-reader-links", status_code=201)
async def link_reader(writer: Manager, request: Request) -> reader_schemas.LinkOut:
    return await readers.link(writer, parse(reader_schemas.LinkIn, await request.body()))


@router.post("/door-retention")
async def save_door_retention(writer: Manager, request: Request) -> retention.Answer:
    return await retention.set_days(writer, parse(retention.Setting, await request.body()))


DutyWriter = Annotated[Writer, Depends(online_writer("M80", readers.RIGHT), scope="function")]


@router.post("/reader-duties")
async def duty(writer: DutyWriter, request: Request) -> duty_schemas.Summary:
    return await reader_duties.change(writer, parse(duty_schemas.Change, await request.body()))
