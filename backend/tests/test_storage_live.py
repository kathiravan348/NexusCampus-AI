"""Promotion against the dev S3-compatible store."""

import hashlib
from io import BytesIO

from urllib3 import PoolManager

from nexus.core.storage import ObjectStat, S3Store
from nexus.settings import Settings


def test_live_streamed_put_and_read() -> None:
    store = S3Store(Settings())
    store.ensure_bucket()
    tenant = "ten-storage-live"
    key = store.new_key(tenant, "m91")
    data = b"streamed archive contents"
    try:
        store.put(tenant, key, BytesIO(data), "application/zip")
        assert store.stat(tenant, key) == ObjectStat(len(data), "application/zip")
        with store.open_read(tenant, key) as body:
            assert body.read(4) + body.read() == data
    finally:
        store.delete(tenant, key)


def test_live_promotion_keeps_verified_bytes_when_upload_is_reused() -> None:
    store = S3Store(Settings())
    store.ensure_bucket()
    tenant = "ten-storage-live"
    source = store.new_key(tenant, "m91")
    content_type = "application/pdf"
    original, replacement = b"original", b"replaced"
    upload = store.presign_upload(tenant, source, content_type, len(original))
    final = None
    try:
        with PoolManager() as client:
            for data in (original, replacement):
                response = client.request(
                    "POST", upload.url, fields={**upload.fields, "file": ("test.pdf", data, content_type)}
                )
                assert response.status in (200, 201, 204)
                if final is None:
                    final = store.promote(tenant, source)
                    assert final != source and final.startswith(f"t/{tenant}/m91/")
                    store.delete(tenant, source)
            assert final is not None
            assert store.stat(tenant, final) == ObjectStat(len(original), content_type)
            assert store.sha256(tenant, final) == hashlib.sha256(original).hexdigest()
            fetch = store.presign_fetch(tenant, final, content_type, "test.pdf")
            response = client.request("GET", fetch.url)
            assert response.status == 200 and response.data == original
    finally:
        store.delete(tenant, source)
        if final is not None:
            store.delete(tenant, final)
