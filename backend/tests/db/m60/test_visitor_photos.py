"""M60 visitor photo and badge (D126, D280)."""

from hashlib import sha256
from typing import Any, cast
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.exc import ProgrammingError

from nexus.core.storage import FakeStore
from nexus.modules.m60 import photos
from tests.db.auth_fixtures import sign_in
from tests.db.m60 import API, MANAGER, TEACHER, TENANT_A, grant_role_permission, revoke_role_permission
from tests.db.m60.test_visitor_writes import _post
from tests.db.m60.test_visitors import visitors_db as visitors_db
from tests.fake_keycloak import FakeKeycloak

IMAGE = b"test picture"
DECLARED = {"contentType": "image/jpeg", "sizeBytes": len(IMAGE), "sha256": sha256(IMAGE).hexdigest()}
CHECK_IN = {"idDocumentKind": "passport", "idDocumentLast4": "9876", "badgeNumber": "B-12"}


@pytest.fixture
def store(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> FakeStore:
    fake = FakeStore(cast(FastAPI, client.app).state.settings)
    monkeypatch.setattr(photos, "object_store", lambda settings: fake)
    return fake


def _start(client: TestClient, store: FakeStore, pass_id: str, content: bytes = IMAGE) -> tuple[str, str]:
    form = _post(client, f"visitor-passes/{pass_id}/photos/uploads", DECLARED, 201).json()
    key = form["upload"]["fields"]["key"]
    store.put(TENANT_A, key, "image/jpeg", content)
    return form["fileId"], key


def _object_key(db: dict[str, Any], file_id: str) -> str:
    with db["engine"].connect() as conn:
        return str(conn.scalar(text("SELECT object_key FROM visitor_photos WHERE id = :i"), {"i": file_id}))


def test_photo_lifecycle(client: TestClient, kc: FakeKeycloak, visitors_db: dict[str, Any], store: FakeStore) -> None:
    sign_in(client, kc, **MANAGER)
    pass_id = visitors_db["rows_a"]["pass_pre"]
    base = f"visitor-passes/{pass_id}"
    uploads = f"{base}/photos/uploads"
    for field, value in (("contentType", "image/svg+xml"), ("sizeBytes", 5 * 1024 * 1024 + 1), ("sha256", "x")):
        _post(client, uploads, {**DECLARED, field: value}, 422, field=field)
    _post(client, uploads, DECLARED, 400, key=None)

    # Nothing uploaded yet, then the wrong bytes: the pass stays without a photo.
    empty = _post(client, uploads, DECLARED, 201).json()["fileId"]
    _post(client, f"{base}/photos/{empty}/complete", {}, 409)
    wrong, _ = _start(client, store, pass_id, b"wrong")
    _post(client, f"{base}/photos/{wrong}/complete", {}, 422)
    assert client.get(API + base).json()["photoFileId"] is None
    assert client.get(API + f"{base}/photo").status_code == 404

    first, first_source = _start(client, store, pass_id)
    done = _post(client, f"{base}/photos/{first}/complete", {}, 200).json()
    assert done["photoFileId"] == first
    assert store.stat(TENANT_A, first_source) is None
    _post(client, f"{base}/photos/{first}/complete", {}, 200)
    link = client.get(API + f"{base}/photo")
    assert link.status_code == 200, link.text
    assert link.headers["Cache-Control"] == "no-store"
    assert set(link.json()) == {"url", "expiresAt"}

    # A new photo deletes the old picture; the old id cannot come back.
    second, _ = _start(client, store, pass_id)
    assert _post(client, f"{base}/photos/{second}/complete", {}, 200).json()["photoFileId"] == second
    assert store.stat(TENANT_A, _object_key(visitors_db, first)) is None
    assert store.stat(TENANT_A, _object_key(visitors_db, second)) is not None
    _post(client, f"{base}/photos/{first}/complete", {}, 409)

    # After the visit a photo can be removed but not added.
    _post(client, f"{base}/check-in", CHECK_IN, 200)
    late, _ = _start(client, store, pass_id)
    _post(client, f"{base}/check-out", {}, 200)
    _post(client, uploads, DECLARED, 409)
    _post(client, f"{base}/photos/{late}/complete", {}, 409)
    assert _post(client, f"{base}/photo/remove", {}, 200).json()["photoFileId"] is None
    assert store.stat(TENANT_A, _object_key(visitors_db, second)) is None
    _post(client, f"{base}/photo/remove", {}, 409)
    assert client.get(API + f"{base}/photo").status_code == 404

    with visitors_db["engine"].connect() as conn:
        rows = conn.execute(
            text("SELECT action, changes::text FROM audit_events WHERE target_id = ANY(:ids) ORDER BY seq"),
            {"ids": [pass_id, first, second]},
        ).all()
    actions = [row[0] for row in rows]
    assert actions.count("m60.visitorPass.photoAdded") == 2
    assert "m60.visitorPass.photoRemoved" in actions
    assert "m60.visitorPhoto.opened" in actions
    assert sha256(IMAGE).hexdigest() not in str(rows)


def test_badge_holds_only_what_a_gate_needs(client: TestClient, kc: FakeKeycloak, visitors_db: dict[str, Any]) -> None:
    sign_in(client, kc, **MANAGER)
    base = f"visitor-passes/{visitors_db['rows_a']['pass_pre']}"
    assert client.get(API + f"{base}/badge").status_code == 409
    row = _post(client, f"{base}/check-in", CHECK_IN, 200).json()
    response = client.get(API + f"{base}/badge")
    assert response.status_code == 200, response.text
    assert response.headers["Cache-Control"] == "no-store"
    badge = response.json()
    assert set(badge) == {
        "passId",
        "institutionName",
        "campusName",
        "visitorName",
        "organisation",
        "kind",
        "hostName",
        "badgeNumber",
        "validUntil",
    }
    assert badge["badgeNumber"] == "B-12"
    assert badge["visitorName"] == row["visitorName"]
    assert badge["validUntil"] == row["expectedTo"]
    assert (badge["hostName"] is None) == (row["hostStaffProfileId"] is None)
    _post(client, f"{base}/check-out", {}, 200)
    assert client.get(API + f"{base}/badge").status_code == 409


def test_photo_rights_tenants_and_grants(
    client: TestClient, kc: FakeKeycloak, visitors_db: dict[str, Any], store: FakeStore
) -> None:
    sign_in(client, kc, **MANAGER)
    own = visitors_db["rows_a"]["pass_pre"]
    other = visitors_db["rows_b"]["pass_pre"]
    file_id, _ = _start(client, store, own)
    for path in ("photos/uploads", f"photos/{file_id}/complete", "photo/remove"):
        _post(client, f"visitor-passes/{other}/{path}", DECLARED, 404)
    for path in ("photo", "badge"):
        assert client.get(API + f"visitor-passes/{other}/{path}").status_code == 404
    _post(client, f"visitor-passes/{own}/photos/{uuid4()}/complete", {}, 404)
    second_pass = visitors_db["rows_a"]["pass_denied"]
    _post(client, f"visitor-passes/{second_pass}/photos/{file_id}/complete", {}, 404)

    with visitors_db["engine"].begin() as conn:
        grant_role_permission(conn, TENANT_A, "role-nb-teacher", "m60.visitor.read")
    try:
        sign_in(client, kc, **TEACHER)
        assert client.get(API + f"visitor-passes/{own}/photo").status_code == 404
        _post(client, f"visitor-passes/{own}/photos/uploads", DECLARED, 403)
        _post(client, f"visitor-passes/{own}/photo/remove", {}, 403)
    finally:
        with visitors_db["engine"].begin() as conn:
            revoke_role_permission(conn, TENANT_A, "role-nb-teacher", "m60.visitor.read")
    assert client.get(API + f"visitor-passes/{own}/photo").status_code == 403

    engine = create_engine(visitors_db["urls"].app_url)
    try:
        for statement in (
            "UPDATE visitor_photos SET object_key = 'x'",
            "UPDATE visitor_photos SET pass_id = 'x'",
        ):
            with pytest.raises(ProgrammingError, match="permission denied"), engine.begin() as conn:
                conn.execute(text(f"SET LOCAL app.tenant_id = '{TENANT_A}'"))
                conn.execute(text(statement))
        with engine.begin() as conn:
            conn.execute(text(f"SET LOCAL app.tenant_id = '{TENANT_A}'"))
            assert conn.execute(text("DELETE FROM visitor_photos")).rowcount == 0  # only a year later (D305)
        with engine.begin() as conn:
            conn.execute(text("SET LOCAL app.tenant_id = 'ten-rv'"))
            assert conn.scalar(text("SELECT count(*) FROM visitor_photos")) == 0
    finally:
        engine.dispose()
