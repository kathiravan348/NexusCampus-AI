"""A device's key and certificate (D277, D302). The key is sealed with the tenant's key in OpenBao until it is put on
the device; the certificate is signed by the key itself and recognised by its fingerprint."""

from datetime import datetime, timedelta
from hashlib import sha256

from cryptography import x509
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.hashes import SHA256
from cryptography.hazmat.primitives.serialization import Encoding, NoEncryption, PrivateFormat
from cryptography.x509.oid import NameOID

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.ids import new_id
from nexus.core.vault import key_name
from nexus.modules.m80.models import IotDevice, IotIdentity

YEAR = timedelta(days=365)
FIELD = "m80.device.key"


def self_signed(name: str, at: datetime) -> tuple[str, str, str]:
    """Key and certificate (PEM) of something with this id, for a year, and the certificate's fingerprint."""
    key = ec.generate_private_key(ec.SECP256R1())
    subject = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, name[:64])])
    certificate = (
        x509.CertificateBuilder()
        .subject_name(subject)
        .issuer_name(subject)
        .public_key(key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(at)
        .not_valid_after(at + YEAR)
        .sign(key, SHA256())
    )
    return (
        key.private_bytes(Encoding.PEM, PrivateFormat.PKCS8, NoEncryption()).decode(),
        certificate.public_bytes(Encoding.PEM).decode(),
        sha256(certificate.public_bytes(Encoding.DER)).hexdigest(),
    )


async def new_identity(cipher: FieldCipher, device: IotDevice, at: datetime) -> IotIdentity:
    key, certificate, fingerprint = self_signed(device.id, at)
    return IotIdentity(
        id=new_id("ioc"),
        tenant_id=device.tenant_id,
        device_id=device.id,
        certificate_fingerprint=fingerprint,
        certificate=certificate,
        private_key=await cipher.encrypt(key_name(device.tenant_id, "tenant_data"), FIELD, key),
        issued_at=at,
        expires_at=at + YEAR,
    )
