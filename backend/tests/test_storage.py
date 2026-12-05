import base64
import hashlib
import json
import logging
import re
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from io import BytesIO
from typing import BinaryIO, cast
from urllib.parse import parse_qs, urlsplit

import pytest
from botocore.response import StreamingBody
from botocore.stub import Stubber
from pydantic import SecretStr, ValidationError

from nexus.core.errors import ApiError
from nexus.core.storage import FakeStore, ObjectStat, ObjectStore, S3Store
from nexus.settings import Settings

_TENANT = "ten-storage"
_CONTENT_TYPE = "text/plain"
_TEST_ACCESS_KEY = "unit-storage-access"
_TEST_SIGNER = "unit-storage-signer"


@pytest.fixture
def settings() -> Settings:
    return Settings(
        s3_endpoint_url="http://127.0.0.1:58333",
        s3_region="us-east-1",
        s3_bucket="unit-test-bucket",
        s3_access_key=SecretStr(_TEST_ACCESS_KEY),
        s3_secret_key=SecretStr(_TEST_SIGNER),
        s3_upload_ttl_seconds=900,
        s3_fetch_ttl_seconds=300,
    )


@pytest.fixture(params=[FakeStore, S3Store])
def store(request: pytest.FixtureRequest, settings: Settings) -> ObjectStore:
    factory = cast(type[FakeStore] | type[S3Store], request.param)
    return factory(settings)


def test_key_shape_and_uniqueness(store: ObjectStore) -> None:
    key = store.new_key(_TENANT, "m91")
    assert re.fullmatch(r"t/ten-storage/m91/obj_[0-9A-HJKMNP-TV-Z]{26}", key)
    assert key != store.new_key(_TENANT, "m91")
    with pytest.raises(ApiError):
        store.new_key("../ten-storage", "m91")
    with pytest.raises(ApiError):
        store.new_key(_TENANT, "learner-name.jpg")


def test_object_operations_refuse_out_of_scope_keys(store: ObjectStore) -> None:
    operations: list[Callable[[str, str], object]] = [
        store.stat,
        store.sha256,
        store.delete,
        store.open_read,
        store.promote,
        lambda tenant, key: store.put(tenant, key, BytesIO(b"x"), _CONTENT_TYPE),
        lambda tenant, key: store.presign_upload(tenant, key, _CONTENT_TYPE, 1),
        lambda tenant, key: store.presign_fetch(tenant, key, _CONTENT_TYPE, "download.txt"),
    ]
    own_key = store.new_key(_TENANT, "m91")
    for key in (
        store.new_key("ten-storage-other", "m91"),
        own_key.replace("/m91/", "/../"),
        f"{own_key}/extra",
        own_key.replace("/m91/", "/%2e%2e/"),
    ):
        for operation in operations:
            with pytest.raises(ApiError, match="Object access is forbidden"):
                operation(_TENANT, key)


def test_ttl_and_disposition(store: ObjectStore) -> None:
    key = store.new_key(_TENANT, "m91")
    before = datetime.now(UTC).replace(microsecond=0)
    upload = store.presign_upload(_TENANT, key, _CONTENT_TYPE, 3)
    fetch = store.presign_fetch(_TENANT, key, _CONTENT_TYPE, 'résumé"\\/\r\n.txt')
    after = datetime.now(UTC).replace(microsecond=0)
    assert before + timedelta(seconds=900) <= upload.expires_at <= after + timedelta(seconds=900)
    assert before + timedelta(seconds=300) <= fetch.expires_at <= after + timedelta(seconds=300)
    query = parse_qs(urlsplit(fetch.url).query)
    assert query["response-content-disposition"] == ['attachment; filename="resume_____.txt"']
    assert query["response-content-type"] == [_CONTENT_TYPE]
    with pytest.raises(ValidationError, match="s3_upload_ttl_seconds"):
        Settings(s3_upload_ttl_seconds=901)
    with pytest.raises(ValidationError, match="s3_fetch_ttl_seconds"):
        Settings(s3_fetch_ttl_seconds=301)


def test_fake_round_trip(settings: Settings) -> None:
    store = FakeStore(settings)
    key = store.new_key(_TENANT, "m91")
    data = b"private file"
    assert store.stat(_TENANT, key) is None
    store.put(_TENANT, key, BytesIO(data), _CONTENT_TYPE)
    with store.open_read(_TENANT, key) as stream:
        assert stream.read(3) + stream.read() == data
    assert store.stat(_TENANT, key) == ObjectStat(len(data), _CONTENT_TYPE)
    assert store.sha256(_TENANT, key) == hashlib.sha256(data).hexdigest()
    store.delete(_TENANT, key)
    store.delete(_TENANT, key)
    assert store.stat(_TENANT, key) is None
    with pytest.raises(ApiError, match="The object was not found"):
        store.sha256(_TENANT, key)
    with pytest.raises(ApiError) as exc:
        store.open_read(_TENANT, key)
    assert exc.value.status == 404


def test_s3_streams_reads_and_uploads(settings: Settings, monkeypatch: pytest.MonkeyPatch) -> None:
    store = S3Store(settings)
    key = store.new_key(_TENANT, "m91")
    data = b"private file"
    source = BytesIO(data)
    body = StreamingBody(source, len(data))
    params = {"Bucket": settings.s3_bucket, "Key": key}
    with Stubber(store._client) as stub:
        stub.add_response("get_object", {"Body": body}, params)
        stub.add_client_error("get_object", service_error_code="NoSuchKey", expected_params=params)
        with store.open_read(_TENANT, key) as stream:
            assert source.tell() == 0
            assert stream.read(3) == data[:3]
            assert source.tell() == 3
        assert source.closed
        with pytest.raises(ApiError) as exc:
            store.open_read(_TENANT, key)
        assert exc.value.status == 404
        stub.assert_no_pending_responses()

    uploaded = BytesIO(data)

    def upload(fileobj: BinaryIO, bucket: str, object_key: str, *, ExtraArgs: dict[str, str]) -> None:
        assert fileobj is uploaded and fileobj.read() == data
        assert (bucket, object_key, ExtraArgs) == (settings.s3_bucket, key, {"ContentType": _CONTENT_TYPE})

    monkeypatch.setattr(store._client, "upload_fileobj", upload)
    store.put(_TENANT, key, uploaded, _CONTENT_TYPE)


def test_fake_promotion_preserves_the_snapshot(settings: Settings) -> None:
    store = FakeStore(settings)
    source = store.new_key(_TENANT, "m31")
    with pytest.raises(ApiError, match="The object was not found"):
        store.promote(_TENANT, source)
    store.put(_TENANT, source, _CONTENT_TYPE, b"first")
    final = store.promote(_TENANT, source)
    assert final.startswith(f"t/{_TENANT}/m31/") and final != source
    assert store.promote(_TENANT, source) != final
    store.delete(_TENANT, source)
    store.put(_TENANT, source, "image/png", b"later")
    assert store.stat(_TENANT, final) == ObjectStat(5, _CONTENT_TYPE)
    assert store.sha256(_TENANT, final) == hashlib.sha256(b"first").hexdigest()


def test_s3_promotion_uses_a_server_side_copy(settings: Settings, monkeypatch: pytest.MonkeyPatch) -> None:
    store = S3Store(settings)
    source, final = store.new_key(_TENANT, "m91"), store.new_key(_TENANT, "m91")
    monkeypatch.setattr(store, "new_key", lambda tenant, module: final)
    params = {
        "Bucket": settings.s3_bucket,
        "Key": final,
        "CopySource": {"Bucket": settings.s3_bucket, "Key": source},
    }
    with Stubber(store._client) as stub:
        stub.add_response("copy_object", {}, params)
        stub.add_client_error("copy_object", service_error_code="NoSuchKey", expected_params=params)
        assert store.promote(_TENANT, source) == final
        with pytest.raises(ApiError, match="The object was not found"):
            store.promote(_TENANT, source)
        stub.assert_no_pending_responses()


def test_sigv4_policy_and_no_sensitive_signing_logs(settings: Settings, caplog: pytest.LogCaptureFixture) -> None:
    with caplog.at_level(logging.DEBUG):
        store = S3Store(settings)
        key = store.new_key(_TENANT, "m91")
        upload = store.presign_upload(_TENANT, key, _CONTENT_TYPE, 3)
        fetch = store.presign_fetch(_TENANT, key, _CONTENT_TYPE, "download.txt")

    policy = json.loads(base64.b64decode(upload.fields["policy"]))
    assert {"bucket": settings.s3_bucket} in policy["conditions"]
    assert {"key": key} in policy["conditions"]
    assert {"Content-Type": _CONTENT_TYPE} in policy["conditions"]
    assert ["content-length-range", 3, 3] in policy["conditions"]
    query = parse_qs(urlsplit(fetch.url).query)
    assert urlsplit(fetch.url).path == f"/{settings.s3_bucket}/{key}"
    assert query["X-Amz-Algorithm"] == ["AWS4-HMAC-SHA256"]
    assert query["X-Amz-Expires"] == ["300"]
    sensitive_values = (
        key,
        settings.s3_endpoint_url,
        _TEST_ACCESS_KEY,
        _TEST_SIGNER,
        upload.fields["policy"],
        upload.fields["x-amz-signature"],
        query["X-Amz-Signature"][0],
    )
    assert all(value not in caplog.text for value in sensitive_values)


@pytest.mark.parametrize("public_url", ["", "http://127.0.0.1:8088", "https://campus.example.org"])
def test_s3_signs_browser_links_separately_from_server_calls(settings: Settings, public_url: str) -> None:
    settings.s3_endpoint_url = "http://storage:8333"
    settings.s3_public_url = public_url
    store = S3Store(settings)
    key = store.new_key(_TENANT, "m91")
    bucket = {"Bucket": settings.s3_bucket}
    with Stubber(store._client) as stub:
        stub.add_response("head_bucket", {}, bucket)
        stub.add_response("head_object", {"ContentLength": 3, "ContentType": _CONTENT_TYPE}, {**bucket, "Key": key})
        store.ensure_bucket()
        assert store.stat(_TENANT, key) == ObjectStat(3, _CONTENT_TYPE)
        stub.assert_no_pending_responses()
    assert store._client.meta.endpoint_url == settings.s3_endpoint_url

    origin = public_url or settings.s3_endpoint_url
    upload = store.presign_upload(_TENANT, key, _CONTENT_TYPE, 3)
    fetch = store.presign_fetch(_TENANT, key, _CONTENT_TYPE, "download.txt")
    upload_path = f"/{settings.s3_bucket}/" if public_url else f"/{settings.s3_bucket}"
    assert upload.url == f"{origin}{upload_path}"
    assert fetch.url.split("?", 1)[0] == f"{origin}/{settings.s3_bucket}/{key}"
