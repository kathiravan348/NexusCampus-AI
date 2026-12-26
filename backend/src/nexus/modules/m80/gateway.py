"""Where devices send their messages (M80, D303). A device has no session: its signature is its sign-in.

Provider-neutral: a vendor's box, a reader behind a campus server and our own `nexus-device` all send the same signed
message. An adapter for one vendor only has to translate into it.
"""

from dataclasses import dataclass
from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Request
from pydantic import Field
from sqlalchemy import select, text

from nexus.core import db
from nexus.core.entitlements import ensure_module_enabled
from nexus.core.errors import ApiError
from nexus.core.request_context import app_settings
from nexus.core.schemas import Contract
from nexus.core.tenancy import TenantContext, tenant_transaction
from nexus.modules.m12.ratelimit import Limited, Window
from nexus.modules.m52.models import Vehicle, VehicleTracker
from nexus.modules.m60.write_router import WriteInput
from nexus.modules.m75.tokens import limiter_of, refused
from nexus.modules.m78.pages import now
from nexus.modules.m80 import intake, readers
from nexus.modules.m80.intake import Refused
from nexus.modules.m80.messages import MAX_MESSAGE, PATH, Message, fingerprint_of, opened, still_good
from nexus.modules.m80.models import IotDevice, IotIdentity
from nexus.modules.m80.reader_schemas import AttendanceBatch
from nexus.modules.online import conflict, parse

router = APIRouter(tags=["m80"], include_in_schema=False)
#: Enough for a busy gate and a bus that reports every ten seconds.
PER_MINUTE = 120


class Signed(WriteInput):
    message: Annotated[str, Field(min_length=20, max_length=MAX_MESSAGE)]


class Receipt(Contract):
    """Everything else was taken in. What is refused must not be sent again."""

    received_at: datetime
    refused: list[Refused]


@dataclass(frozen=True)
class Sender:
    tenant_id: str
    device_id: str | None
    vehicle_id: str | None
    certificate: str
    ends_at: datetime
    withdrawn: bool


def _unknown() -> ApiError:
    return ApiError(401, "unauthorized", "This device is not known here.")


async def _sender(fingerprint: str) -> Sender:
    async with db.sessionmaker()() as session, session.begin():
        found = await session.execute(text("SELECT * FROM nexus_device_of(:f)"), {"f": fingerprint})
        row = found.one_or_none()
    if row is None:
        raise _unknown()
    return Sender(row.tenant_id, row.device_id, row.vehicle_id, row.certificate, row.ends_at, row.withdrawn)


async def _count(request: Request, sender: Sender) -> None:
    try:
        name = sender.device_id or sender.vehicle_id or ""
        await limiter_of(request).hit((Window("client", PER_MINUTE, 60),), f"device-{name}", sender.tenant_id)
    except Limited as exc:
        raise refused(min(exc.retry_after, 60)) from None


@router.post(PATH)
async def receive(request: Request) -> Receipt:
    try:
        token = parse(Signed, await request.body()).message
    except ApiError:
        raise _unknown() from None  # without a signature there is nobody to explain it to
    fingerprint = fingerprint_of(token)
    if fingerprint is None:
        raise _unknown()
    sender = await _sender(fingerprint)
    content = opened(token, sender.certificate)
    if content is None:
        raise _unknown()
    await _count(request, sender)
    message: Message | AttendanceBatch
    try:
        message = parse(Message, content)
    except ApiError as invalid:
        try:
            message = parse(AttendanceBatch, content)
        except ApiError:
            raise invalid from None
    at = now()
    if not still_good(message.sent_at, sender.ends_at, sender.withdrawn, at):
        raise ApiError(403, "forbidden", "This device's certificate has ended.")
    tenant = TenantContext(sender.tenant_id)
    async with tenant_transaction(db.sessionmaker(), tenant, app_settings(request), write=True) as session:
        module = "M80" if sender.device_id else "M52"
        await ensure_module_enabled(session, sender.tenant_id, module)
        device = None
        if sender.device_id:
            device = await session.scalar(select(IotDevice).where(IotDevice.id == sender.device_id).with_for_update())
            # Serialize with withdrawal. Timestamp equality alone cannot establish rotation.
            identity = await session.scalar(
                select(IotIdentity)
                .where(IotIdentity.certificate_fingerprint == fingerprint, IotIdentity.device_id == sender.device_id)
                .with_for_update(read=True)
            )
            if identity is None or (
                identity.revoked_at is not None
                and (not identity.rotated or not still_good(message.sent_at, identity.revoked_at, False, now()))
            ):
                raise ApiError(403, "forbidden", "This device's certificate has ended.")
        if isinstance(message, AttendanceBatch):
            if sender.device_id is None:
                raise conflict()
            if not device or not await readers.dedicated(session, device.id):
                raise ApiError(422, "invalid_request", "Dedicated attendance reader required.")
            return Receipt(received_at=at, refused=await readers.accept(session, device, message, at))
        if sender.device_id is None:
            vehicle = await session.scalar(select(Vehicle).where(Vehicle.id == sender.vehicle_id).with_for_update())
            if vehicle is None or not vehicle.active or message.readings or message.events:
                raise conflict()
            tracker = await session.scalar(
                select(VehicleTracker)
                .where(VehicleTracker.certificate_fingerprint == fingerprint, VehicleTracker.vehicle_id == vehicle.id)
                .with_for_update(read=True)
            )
            if not tracker or tracker.revoked_at or message.sent_at < tracker.issued_at:
                raise ApiError(403, "forbidden", "Tracker is not active.")
            return Receipt(
                received_at=at, refused=await intake.positions(session, vehicle, message.positions, at, tracker.source)
            )
        if device is None or device.status not in ("active", "faulty") or message.positions:
            raise conflict()  # a device on a wall has no place to tell
        if message.events and await readers.dedicated(session, device.id):
            raise conflict()
        bad = await intake.readings(session, device, message.readings, at)
        bad += await intake.events(session, device, message.events, at)
        if message.state and intake.in_time(message.sent_at, at) and at - message.sent_at < intake.AHEAD:
            state = "faulty" if message.state == "faulty" else "active"
            if device.status != state:
                device.status = state
        return Receipt(received_at=at, refused=bad)
