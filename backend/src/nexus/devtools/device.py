"""`nexus-device …`: puts devices and bus trackers into use (NEX-703, D303). For the operator of the installation.

export DEVICE FOLDER   writes the key and certificate that was made in the app, once, and forgets the key here
tracker add VEHICLE FOLDER   makes the key of a tracker; the place of the bus is kept only while it is on a trip
tracker end VEHICLE          cuts a tracker off
send FOLDER --to ADDRESS     signs the JSON it reads from standard input and sends it, for tests and simple devices
"""

import argparse
import asyncio
import json
import os
import sys
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import httpx2
from cryptography.hazmat.primitives.asymmetric.ec import EllipticCurvePrivateKey
from cryptography.hazmat.primitives.serialization import load_pem_private_key
from sqlalchemy import select, update

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.ids import new_id
from nexus.core.timing import utf8_console
from nexus.core.vault import HttpVault, Vault, key_name
from nexus.modules.m52.models import Vehicle, VehicleTracker
from nexus.modules.m77.pipeline import note, tenant_of, tenant_session
from nexus.modules.m80.certificates import FIELD, YEAR, self_signed
from nexus.modules.m80.messages import PATH, sign
from nexus.modules.m80.models import IotIdentity
from nexus.settings import get_settings


def _write(folder: Path, key: str, certificate: str, fingerprint: str) -> None:
    """A folder for one device. An existing key is never written over."""
    folder.mkdir(parents=True, exist_ok=True)
    with os.fdopen(os.open(folder / "device.key", os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w") as target:
        target.write(key)
    (folder / "device.crt").write_text(certificate, encoding="ascii")
    (folder / "device.json").write_text(json.dumps({"fingerprint": fingerprint, "path": PATH}), encoding="ascii")


async def export(owner_url: str, vault: Vault, device_id: str, folder: Path) -> str:
    tenant = await tenant_of(owner_url, "iot_devices", device_id)
    async with tenant_session(owner_url, tenant) as db:
        live = select(IotIdentity).where(IotIdentity.device_id == device_id, IotIdentity.revoked_at.is_(None))
        row = await db.scalar(live.with_for_update())
        if row is None:
            raise ValueError("this device has no certificate: make one in the app first")
        if row.private_key is None:
            raise ValueError("this key was already handed out: make a new certificate in the app")
        key = await FieldCipher(vault).decrypt(key_name(tenant, "tenant_data"), FIELD, row.private_key)
        _write(folder, key, row.certificate, row.certificate_fingerprint)
        row.private_key = None
        await note(db, tenant, "m80.certificate.handedOut", ("iotDevice", device_id), "certificate")
    return f"{folder}: put these files on the device, then delete them here"


async def add_tracker(owner_url: str, vehicle_id: str, folder: Path) -> str:
    tenant = await tenant_of(owner_url, "vehicles", vehicle_id)
    async with tenant_session(owner_url, tenant) as db:
        vehicle = await db.scalar(select(Vehicle).where(Vehicle.id == vehicle_id).with_for_update())
        if vehicle is None or not vehicle.active:
            raise ValueError("this vehicle is not in use")
        at = datetime.now(UTC).replace(microsecond=0)
        key, certificate, fingerprint = self_signed(vehicle_id, at)
        live = update(VehicleTracker).where(
            VehicleTracker.vehicle_id == vehicle_id,
            VehicleTracker.source == "tracker",
            VehicleTracker.revoked_at.is_(None),
        )
        await db.execute(live.values(revoked_at=at))
        db.add(
            VehicleTracker(
                id=new_id("vtr"),
                tenant_id=tenant,
                vehicle_id=vehicle_id,
                certificate_fingerprint=fingerprint,
                certificate=certificate,
                issued_at=at,
                expires_at=at + YEAR,
            )
        )
        _write(folder, key, certificate, fingerprint)
        await note(db, tenant, "m52.tracker.added", ("vehicle", vehicle_id), "tracker")
    return f"{folder}: put these files on the tracker, then delete them here"


async def end_tracker(owner_url: str, vehicle_id: str) -> str:
    tenant = await tenant_of(owner_url, "vehicles", vehicle_id)
    async with tenant_session(owner_url, tenant) as db:
        live = select(VehicleTracker).where(
            VehicleTracker.vehicle_id == vehicle_id,
            VehicleTracker.source == "tracker",
            VehicleTracker.revoked_at.is_(None),
        )
        row = await db.scalar(live)
        if row is None:
            raise ValueError("this vehicle has no tracker")
        row.revoked_at = datetime.now(UTC)
        await note(db, tenant, "m52.tracker.ended", ("vehicle", vehicle_id), "tracker")
    return f"{vehicle_id}: its tracker is cut off"


def signed(folder: Path, content: dict[str, Any]) -> str:
    key = load_pem_private_key((folder / "device.key").read_bytes(), None)
    if not isinstance(key, EllipticCurvePrivateKey):
        raise ValueError(f"{folder} holds no device key")
    sent_at = datetime.now(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")
    fingerprint = json.loads((folder / "device.json").read_text(encoding="ascii"))["fingerprint"]
    return sign(key, fingerprint, {"sentAt": sent_at, **content})


async def send(folder: Path, to: str, content: dict[str, Any]) -> str:
    async with httpx2.AsyncClient(base_url=to.rstrip("/"), timeout=20) as http:
        answer = await http.post(PATH, json={"message": signed(folder, content)})
    return f"{answer.status_code} {answer.text}"


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="nexus-device", description=__doc__.split("\n", 1)[0])
    commands = parser.add_subparsers(dest="command", required=True)
    one = commands.add_parser("export")
    one.add_argument("device")
    one.add_argument("folder", type=Path)
    tracker = commands.add_parser("tracker").add_subparsers(dest="step", required=True)
    add = tracker.add_parser("add")
    add.add_argument("vehicle")
    add.add_argument("folder", type=Path)
    tracker.add_parser("end").add_argument("vehicle")
    out = commands.add_parser("send")
    out.add_argument("folder", type=Path)
    out.add_argument("--to", required=True)
    return parser


async def _run(args: argparse.Namespace) -> str:
    if args.command == "send":
        return await send(args.folder, args.to, json.load(sys.stdin))
    settings = get_settings()
    url = settings.migrate_database_url.get_secret_value()
    if args.command == "tracker":
        if args.step == "end":
            return await end_tracker(url, args.vehicle)
        return await add_tracker(url, args.vehicle, args.folder)
    async with httpx2.AsyncClient(timeout=20) as http:
        return await export(url, HttpVault(settings, http), args.device, args.folder)


def main() -> None:
    utf8_console()
    try:
        print(asyncio.run(_run(_parser().parse_args()), loop_factory=asyncio.SelectorEventLoop))
    except (ValueError, FileExistsError) as exc:
        sys.exit(str(exc))


if __name__ == "__main__":
    main()
