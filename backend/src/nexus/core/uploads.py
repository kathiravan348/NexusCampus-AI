"""Check a finished signed upload and move it to its private key (D126)."""

import hashlib
from io import BytesIO
from typing import NamedTuple

from nexus.core.errors import ApiError
from nexus.core.storage import ObjectStore


class Expected(NamedTuple):
    """What the client declared before it received the upload form."""

    content_type: str
    size_bytes: int
    sha256: str


class UploadMissing(Exception):
    """Nothing was uploaded yet."""


def accept(store: ObjectStore, tenant_id: str, source: str, final: str, expected: Expected) -> list[str]:
    """Return the fields that do not match; an empty list means the object now sits at `final`.

    The verified bytes are copied to a key that the upload form never showed, so a later upload with the same form
    cannot change what was checked. A wrong object is deleted.
    """
    stat = store.stat(tenant_id, source)
    if stat is None:
        # An earlier attempt may have copied the object before its database transaction failed.
        kept = store.stat(tenant_id, final)
        if (
            kept is not None
            and (kept.content_type, kept.size_bytes) == (expected.content_type, expected.size_bytes)
            and store.sha256(tenant_id, final) == expected.sha256
        ):
            return []
        raise UploadMissing
    try:
        with store.open_read(tenant_id, source) as stream:
            content = stream.read(expected.size_bytes + 1)
    except ApiError as exc:
        if exc.status == 404:
            raise UploadMissing from None
        raise
    wrong = []
    if stat.size_bytes != expected.size_bytes or len(content) != expected.size_bytes:
        wrong.append("sizeBytes")
    if stat.content_type != expected.content_type:
        wrong.append("contentType")
    if hashlib.sha256(content).hexdigest() != expected.sha256:
        wrong.append("sha256")
    if not wrong:
        store.put(tenant_id, final, BytesIO(content), expected.content_type)
    store.delete(tenant_id, source)
    return wrong
