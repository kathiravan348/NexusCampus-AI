"""Signs an Android app bundle the way the Java tools do (JAR signature), with a key that stays in OpenBao (D299).

The bundle gets a list of the digests of its files, a second list that covers the first, and a signature of the second.
"""

import base64
import re
import zipfile
from hashlib import sha256
from pathlib import Path

from cryptography import x509
from cryptography.hazmat.primitives.asymmetric.padding import PKCS1v15
from cryptography.hazmat.primitives.asymmetric.rsa import RSAPublicKey
from cryptography.hazmat.primitives.hashes import SHA256
from cryptography.hazmat.primitives.serialization import Encoding, pkcs7

from nexus.core.vault import Vault
from nexus.modules.m77.signing import stand_in

MAX_BYTES = 500 * 1024 * 1024
MAX_FILES = 20_000
_OLD = re.compile(r"META-INF/(MANIFEST\.MF|[^/]+\.(SF|RSA|DSA|EC)|SIG-[^/]*)", re.IGNORECASE)
_HEAD = "Manifest-Version: 1.0\r\nCreated-By: NexusCampus\r\n\r\n"


def _digest(data: bytes) -> str:
    return base64.b64encode(sha256(data).digest()).decode()


def _line(name: str, value: str) -> str:
    """One header; the format allows 72 bytes a line, and a line that goes on starts with a space."""
    rest = f"{name}: {value}".encode()
    parts: list[str] = []
    while rest:
        size = 70 if not parts else 69
        while size < len(rest) and rest[size] & 0xC0 == 0x80:  # not inside a character
            size -= 1
        parts.append(rest[:size].decode())
        rest = rest[size:]
    return "\r\n ".join(parts) + "\r\n"


def _section(name: str, digest: str) -> str:
    return _line("Name", name) + _line("SHA-256-Digest", digest) + "\r\n"


async def _signature(vault: Vault, key: str, certificate: x509.Certificate, listed: bytes) -> bytes:
    """The signature block. It is built with a stand-in key, and that signature is then replaced by OpenBao's."""
    block = (
        pkcs7.PKCS7SignatureBuilder()
        .set_data(listed)
        .add_signer(certificate, stand_in(), SHA256())
        .sign(
            Encoding.DER,
            [pkcs7.PKCS7Options.DetachedSignature, pkcs7.PKCS7Options.NoAttributes, pkcs7.PKCS7Options.Binary],
        )
    )
    old = stand_in().sign(listed, PKCS1v15(), SHA256())
    real = await vault.rsa_sign(key, listed)
    public = certificate.public_key()
    assert isinstance(public, RSAPublicKey)
    public.verify(real, listed, PKCS1v15(), SHA256())
    if block.count(old) != 1 or len(old) != len(real):
        raise ValueError("unexpected signature block")
    return block.replace(old, real)


async def sign_bundle(source: Path, target: Path, vault: Vault, key: str, certificate_der: bytes) -> None:
    """Writes `source` with a signature to `target`; an older signature is left out."""
    manifest = [_HEAD]
    with zipfile.ZipFile(source) as old, zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as new:
        entries = [entry for entry in old.infolist() if not entry.is_dir() and not _OLD.fullmatch(entry.filename)]
        names = {entry.filename for entry in entries}
        if "BundleConfig.pb" not in names or "base/manifest/AndroidManifest.xml" not in names:
            raise ValueError("this file is not an Android app bundle")
        if len(names) != len(entries) or len(entries) > MAX_FILES or sum(e.file_size for e in entries) > MAX_BYTES:
            raise ValueError("the app bundle is too large or names a file twice")
        manifest += [_section(entry.filename, _digest(old.read(entry))) for entry in entries]
        whole = "".join(manifest).encode()
        listed = (
            "Signature-Version: 1.0\r\nCreated-By: NexusCampus\r\n"
            + _line("SHA-256-Digest-Manifest", _digest(whole))
            + "\r\n"
            + "".join(
                _section(entry.filename, _digest(section.encode()))
                for entry, section in zip(entries, manifest[1:], strict=True)
            )
        ).encode()
        certificate = x509.load_der_x509_certificate(certificate_der)
        new.writestr("META-INF/MANIFEST.MF", whole)
        new.writestr("META-INF/NEXUS.SF", listed)
        new.writestr("META-INF/NEXUS.RSA", await _signature(vault, key, certificate, listed))
        for entry in entries:
            new.writestr(entry, old.read(entry))
