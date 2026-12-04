"""Portfolio export access, archive contents, limits, audit and idempotency."""

import json
import logging
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from io import BytesIO
from typing import Any, BinaryIO
from urllib.parse import parse_qs, urlsplit
from zipfile import ZIP_STORED, ZipFile

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from urllib3 import PoolManager

from nexus.core.errors import ApiError
from nexus.core.storage import FakeStore, S3Store
from nexus.modules.m91 import files
from nexus.settings import Settings
from tests.db.m91.test_media_portfolios import (
    ANAYA_L,
    API,
    CAPTION,
    DEEPAK,
    E1,
    E2,
    E4,
    E5,
    FROZEN,
    M1,
    M2,
    M3,
    M4,
    M5,
    NOBODY,
    P1,
    P2,
    P3,
    P_RV,
    REFLECTION,
    ROHAN,
    ROHAN_L,
    SUNITA,
    X1,
    X2,
    as_user,
    audits,
    csrf,
    get,
    ids,
    items,
)
from tests.db.m91.test_media_portfolios import m91 as m91
from tests.fake_keycloak import FakeKeycloak

TENANT = "ten-ls"
PHOTO = b"verified media bytes"
PHOTO_PATH = f"media/{E1}.jpg"


def _create(
    client: TestClient, portfolio: str = P1, *, body: str = '{"format":"zip"}', key: str | None = "export"
) -> Any:
    return client.post(
        f"{API}portfolios/{portfolio}/exports",
        content=body,
        headers={**csrf(client, key), "Content-Type": "application/json"},
    )


def _file(client: TestClient, export_id: str) -> Any:
    return client.get(f"{API}portfolio-exports/{export_id}/file")


def _key(engine: Engine, export_id: str) -> str | None:
    with engine.connect() as conn:
        key: str | None = conn.scalar(
            text("SELECT storage_key FROM portfolio_exports WHERE id = :id"), {"id": export_id}
        )
        return key


@pytest.fixture
def live_media(m91: Engine) -> Iterator[tuple[S3Store, list[str]]]:
    store = S3Store(Settings())
    store.ensure_bucket()
    keys: list[str] = []
    try:
        with m91.begin() as conn:
            for item in (M1, M2, M3, M4, M5):
                key = store.new_key(TENANT, "m91")
                keys.append(key)
                store.put(TENANT, key, BytesIO(PHOTO), "image/jpeg")
                conn.execute(
                    text("UPDATE media_items SET storage_key = :key, size_bytes = :size WHERE id = :id"),
                    {"key": key, "size": len(PHOTO), "id": item},
                )
            conn.execute(
                text("UPDATE media_items SET tagged_learner_ids = ARRAY[:own, :other] WHERE id = :id"),
                {"own": ROHAN_L, "other": ANAYA_L, "id": M2},
            )
            conn.execute(
                text(
                    "UPDATE media_items SET tagged_learner_ids = ARRAY[:own], upload_state = 'pending' WHERE id = :id"
                ),
                {"own": ROHAN_L, "id": M4},
            )
            for item in (M3, M4):
                conn.execute(
                    text(
                        "INSERT INTO portfolio_entries (id, tenant_id, portfolio_id, kind, ref_id, reflection, "
                        "outcome_ids, added_by_profile_id, added_by_role, added_at) "
                        "SELECT :entry, tenant_id, portfolio_id, kind, :item, reflection, outcome_ids, "
                        "added_by_profile_id, added_by_role, added_at FROM portfolio_entries WHERE id = :source"
                    ),
                    {"entry": f"entry-{item}", "item": item, "source": E1},
                )
        yield store, keys
    finally:
        for key in keys:
            store.delete(TENANT, key)


def test_live_zip_and_signed_fetch(
    client: TestClient,
    kc: FakeKeycloak,
    m91: Engine,
    live_media: tuple[S3Store, list[str]],
    caplog: pytest.LogCaptureFixture,
) -> None:
    store, keys = live_media
    caplog.set_level(logging.DEBUG)
    as_user(client, kc, SUNITA)
    entries = items(get(client, f"portfolios/{P1}/entries"))
    assert [entry["id"] for entry in entries] == [E1, E2, E4, E5]  # the multi-learner item is cleared
    created = _create(client)
    assert created.status_code == 201, created.text
    data = created.json()
    export_id = data["id"]
    key = _key(m91, export_id)
    assert key is not None
    keys.append(key)
    assert data["requestedByProfileId"] == "rp-ls-sunita-guardian"
    assert data["status"] == "ready" and data["otherLearnersExcluded"] is True
    assert datetime.fromisoformat(data["readyAt"]) == FROZEN
    assert datetime.fromisoformat(data["expiresAt"]) == FROZEN + timedelta(days=7)
    replay = _create(client)
    assert replay.status_code == 201 and replay.headers["Idempotent-Replay"] == "true"
    assert replay.json() == data
    assert _create(client, body='{"format":"pdf"}').status_code == 409
    listing = get(client, f"portfolios/{P1}/exports")
    assert data in items(listing)

    before = datetime.now(UTC).replace(microsecond=0)
    fetched = _file(client, export_id)
    assert fetched.status_code == 200, fetched.text
    link = fetched.json()
    assert set(link) == {"url", "expiresAt"}
    url = link["url"]
    assert before < datetime.fromisoformat(link["expiresAt"]) <= datetime.now(UTC) + timedelta(minutes=5)
    query = parse_qs(urlsplit(url).query)
    assert query["X-Amz-Expires"] == ["300"]
    assert query["response-content-disposition"] == [f'attachment; filename="portfolio-{export_id}.zip"']
    with PoolManager() as http:
        response = http.request("GET", url)
        assert response.status == 200
    with ZipFile(BytesIO(response.data)) as archive:
        assert archive.namelist() == [PHOTO_PATH, "manifest.json"]
        assert archive.getinfo(PHOTO_PATH).compress_type == ZIP_STORED
        assert archive.read(PHOTO_PATH) == PHOTO
        manifest = archive.read("manifest.json")
        assert json.loads(manifest) == [{**entries[0], "file": PHOTO_PATH}, *entries[2:]]
        assert REFLECTION.encode() in manifest
        for private in ("sand.jpg", "uploadedByProfileId", CAPTION, ANAYA_L):
            assert private.encode() not in manifest
    assert store.stat(TENANT, key) is not None
    events = audits(m91, export_id)
    assert [event.action for event in events] == ["m91.portfolio.exported", "m91.portfolio.exportFetched"]
    assert all(
        value in events[0].changes for value in ("format.zip", "entryCount.items3", f"size.bytes{len(response.data)}")
    )
    assert "viewerRole.guardian" in events[1].changes
    for value in (key, CAPTION, REFLECTION, "sand.jpg", url):
        assert all(value not in output for output in (created.text, listing.text, str(events), caplog.text))

    as_user(client, kc, DEEPAK)
    assert _create(client, key=None, body="invalid").status_code == 404
    assert _file(client, export_id).status_code == 404
    as_user(client, kc, ROHAN)
    assert _file(client, export_id).status_code == 200
    pdf = _create(client, body='{"format":"pdf"}')  # the same key is scoped to the caller
    assert pdf.status_code == 201 and pdf.json()["requestedByProfileId"] == "rp-ls-rohan-learner"
    assert pdf.json()["status"] == "queued" and pdf.json()["expiresAt"] is None
    assert _file(client, pdf.json()["id"]).status_code == 404


def test_fetch_and_create_deny_hidden_unready_expired_and_cross_tenant_exports(
    client: TestClient, kc: FakeKeycloak, m91: Engine
) -> None:
    store = FakeStore(Settings())
    with m91.begin() as conn:
        conn.execute(
            text("UPDATE portfolio_exports SET storage_key = :key, expires_at = :now WHERE id = :id"),
            {"key": store.new_key(TENANT, "m91"), "now": FROZEN, "id": X1},
        )
        for export_id, tenant, portfolio, profile in (
            ("staff-export", TENANT, P2, "rp-ls-arjun-staff"),
            ("other-learner-export", TENANT, P3, "rp-ls-arjun-staff"),
            ("foreign-export", "ten-rv", P_RV, "rp-rv-helen-staff"),
        ):
            conn.execute(
                text(
                    "INSERT INTO portfolio_exports (id, tenant_id, portfolio_id, format, status, "
                    "requested_by_profile_id, "
                    "requested_at, ready_at, expires_at, storage_key, other_learners_excluded) VALUES "
                    "(:id, :tenant, :portfolio, 'zip', 'ready', :profile, :now, :now, :expiry, :key, true)"
                ),
                {
                    "id": export_id,
                    "tenant": tenant,
                    "portfolio": portfolio,
                    "profile": profile,
                    "now": FROZEN,
                    "expiry": FROZEN + timedelta(days=7),
                    "key": store.new_key(tenant, "m91"),
                },
            )
    as_user(client, kc, ROHAN)
    for portfolio in (P2, P3, P_RV):
        assert _create(client, portfolio).status_code == 404
    for export_id in (X1, X2, "staff-export", "other-learner-export", "foreign-export"):
        assert _file(client, export_id).status_code == 404
    assert get(client, f"portfolios/{P2}/entries").status_code == 404
    assert _create(client, key=None, body="bad JSON").status_code == 400
    invalid = _create(client, body='{"format":"PRIVATE_VALUE"}')
    assert invalid.status_code == 422 and "PRIVATE_VALUE" not in invalid.text
    as_user(client, kc, NOBODY)
    assert _create(client, key=None, body="bad JSON").status_code == 403
    assert _file(client, X1).status_code == 403
    switch = text("UPDATE entitlements SET enabled = :on WHERE tenant_id = 'ten-ls' AND module_id = 'M91'")
    as_user(client, kc, SUNITA)
    with m91.begin() as conn:
        conn.execute(switch, {"on": False})
    try:
        for blocked in (_create(client, key=None, body="bad JSON"), _file(client, X1)):
            assert blocked.status_code == 403 and blocked.json()["error"]["code"] == "module_disabled"
    finally:
        with m91.begin() as conn:
            conn.execute(switch, {"on": True})


@pytest.mark.parametrize("limit", ["bytes", "files"])
def test_zip_caps_leave_no_export(client: TestClient, kc: FakeKeycloak, m91: Engine, limit: str) -> None:
    with m91.begin() as conn:
        conn.execute(
            text("UPDATE media_items SET storage_key = :key, size_bytes = :size WHERE id = :id"),
            {
                "key": FakeStore(Settings()).new_key(TENANT, "m91"),
                "size": 500_000_001 if limit == "bytes" else 1,
                "id": M1,
            },
        )
        if limit == "files":
            conn.execute(
                text(
                    "INSERT INTO portfolio_entries (id, tenant_id, portfolio_id, kind, ref_id, reflection, "
                    "outcome_ids, added_by_profile_id, added_by_role, added_at) "
                    "SELECT 'extra-' || n, tenant_id, portfolio_id, kind, ref_id, reflection, outcome_ids, "
                    "added_by_profile_id, added_by_role, added_at FROM portfolio_entries "
                    "CROSS JOIN generate_series(1, 200) AS extra(n) WHERE id = :id"
                ),
                {"id": E1},
            )
    as_user(client, kc, SUNITA)
    refused = _create(client)
    assert refused.status_code == 422, refused.text
    assert refused.json()["error"]["details"][0]["path"] == "portfolio"
    assert ids(get(client, f"portfolios/{P1}/exports")) == [X1, X2]


def test_failed_put_discards_object_and_keeps_only_failed_metadata(
    client: TestClient, kc: FakeKeycloak, m91: Engine, monkeypatch: pytest.MonkeyPatch
) -> None:
    written: list[str] = []

    store = FakeStore(Settings())
    put = store.put

    def fail_after_put(tenant_id: str, key: str, fileobj: BinaryIO, content_type: str) -> None:
        put(tenant_id, key, fileobj, content_type)
        written.append(key)
        raise ApiError(503, "internal", "Object store unavailable")

    monkeypatch.setattr(store, "put", fail_after_put)
    monkeypatch.setattr(files, "object_store", lambda settings: store)
    as_user(client, kc, SUNITA)
    failed = _create(client)
    assert failed.status_code == 201
    row = failed.json()
    assert (row["status"], row["readyAt"], row["expiresAt"]) == ("failed", None, None)
    assert len(written) == 1 and store.stat(TENANT, written[0]) is None
    assert _key(m91, row["id"]) is None and written[0] not in failed.text
    assert _file(client, row["id"]).status_code == 404
