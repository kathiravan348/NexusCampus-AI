"""M91 upload verification, role and consent checks, and signed artifacts on the real backend."""

import asyncio
import hashlib
import json
import logging
from datetime import UTC, datetime, timedelta
from typing import Any, cast
from urllib.parse import parse_qs, urlsplit

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from urllib3 import PoolManager

from nexus.core.storage import FakeStore, S3Store
from nexus.core.vault import FakeVault, key_name
from nexus.modules.m91 import files
from nexus.settings import Settings
from tests.db.m91.test_media_portfolios import (
    ANAYA_L,
    API,
    CAPTION,
    DEEPAK,
    ENDED,
    ISHAAN_L,
    KAVYA_L,
    M1,
    M_RV,
    MEDIA_KEYS,
    NOBODY,
    P1,
    P2,
    P3,
    ROHAN,
    ROHAN_L,
    STAMP,
    SUNITA,
    as_user,
    audits,
    csrf,
    get,
    ids,
)
from tests.db.m91.test_media_portfolios import m91 as m91
from tests.fake_keycloak import FakeKeycloak

TENANT = "ten-ls"
DATA = b"original photo bytes"
REPLACEMENT = b"modified photo bytes"
CONTENT_TYPE = "image/jpeg"
NAME = "private-photo-name.jpg"


def upload_body(**overrides: Any) -> dict[str, Any]:
    return {
        "kind": "photo",
        "fileName": NAME,
        "contentType": CONTENT_TYPE,
        "sizeBytes": len(DATA),
        "sha256": hashlib.sha256(DATA).hexdigest(),
        "capturedAt": STAMP,
        "taggedLearnerIds": [ROHAN_L],
        "visibility": "tagged_families",
        "caption": CAPTION,
        "outcomeIds": [],
        **overrides,
    }


def begin(client: TestClient, key: str | None, **overrides: Any) -> Any:
    return client.post(f"{API}media-items/uploads", json=upload_body(**overrides), headers=csrf(client, key))


def complete(client: TestClient, item: str) -> Any:
    return client.post(f"{API}media-items/{item}/complete", headers=csrf(client))


def fetch(client: TestClient, item: str) -> Any:
    return client.get(f"{API}media-items/{item}/file")


def link_entry(db: Engine, item: str, portfolio: str = P1) -> None:
    with db.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO portfolio_entries (id, tenant_id, portfolio_id, kind, ref_id, outcome_ids, "
                "added_by_profile_id, added_by_role, added_at) VALUES (:id, 'ten-ls', :portfolio, 'media', :item, "
                "'{}', 'rp-ls-arjun-staff', 'staff', now())"
            ),
            {"id": f"entry-{item}", "item": item, "portfolio": portfolio},
        )


@pytest.fixture
def fake(monkeypatch: pytest.MonkeyPatch) -> FakeStore:
    store = FakeStore(Settings())
    monkeypatch.setattr(files, "object_store", lambda _: store)
    return store


def test_live_round_trip_and_signed_artifacts(
    client: TestClient, kc: FakeKeycloak, m91: Engine, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    as_user(client, kc)
    started = begin(client, "m91-live")
    assert started.status_code == 201, started.text
    response = started.json()
    item, form = response["mediaItemId"], response["upload"]
    fields = form["fields"]
    source = fields["key"]
    assert set(response) == {"mediaItemId", "upload"}
    assert set(form) == {"url", "fields", "expiresAt"}
    assert begin(client, "m91-live").json() == response
    assert begin(client, "m91-live", caption=None).status_code == 409
    assert source.startswith(f"t/{TENANT}/m91/obj_")
    with m91.connect() as conn:
        raw_caption = conn.scalar(text("SELECT caption FROM media_items WHERE id = :id"), {"id": item})
    assert isinstance(raw_caption, str) and raw_caption.startswith("v1:") and CAPTION not in raw_caption
    link_entry(m91, item)
    assert item not in ids(get(client, "media-items"))
    assert f"entry-{item}" not in ids(get(client, f"portfolios/{P1}/entries"))
    hidden = fetch(client, item)
    assert hidden.status_code == 404 and source not in hidden.text
    assert fetch(client, M1).status_code == 404
    assert complete(client, M_RV).status_code == fetch(client, M_RV).status_code == 404

    as_user(client, kc, SUNITA)
    assert f"entry-{item}" not in ids(get(client, f"portfolios/{P1}/entries"))
    assert fetch(client, item).status_code == 404
    as_user(client, kc)

    store = S3Store(cast(FastAPI, client.app).state.settings)
    final = None
    try:
        with PoolManager() as object_client:
            sent = object_client.request("POST", form["url"], fields={**fields, "file": (NAME, DATA, CONTENT_TYPE)})
            assert sent.status in (200, 201, 204)
            completed = complete(client, item)
            assert completed.status_code == 200, completed.text
            assert set(completed.json()) == MEDIA_KEYS
            assert completed.json()["consentState"] == "cleared"
            assert completed.json()["caption"] == CAPTION
            assert source not in completed.text
            with m91.connect() as conn:
                final = conn.scalar(text("SELECT storage_key FROM media_items WHERE id = :id"), {"id": item})
            assert final and final != source and final not in completed.text
            assert store.stat(TENANT, source) is None
            resent = object_client.request(
                "POST", form["url"], fields={**fields, "file": (NAME, REPLACEMENT, CONTENT_TYPE)}
            )
            assert resent.status in (200, 201, 204)
            assert complete(client, item).json() == completed.json()
            assert item in ids(get(client, "media-items"))
            assert f"entry-{item}" in ids(get(client, f"portfolios/{P1}/entries"))
            assert final not in get(client, "media-items").text
            assert final not in get(client, f"portfolios/{P1}/entries").text
            download = fetch(client, item)
            assert download.status_code == 200
            signed = download.json()
            assert set(signed) == {"url", "expiresAt"}
            lifetime = datetime.fromisoformat(signed["expiresAt"]) - datetime.now(UTC)
            assert timedelta(0) < lifetime <= timedelta(minutes=5)
            received = object_client.request("GET", signed["url"])
            assert received.status == 200 and received.data == DATA
            for who, expected in ((SUNITA, 200), (ROHAN, 200), (ENDED, 404), (DEEPAK, 404), (NOBODY, 403)):
                as_user(client, kc, who)
                res = fetch(client, item)
                assert res.status_code == expected
                if expected != 200:
                    assert source not in res.text and final not in res.text

        trail = audits(m91, item)
        assert [row[0] for row in trail] == ["m91.media.uploaded"] + ["m91.media.fetched"] * 3
        assert f"size.bytes{len(DATA)}" in trail[0][1] and "kind.photo" in trail[0][1]
        for role, row in zip(("staff", "guardian", "learner"), trail[1:], strict=True):
            assert f"viewerRole.{role}" in row[1]
        fetch_signature = parse_qs(urlsplit(signed["url"]).query)["X-Amz-Signature"][0]
        for private in (source, final, form["url"], signed["url"], fields["policy"], fields["x-amz-signature"],
                        fetch_signature, CAPTION, NAME):  # fmt: skip
            assert private not in caplog.text and private not in json.dumps([tuple(row) for row in trail])
    finally:
        store.delete(TENANT, source)
        if final:
            store.delete(TENANT, final)


@pytest.mark.parametrize(
    ("uploaded", "mime"),
    [(None, CONTENT_TYPE), (DATA[:-1], CONTENT_TYPE), (DATA, "image/png"), (REPLACEMENT, CONTENT_TYPE)],
    ids=["missing", "size", "type", "hash"],
)
def test_failed_verification_cleans_objects_and_allows_retry(
    client: TestClient, kc: FakeKeycloak, fake: FakeStore, m91: Engine, uploaded: bytes | None, mime: str
) -> None:
    as_user(client, kc)
    started = begin(client, "m91-invalid-file")
    assert started.status_code == 201, started.text
    item = started.json()["mediaItemId"]
    source = started.json()["upload"]["fields"]["key"]
    if uploaded is not None:
        fake.put(TENANT, source, mime, uploaded)
    rejected = complete(client, item)
    assert rejected.status_code == 422, rejected.text
    assert rejected.json()["error"]["details"][0]["path"] == "file"
    assert source not in rejected.text
    assert not fake._objects
    assert not audits(m91, item)
    assert fetch(client, item).status_code == 404
    with m91.connect() as conn:
        row = conn.execute(text("SELECT storage_key, upload_state FROM media_items WHERE id = :id"), {"id": item}).one()
    assert tuple(row) == (source, "pending")
    fake.put(TENANT, source, CONTENT_TYPE, DATA)
    assert complete(client, item).status_code == 200


@pytest.mark.usefixtures("fake")
def test_file_permission_consent_and_portfolio_scope(client: TestClient, kc: FakeKeycloak, m91: Engine) -> None:
    as_user(client, kc)
    rows = [(P1, [ROHAN_L, ISHAAN_L], "active"), (P1, [KAVYA_L], "active"), (P1, [ROHAN_L], "deleted"),
            (P2, [ROHAN_L], "active"), (P3, [ANAYA_L], "active")]  # fmt: skip
    hidden = []
    for n, (portfolio, tags, status) in enumerate(rows):
        started = begin(client, f"m91-scope-{n}", taggedLearnerIds=tags)
        assert started.status_code == 201, started.text
        item = started.json()["mediaItemId"]
        hidden.append(item)
        link_entry(m91, item, portfolio)
        with m91.begin() as conn:
            conn.execute(
                text("UPDATE media_items SET upload_state = 'stored', status = :status WHERE id = :item"),
                {"status": status, "item": item},
            )
        assert fetch(client, item).status_code == (404 if status == "deleted" else 200)

    for who in (SUNITA, ROHAN):
        as_user(client, kc, who)
        for item in hidden:
            assert fetch(client, item).status_code == 404


@pytest.mark.usefixtures("fake")
def test_upload_check_order_and_payload(client: TestClient, kc: FakeKeycloak, m91: Engine) -> None:
    as_user(client, kc, NOBODY)
    assert begin(client, None, kind="invalid").status_code == 403
    assert complete(client, "missing").status_code == 403
    as_user(client, kc)
    assert begin(client, None, kind="invalid").status_code == 400
    assert complete(client, "missing").status_code == 404
    invalid: list[dict[str, Any]] = [
        {"fileName": "../photo.jpg"},
        {"fileName": "\u0000.jpg"},
        {"contentType": "video/mp4"},
        {"sizeBytes": 200_000_001},
        {"sha256": "A" * 64},
        {"capturedAt": "2026-12-02"},
        {"taggedLearnerIds": [ROHAN_L, ROHAN_L]},
        {"taggedLearnerIds": []},
        {"taggedLearnerIds": ["m91-l-oliver"]},
        {"outcomeIds": ["\u0000"]},
        {"caption": "\u0000"},
        {"caption": "x" * 501},
        {"extra": NAME},
    ]
    for bad in invalid:
        res = begin(client, "m91-bad-data", **bad)
        assert res.status_code == 422, res.text
        assert NAME not in res.text and CAPTION not in res.text
    switch = text("UPDATE entitlements SET enabled = :on WHERE tenant_id = 'ten-ls' AND module_id = 'M91'")
    with m91.begin() as conn:
        conn.execute(switch, {"on": False})
    try:
        assert begin(client, None, kind="invalid").status_code == 403
        assert complete(client, "missing").status_code == 403
        assert fetch(client, "missing").status_code == 403
    finally:
        with m91.begin() as conn:
            conn.execute(switch, {"on": True})


@pytest.mark.usefixtures("fake")
def test_destroyed_key_blocks_caption_upload_and_complete(
    client: TestClient, kc: FakeKeycloak, fake: FakeStore, m91: Engine
) -> None:
    as_user(client, kc)
    started = begin(client, "m91-before-destroy")
    assert started.status_code == 201
    item = started.json()["mediaItemId"]
    source = started.json()["upload"]["fields"]["key"]
    fake.put(TENANT, source, CONTENT_TYPE, DATA)

    vault: FakeVault = cast(FastAPI, client.app).state.vault
    data_key = key_name(TENANT, "tenant_data")
    asyncio.run(vault.destroy(data_key))
    cast(FastAPI, client.app).state.field_cipher.forget(data_key)

    blocked_upload = begin(client, "m91-after-destroy")
    assert blocked_upload.status_code == 500 and blocked_upload.json()["error"]["code"] == "internal"
    assert CAPTION not in blocked_upload.text
    blocked_complete = complete(client, item)
    assert blocked_complete.status_code == 500 and blocked_complete.json()["error"]["code"] == "internal"
    assert CAPTION not in blocked_complete.text
    with m91.connect() as conn:
        assert conn.scalar(text("SELECT upload_state FROM media_items WHERE id = :id"), {"id": item}) == "pending"
