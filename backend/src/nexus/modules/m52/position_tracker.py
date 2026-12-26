"""Register a public certificate only. Never issue or export a private key via the web app."""

from datetime import datetime, timedelta
from hashlib import sha256

from cryptography import x509
from cryptography.exceptions import InvalidSignature, UnsupportedAlgorithm
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.serialization import Encoding
from sqlalchemy import select, text

from nexus.core.ids import new_id
from nexus.modules.m52.position_models import VehicleTracker
from nexus.modules.m52.position_schemas import Registration
from nexus.modules.m52.writes import Writer
from nexus.modules.online import conflict, invalid_field


async def register(writer: Writer, data: Registration, now: datetime) -> None:
    db = writer.auth.ctx.db
    live = await db.scalar(
        select(VehicleTracker)
        .where(
            VehicleTracker.vehicle_id == data.vehicle_id,
            VehicleTracker.source == data.source,
            VehicleTracker.revoked_at.is_(None),
        )
        .with_for_update()
    )
    if data.certificate is None:
        if not live:
            raise conflict()
        live.revoked_at = now
        await writer.audit("vehicleTracker", live.id, "revokedAt")
        return
    if live and live.expires_at > now:
        raise conflict()
    try:
        raw = data.certificate.replace("\r\n", "\n").strip().encode("ascii")
        cert = x509.load_pem_x509_certificate(raw)
        key = cert.public_key()
        if not isinstance(key, ec.EllipticCurvePublicKey) or not isinstance(key.curve, ec.SECP256R1):
            raise ValueError
        if (
            raw != cert.public_bytes(Encoding.PEM).strip()
            or not cert.not_valid_before_utc <= now < cert.not_valid_after_utc
        ):
            raise ValueError
        if cert.not_valid_after_utc > now + timedelta(days=400):
            raise ValueError
        cert.verify_directly_issued_by(cert)
    except (ValueError, TypeError, InvalidSignature, UnsupportedAlgorithm):
        raise invalid_field("certificate") from None
    fingerprint = sha256(cert.public_bytes(Encoding.DER)).hexdigest()
    if await db.scalar(text("SELECT 1 FROM nexus_device_of(:fp)"), {"fp": fingerprint}):
        raise conflict()
    if live:  # its certificate has run out: end it first, one live certificate per source
        live.revoked_at = now
        await db.flush()
        await writer.audit("vehicleTracker", live.id, "revokedAt")
    row = VehicleTracker(
        id=new_id("vtr"),
        tenant_id=writer.tenant_id,
        vehicle_id=data.vehicle_id,
        source=data.source,
        certificate=cert.public_bytes(Encoding.PEM).decode("ascii"),
        certificate_fingerprint=fingerprint,
        issued_at=now,
        expires_at=cert.not_valid_after_utc,
    )
    db.add(row)
    await writer.audit("vehicleTracker", row.id, "vehicleId", "source", "certificate")
