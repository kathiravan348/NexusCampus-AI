"""The key that signs an institution's app lives in OpenBao and never leaves it (D216 rule 7, D298).

The stores know an app by a certificate. OpenBao signs, but builds no certificates. So the certificate is filled in here
with the public key, and only its signature comes from OpenBao.
"""

from datetime import UTC, datetime, timedelta
from functools import lru_cache
from hashlib import sha256

from cryptography import x509
from cryptography.hazmat.primitives.asymmetric.rsa import RSAPrivateKey, RSAPublicKey, generate_private_key
from cryptography.hazmat.primitives.hashes import SHA256
from cryptography.hazmat.primitives.serialization import Encoding, load_pem_public_key
from cryptography.x509.oid import NameOID

from nexus.core.vault import Vault, key_name

#: The stores want a certificate that outlives the app.
LIFETIME = timedelta(days=365 * 30)


@lru_cache(maxsize=1)
def stand_in() -> RSAPrivateKey:
    """A key of this process that signs nothing anyone sees: its signature is replaced by the one from OpenBao."""
    return generate_private_key(public_exponent=65537, key_size=4096)


def vault_key(tenant_id: str, key_id: str) -> str:
    return key_name(tenant_id, f"app-{key_id}")


async def make_key(vault: Vault, tenant_id: str, key_id: str, app_name: str) -> tuple[bytes, str]:
    """Makes the key; answers with its certificate (DER) and the certificate's fingerprint."""
    name = vault_key(tenant_id, key_id)
    await vault.create_import_key(name)  # RSA-4096, not exportable
    public = load_pem_public_key((await vault.public_key_pem(name)).encode())
    assert isinstance(public, RSAPublicKey)
    subject = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, app_name)])
    now = datetime.now(UTC).replace(microsecond=0)
    draft = (
        x509.CertificateBuilder()
        .subject_name(subject)
        .issuer_name(subject)
        .public_key(public)
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - timedelta(days=1))
        .not_valid_after(now + LIFETIME)
        .sign(stand_in(), SHA256())
    )
    signature = await vault.rsa_sign(name, draft.tbs_certificate_bytes)
    der = draft.public_bytes(Encoding.DER)
    if len(signature) != len(draft.signature) or not der.endswith(draft.signature):
        raise ValueError("unexpected signature")
    der = der[: -len(signature)] + signature
    x509.load_der_x509_certificate(der).verify_directly_issued_by(x509.load_der_x509_certificate(der))
    return der, sha256(der).hexdigest()
