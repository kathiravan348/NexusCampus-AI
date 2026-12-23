"""Extension packages (M76, D295): what a package may hold, and its Ed25519 signature.

A package is a ZIP: `manifest.json` and the files of a small web page under `app/`, with `app/index.html`. It is signed
with the platform key in OpenBao. A cell trusts the public keys in its settings and checks the signature each time
it loads a package, so a package that was changed in the database does not run.
"""

import base64
import hashlib
import io
import re
import zipfile
import zlib
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Annotated, Literal

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
from pydantic import BeforeValidator, Field, ValidationError, model_validator

from nexus.core.permissions import CLIENT_CODES
from nexus.core.vault import Vault
from nexus.licensing.licence import key_id
from nexus.modules.m60.write_router import WriteInput, _trimmed

MAX_PACKAGE = 5_000_000
MAX_UNPACKED = 20_000_000
MAX_FILES = 200
TYPES = {
    "css": "text/css; charset=utf-8",
    "gif": "image/gif",
    "html": "text/html; charset=utf-8",
    "jpg": "image/jpeg",
    "js": "text/javascript; charset=utf-8",
    "json": "application/json",
    "png": "image/png",
    "svg": "image/svg+xml",
    "webp": "image/webp",
    "woff2": "font/woff2",
}
_PATH = re.compile(r"app/([A-Za-z0-9_-]+/){0,6}[A-Za-z0-9_-][A-Za-z0-9._-]{0,100}\.(" + "|".join(TYPES) + ")")
_SEMVER = r"^[0-9]{1,6}\.[0-9]{1,6}\.[0-9]{1,6}$"
#: Served by the platform itself, so a package cannot bring its own.
RESERVED = "app/nexus.js"


class BadPackage(ValueError):
    pass


class DeclaredRight(WriteInput):
    permission: str
    reason: Annotated[str, BeforeValidator(_trimmed(300))]


class Manifest(WriteInput):
    slug: Annotated[str, Field(pattern=r"^[a-z][a-z0-9-]{2,63}$")]
    #: Themes and language packs have no effect in the screens yet, so they cannot be published.
    kind: Literal["module"]
    name: Annotated[str, BeforeValidator(_trimmed(200))]
    publisher: Annotated[str, BeforeValidator(_trimmed(200))]
    summary: Annotated[str, BeforeValidator(_trimmed(500))]
    version: Annotated[str, Field(pattern=_SEMVER)]
    min_platform_version: Annotated[str, Field(pattern=_SEMVER)]
    permissions: Annotated[list[DeclaredRight], Field(max_length=50)]
    api_scopes: Annotated[list[str], Field(max_length=50)]

    @model_validator(mode="after")
    def _rights(self) -> "Manifest":
        declared = [item.permission for item in self.permissions]
        if len(set(declared)) != len(declared) or len(set(self.api_scopes)) != len(self.api_scopes):
            raise ValueError("a right is named twice")
        if not set(declared) <= CLIENT_CODES:
            raise ValueError("a right is unknown or may never be given to outside code")
        if not set(self.api_scopes) <= set(declared):
            raise ValueError("an API scope needs its right among the permissions")
        return self


@dataclass(frozen=True)
class Package:
    manifest: Manifest
    files: Mapping[str, bytes]
    sha256: str


def open_package(content: bytes) -> Package:
    """Reads a package with every limit checked; the reasons are for its maker."""
    if len(content) > MAX_PACKAGE:
        raise BadPackage("the package is larger than 5 MB")
    files: dict[str, bytes] = {}
    try:
        with zipfile.ZipFile(io.BytesIO(content)) as archive:
            entries = [item for item in archive.infolist() if not item.is_dir()]
            if len(entries) > MAX_FILES:
                raise BadPackage(f"the package holds more than {MAX_FILES} files")
            room = MAX_UNPACKED
            for item in entries:
                name = item.filename
                if name in files or name == RESERVED or not (name == "manifest.json" or _PATH.fullmatch(name)):
                    raise BadPackage(f"file not allowed: {name[:120]!r}")
                with archive.open(item) as source:
                    data = source.read(room + 1)  # never more than is left, whatever the header says
                room -= len(data)
                if room < 0:
                    raise BadPackage("the unpacked files are larger than 20 MB")
                files[name] = data
    except (zipfile.BadZipFile, NotImplementedError, RuntimeError, OSError, zlib.error) as exc:
        raise BadPackage("the file is not a readable ZIP package") from exc
    if "manifest.json" not in files or "app/index.html" not in files:
        raise BadPackage("manifest.json and app/index.html are needed")
    try:
        manifest = Manifest.model_validate_json(files.pop("manifest.json"))
    except ValidationError as exc:
        found = "; ".join(f"{'.'.join(map(str, item['loc']))}: {item['msg']}" for item in exc.errors())
        raise BadPackage(f"manifest.json: {found}") from exc
    return Package(manifest, files, hashlib.sha256(content).hexdigest())


def signed_message(slug: str, version: str, sha256: str) -> bytes:
    """The signature covers the name and version too, so a signed package cannot be passed off as another one."""
    return f"nexus-extension/1\n{slug}\n{version}\n{sha256}".encode()


async def sign_package(vault: Vault, key_name: str, package: Package) -> dict[str, str]:
    await vault.create_signing_key(key_name)
    message = signed_message(package.manifest.slug, package.manifest.version, package.sha256)
    _, version, value = (await vault.sign(key_name, message)).split(":", 2)
    return {"algorithm": "ed25519", "keyId": key_id(key_name, int(version[1:])), "value": value}


def signature_valid(
    signature: Mapping[str, str], trusted: Mapping[str, bytes], slug: str, version: str, sha256: str
) -> bool:
    key = trusted.get(signature.get("keyId", ""))
    if key is None or signature.get("algorithm") != "ed25519":
        return False
    try:
        value = base64.b64decode(signature["value"], validate=True)
        Ed25519PublicKey.from_public_bytes(key).verify(value, signed_message(slug, version, sha256))
    except (InvalidSignature, ValueError, KeyError):
        return False
    return True
