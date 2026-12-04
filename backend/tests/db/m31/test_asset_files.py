"""M31 file visibility, signed SeaweedFS round trip and failed verification (NEX-328)."""

import hashlib
import json
import logging
from collections.abc import Iterator
from contextlib import closing
from http.client import HTTPConnection, HTTPSConnection
from typing import Any, cast
from urllib.parse import parse_qs, urlsplit

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from nexus.core.storage import FakeStore, S3Store
from nexus.modules.m31 import files
from tests.db.auth_fixtures import sign_in
from tests.db.m31.test_content import API, ASSET_KEYS, LEARNER, TEACHER, csrf, ids
from tests.db.m31.test_content import content as content
from tests.fake_keycloak import FakeKeycloak

TENANT = "ten-ls"
FILE_NAME = "nex-328-diagram.svg"
CONTENT_TYPE = "image/svg+xml"
BYTES = b"<svg></svg>"
UPLOADS = API + "content-assets/uploads"
ASSETS = API + "content-assets"
ITEMS = API + "content-items"
UPLOAD_INPUT = {
    "kind": "image",
    "fileName": FILE_NAME,
    "contentType": CONTENT_TYPE,
    "sizeBytes": len(BYTES),
    "sha256": hashlib.sha256(BYTES).hexdigest(),
}


@pytest.fixture
def asset_db(content: Engine) -> Iterator[Engine]:
    yield content
    with content.begin() as conn:
        conn.execute(
            text(
                "DELETE FROM idempotency_keys WHERE response->>'contentAssetId' IN "
                "(SELECT id FROM content_assets WHERE file_name = :name)"
            ),
            {"name": FILE_NAME},
        )
        conn.execute(text("DELETE FROM content_assets WHERE file_name = :name"), {"name": FILE_NAME})


@pytest.fixture
def fake_store(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> FakeStore:
    store = FakeStore(cast(FastAPI, client.app).state.settings)
    monkeypatch.setattr(files, "S3Store", lambda _settings: store)
    return store


def _request_upload(client: TestClient, key: str) -> dict[str, Any]:
    res = client.post(UPLOADS, json=UPLOAD_INPUT, headers=csrf(client, key))
    assert res.status_code == 201, res.text
    return cast(dict[str, Any], res.json())


def _assert_no_keys(res: Any) -> None:
    assert all(value not in res.text for value in ('"storageKey"', '"storage_key"', '"key"', "/m31/obj_"))


def _assert_field(res: Any, path: str) -> None:
    assert res.status_code == 422
    assert res.json()["error"]["details"][0]["path"] == path
    _assert_no_keys(res)


def _storage_request(
    url: str, method: str, body: bytes | None = None, *, multipart: str | None = None
) -> tuple[int, bytes, str | None]:
    parsed = urlsplit(url)
    connection_type = HTTPSConnection if parsed.scheme == "https" else HTTPConnection
    headers = {"Content-Type": multipart} if multipart else {}
    with closing(connection_type(parsed.netloc, timeout=10)) as conn:
        conn.request(method, parsed.path + ("?" + parsed.query if parsed.query else ""), body, headers)
        response = conn.getresponse()
        return response.status, response.read(), response.getheader("Content-Disposition")


def _post_bytes(form: dict[str, Any], data: bytes) -> None:
    boundary = "test-asset-upload-boundary"
    parts = [
        f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n{value}\r\n'.encode()
        for name, value in form["fields"].items()
    ]
    parts.append(
        f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="upload.svg"\r\n'
        f"Content-Type: {CONTENT_TYPE}\r\n\r\n".encode()
    )
    parts.extend((data, f"\r\n--{boundary}--\r\n".encode()))
    status, _, _ = _storage_request(
        form["url"], "POST", b"".join(parts), multipart=f"multipart/form-data; boundary={boundary}"
    )
    assert status == 204


def _lesson(asset_id: str) -> dict[str, Any]:
    return {
        "title": "Asset lesson",
        "language": "en-IN",
        "outcomeIds": [],
        "blocks": [{"type": "image", "assetId": asset_id, "altText": "Diagram"}],
    }


def test_signed_asset_round_trip(
    client: TestClient, kc: FakeKeycloak, asset_db: Engine, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.INFO)
    sign_in(client, kc)
    store = S3Store(cast(FastAPI, client.app).state.settings)
    store.ensure_bucket()
    first = _request_upload(client, "m31-asset-upload")
    asset_id, form = first["contentAssetId"], first["upload"]
    base = f"{ASSETS}/{asset_id}"
    source, promoted = form["fields"]["key"], None
    assert set(first) == {"contentAssetId", "upload"} and set(form) == {"url", "fields", "expiresAt"}
    assert source.startswith(f"t/{TENANT}/m31/")
    try:
        replay = client.post(UPLOADS, json=UPLOAD_INPUT, headers=csrf(client, "m31-asset-upload"))
        assert replay.status_code == 201 and replay.headers["Idempotent-Replay"] == "true"
        assert replay.json() == first

        assert asset_id not in ids(client.get(ASSETS))
        assert client.get(base + "/file").status_code == 404
        _assert_field(client.post(ITEMS, json=_lesson(asset_id), headers=csrf(client)), "blocks.0.assetId")
        _assert_field(
            client.put(f"{ITEMS}/m31-draft-ai", json=_lesson(asset_id), headers=csrf(client)), "blocks.0.assetId"
        )

        _post_bytes(form, BYTES)
        complete = client.post(base + "/complete", headers=csrf(client))
        with asset_db.connect() as conn:
            promoted = conn.scalar(text("SELECT storage_key FROM content_assets WHERE id = :id"), {"id": asset_id})
        assert complete.status_code == 200
        assert isinstance(promoted, str) and promoted != source
        assert store.stat(TENANT, source) is None
        _assert_no_keys(complete)
        assert set(complete.json()) == ASSET_KEYS and complete.json()["id"] == asset_id
        assert client.post(base + "/complete", headers=csrf(client)).json() == complete.json()
        listing = client.get(ASSETS)
        assert asset_id in ids(listing)
        _assert_no_keys(listing)

        signed = client.get(base + "/file")
        assert signed.status_code == 200
        assert set(signed.json()) == {"url", "expiresAt"}
        url = signed.json()["url"]
        parsed = urlsplit(url)
        assert parsed.path.endswith("/" + promoted)
        query = parse_qs(parsed.query)
        assert 0 < int(query["X-Amz-Expires"][0]) <= 300
        status, data, disposition = _storage_request(url, "GET")
        assert (status, data) == (200, BYTES)
        assert disposition is not None and disposition.startswith("attachment;")
        _post_bytes(form, BYTES.replace(b"svg", b"SVG"))
        status, data, _ = _storage_request(url, "GET")
        assert (status, data) == (200, BYTES)

        lesson = client.post(ITEMS, json=_lesson(asset_id), headers=csrf(client))
        assert lesson.status_code == 201
        _assert_no_keys(lesson)
        item_id = lesson.json()["id"]
        sign_in(client, kc, **LEARNER)
        denied = client.get(base + "/file")
        assert denied.status_code == 404
        _assert_no_keys(denied)
        assert asset_id not in ids(client.get(ASSETS))
        sign_in(client, kc)
        assert client.post(f"{ITEMS}/{item_id}/publish", json={}, headers=csrf(client)).status_code == 200
        sign_in(client, kc, **LEARNER)
        assert asset_id in ids(client.get(ASSETS))
        assert client.get(base + "/file").status_code == 200

        with asset_db.connect() as conn:
            audit = conn.execute(
                text("SELECT action, target_type, changes FROM audit_events WHERE target_id = :id ORDER BY seq"),
                {"id": asset_id},
            ).all()
        assert [(row.action, row.target_type) for row in audit] == [
            ("m31.contentAsset.uploaded", "contentAsset"),
            ("m31.contentAsset.fetched", "contentAsset"),
            ("m31.contentAsset.fetched", "contentAsset"),
        ]
        signed_fields = tuple(value for name, value in form["fields"].items() if name.lower() != "content-type")
        sensitive = (source, promoted, url, FILE_NAME, *signed_fields)
        assert all(value not in caplog.text for value in (*sensitive, form["url"]))
        assert all(value not in json.dumps([row.changes for row in audit]) for value in sensitive)
    finally:
        store.delete(TENANT, source)
        if promoted is not None:
            store.delete(TENANT, promoted)


@pytest.mark.usefixtures("asset_db")
@pytest.mark.parametrize(
    ("content_type", "data"),
    [(CONTENT_TYPE, BYTES + b"x"), ("image/png", BYTES), (CONTENT_TYPE, BYTES.replace(b"svg", b"SVG")), (None, BYTES)],
    ids=["size", "type", "hash", "missing"],
)
def test_bad_object_is_deleted_and_stays_pending(
    client: TestClient,
    kc: FakeKeycloak,
    fake_store: FakeStore,
    monkeypatch: pytest.MonkeyPatch,
    content_type: str | None,
    data: bytes,
) -> None:
    sign_in(client, kc)
    item = _request_upload(client, "m31-asset-invalid")
    key = item["upload"]["fields"]["key"]
    base = f"{ASSETS}/{item['contentAssetId']}"
    promote = fake_store.promote
    promoted: list[str] = []

    def track_promotion(tenant_id: str, source: str) -> str:
        promoted.append(promote(tenant_id, source))
        return promoted[-1]

    monkeypatch.setattr(fake_store, "promote", track_promotion)
    if content_type is not None:
        fake_store.put(TENANT, key, content_type, data)
    result = client.post(base + "/complete", headers=csrf(client))
    _assert_field(result, "file")
    assert FILE_NAME not in result.text
    assert fake_store.stat(TENANT, key) is None
    assert len(promoted) == int(content_type is not None)
    assert all(fake_store.stat(TENANT, copied) is None for copied in promoted)
    assert item["contentAssetId"] not in ids(client.get(ASSETS))
    assert client.get(base + "/file").status_code == 404


@pytest.mark.usefixtures("asset_db", "fake_store")
def test_upload_validation_order_and_uploader_replay(client: TestClient, kc: FakeKeycloak) -> None:
    sign_in(client, kc, **LEARNER)
    assert client.post(UPLOADS, content="{", headers=csrf(client)).status_code == 403
    sign_in(client, kc)
    assert client.post(UPLOADS, content="{", headers=csrf(client)).status_code == 400
    key = "m31-asset-validate"
    _assert_field(client.post(UPLOADS, content="{", headers=csrf(client, key)), "body")
    for field, value in (
        ("fileName", "../private.svg"),
        ("contentType", "application/pdf"),
        ("sizeBytes", 2_000_000_001),
        ("sizeBytes", True),
        ("sha256", "A" * 64),
    ):
        invalid = client.post(UPLOADS, json=UPLOAD_INPUT | {field: value}, headers=csrf(client, key))
        _assert_field(invalid, field)
    first = _request_upload(client, key)
    assert client.post(UPLOADS, content="{", headers=csrf(client, key)).status_code == 409
    sign_in(client, kc, **TEACHER)
    assert _request_upload(client, key)["contentAssetId"] != first["contentAssetId"]


def test_asset_scope_module_and_out_of_band_pending_reference(
    client: TestClient, kc: FakeKeycloak, asset_db: Engine, fake_store: FakeStore
) -> None:
    sign_in(client, kc)
    pending = _request_upload(client, "m31-asset-pending")["contentAssetId"]
    with asset_db.begin() as conn:
        conn.execute(
            text("UPDATE content_items SET blocks = CAST(:blocks AS jsonb) WHERE id = 'm31-draft-ai'"),
            {"blocks": json.dumps(_lesson(pending)["blocks"])},
        )
        conn.execute(text("UPDATE content_assets SET storage_key = NULL WHERE id = 'm31-ast-img'"))
        conn.execute(
            text("UPDATE content_assets SET storage_key = :key WHERE id = 'm31-ast-rv'"),
            {"key": fake_store.new_key("ten-rv", "m31")},
        )
    assert "m31-draft-ai" not in ids(client.get(ITEMS))
    assert client.get(f"{ITEMS}/m31-draft-ai").status_code == 404
    for action in ("accessibility-check", "publish"):
        res = client.post(f"{ITEMS}/m31-draft-ai/{action}", json={}, headers=csrf(client))
        assert res.status_code == 404
    for asset_id in ("m31-ast-img", "m31-ast-rv", "unknown"):
        assert client.get(f"{ASSETS}/{asset_id}/file").status_code == 404
        assert client.post(f"{ASSETS}/{asset_id}/complete", headers=csrf(client)).status_code == 404
    switch = text("UPDATE entitlements SET enabled = :on WHERE tenant_id = 'ten-ls' AND module_id = 'M31'")
    with asset_db.begin() as conn:
        conn.execute(switch, {"on": False})
    try:
        for res in (
            client.post(UPLOADS, content="{", headers=csrf(client)),
            client.post(f"{ASSETS}/unknown/complete", headers=csrf(client)),
            client.get(f"{ASSETS}/unknown/file"),
        ):
            assert res.status_code == 403 and res.json()["error"]["code"] == "module_disabled"
    finally:
        with asset_db.begin() as conn:
            conn.execute(switch, {"on": True})
