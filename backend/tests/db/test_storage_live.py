"""Round trip against the local Compose SeaweedFS S3 gateway."""

import hashlib
import logging
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import boto3
import botocore.auth
import httpx2
import pytest
from botocore.config import Config

from nexus.core.storage import ObjectStat, S3Store
from nexus.settings import get_settings

_TENANT = "ten-storage-live"
_TYPE = "text/plain"


def test_private_storage_round_trip(monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture) -> None:
    # The test client sees the bearer URLs by design. Keep its diagnostics out of test logs too.
    for name in ("httpx", "httpx2", "httpcore", "httpcore2"):
        caplog.set_level(logging.CRITICAL + 1, logger=name)

    settings = get_settings().model_copy(update={"s3_bucket": f"nexus-test-{uuid4().hex}"})
    store = S3Store(settings)
    cleanup = boto3.session.Session().client(
        "s3",
        endpoint_url=settings.s3_endpoint_url,
        region_name=settings.s3_region,
        aws_access_key_id=settings.s3_access_key.get_secret_value(),
        aws_secret_access_key=settings.s3_secret_key.get_secret_value(),
        config=Config(signature_version="s3v4", s3={"addressing_style": "path"}),
    )
    data = b"private test file\n" * 10_000
    key = store.new_key(_TENANT, "m91")
    store.ensure_bucket()
    try:
        store.ensure_bucket()
        assert store.stat(_TENANT, key) is None
        upload = store.presign_upload(_TENANT, key, _TYPE, len(data))
        with httpx2.Client(timeout=10.0, trust_env=False) as http:
            wrong_size = http.post(upload.url, data=upload.fields, files={"file": ("file.txt", data[:-1], _TYPE)})
            assert 400 <= wrong_size.status_code < 500
            wrong_type = http.post(
                upload.url,
                data={**upload.fields, "Content-Type": "application/octet-stream"},
                files={"file": ("file.txt", data, "application/octet-stream")},
            )
            assert 400 <= wrong_type.status_code < 500
            assert store.stat(_TENANT, key) is None

            uploaded = http.post(upload.url, data=upload.fields, files={"file": ("file.txt", data, _TYPE)})
            assert 200 <= uploaded.status_code < 300
            assert store.stat(_TENANT, key) == ObjectStat(len(data), _TYPE)
            assert store.sha256(_TENANT, key) == hashlib.sha256(data).hexdigest()

            fetch = store.presign_fetch(_TENANT, key, _TYPE, "résumé.txt")
            downloaded = http.get(fetch.url)
            assert downloaded.status_code == 200
            assert downloaded.content == data
            assert downloaded.headers["content-disposition"] == 'attachment; filename="resume.txt"'
            anonymous = http.get(fetch.url.split("?", 1)[0])
            assert anonymous.status_code == 403

            past = datetime.now(UTC) - timedelta(hours=1)
            with monkeypatch.context() as patch:
                patch.setattr(botocore.auth, "get_current_datetime", lambda: past)
                expired_fetch = store.presign_fetch(_TENANT, key, _TYPE, "file.txt")
            assert http.get(expired_fetch.url).status_code == 403

        store.delete(_TENANT, key)
        assert store.stat(_TENANT, key) is None
    finally:
        store.delete(_TENANT, key)
        cleanup.delete_bucket(Bucket=settings.s3_bucket)
        cleanup.close()
