"""NEX-470 inventory writes through the real API and nexus_app grants."""

from collections.abc import Iterator, Mapping
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from httpx2 import Response
from sqlalchemy import Engine, text

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from tests.db.auth_fixtures import sign_in
from tests.db.m57 import CLIENT_ID, PRIYA
from tests.db.m57.test_inventory import GUARDIAN, TEACHER
from tests.db.m57.test_inventory_audits import audit_db as audit_db
from tests.fake_keycloak import FakeKeycloak

STORE, ANNEX, ITEM, OTHER = ("m57-ls-store", "m57-ls-annex", "m57-ls-item", "m57-ls-other")
MOVES, COUNTS, LINES = ("stock-movements", "stock-counts", "stock-count-lines")
ASSET = "assets/m57-ls-mid/status"
REORDER = "stock-reorder-suggestions/m57-ls-suggestion/decision"
OCCURRED = "2025-01-15T20:30Z"
SCHEDULED = {"storeId": STORE, "scheduledOn": "2026-12-10"}


@pytest.fixture
def records(audit_db: Engine) -> Iterator[Engine]:
    try:
        yield audit_db
    finally:
        with audit_db.begin() as conn:
            conn.execute(text("DELETE FROM stock_count_lines WHERE stock_item_id LIKE 'm57-%'"))
            conn.execute(text("DELETE FROM stock_counts WHERE store_id LIKE 'm57-%'"))
            conn.execute(text("DELETE FROM stock_movements WHERE stock_item_id LIKE 'm57-%'"))


def post(client: TestClient, route: str, body: Mapping[str, object], status: int, *, key: str | None = "") -> Response:
    response = _request(client, route, body, key)
    assert response.status_code == status, (route, response.status_code, response.text)
    return response


def _request(client: TestClient, route: str, body: Mapping[str, object], key: str | None = "") -> Response:
    headers = {CSRF_HEADER: client.cookies[CSRF_COOKIE]}
    if key is not None:
        headers["Idempotency-Key"] = key or str(uuid4())
    return client.post(f"/api/v1/{route}", headers=headers, json=dict(body))


def move(**overrides: object) -> dict[str, object]:
    return {
        "clientId": str(uuid4()),
        "storeId": STORE,
        "stockItemId": ITEM,
        "kind": "receipt",
        "quantity": 1,
        "counterpartStoreId": None,
        "issuedToStaffProfileId": None,
        "reason": None,
        "occurredAt": OCCURRED,
        **overrides,
    }


def line(count_id: str, **overrides: object) -> dict[str, object]:
    return {
        "clientId": str(uuid4()),
        "stockCountId": count_id,
        "stockItemId": ITEM,
        "countedQuantity": 5,
        "note": "Two short",
        "countedAt": OCCURRED,
        **overrides,
    }


def count_route(count_id: str) -> str:
    return f"{COUNTS}/{count_id}/status"


def assert_field(response: Response, field: str) -> None:
    assert [detail["path"] for detail in response.json()["error"]["details"]] == [field]


def stock(records: Engine) -> dict[tuple[str, str], int]:
    with records.connect() as conn:
        rows = conn.execute(text("SELECT store_id, stock_item_id, on_hand FROM stock_levels WHERE tenant_id='ten-ls'"))
        return {(store_id, item_id): amount for store_id, item_id, amount in rows}


def test_movements_and_replay(client: TestClient, kc: FakeKeycloak, records: Engine) -> None:
    sign_in(client, kc)
    body, key = move(quantity=3.0), str(uuid4())
    first = post(client, MOVES, body, 201, key=key).json()
    assert first["recordedByStaffProfileId"] == PRIYA
    assert post(client, MOVES, body, 201, key=key).json() == first
    assert post(client, MOVES, body, 200).json() == first
    issue = move(kind="issue", quantity=2, issuedToStaffProfileId=PRIYA)
    post(client, MOVES, issue, 201)
    post(client, MOVES, move(kind="adjustment", quantity=-1, reason="  Stock correction  "), 201)
    transfer = post(client, MOVES, move(kind="transfer_out", quantity=2, counterpartStoreId=ANNEX), 201).json()
    expected = {(STORE, ITEM): 5, (ANNEX, ITEM): 2}
    assert stock(records) == expected
    post(client, MOVES, move(kind="issue", quantity=6), 409)
    assert stock(records) == expected
    with records.connect() as conn:
        rows = conn.execute(
            text(
                "SELECT kind, store_id, counterpart_store_id, client_id, quantity, occurred_at "
                "FROM stock_movements WHERE tenant_id='ten-ls' ORDER BY kind"
            )
        ).all()
        assert len(rows) == 6
        twin = next(row for row in rows if row.kind == "transfer_in")
        assert (twin.store_id, twin.counterpart_store_id, twin.quantity) == (
            ANNEX,
            STORE,
            2,
        )
        assert str(twin.client_id) != transfer["clientId"]
        assert twin.occurred_at.isoformat().replace("+00:00", "Z") == transfer["occurredAt"]
        changes = conn.scalar(text("SELECT changes FROM audit_events WHERE target_id=:id"), {"id": first["id"]})
        assert changes and all(set(change) == {"field", "sensitive"} for change in changes)
        assert conn.scalar(text("SELECT count(*) FROM audit_events WHERE action='m57.stockMovement.recorded'")) == 4


@pytest.mark.parametrize("same_client_id", [False, True])
def test_concurrent_movements(client: TestClient, kc: FakeKeycloak, records: Engine, same_client_id: bool) -> None:
    sign_in(client, kc)
    post(client, MOVES, move(kind="issue", quantity=6), 201)
    first = move(kind="issue")
    second = first if same_client_id else move(kind="issue")
    start = Barrier(2)

    def issue(body: Mapping[str, object]) -> int:
        start.wait(timeout=10)
        return _request(client, MOVES, body).status_code

    with ThreadPoolExecutor(2) as pool:
        statuses = sorted(pool.map(issue, (first, second)))
    assert statuses == ([200, 201] if same_client_id else [201, 409])
    assert stock(records) == {(STORE, ITEM): 0}


def test_count_workflow(client: TestClient, kc: FakeKeycloak, records: Engine) -> None:
    sign_in(client, kc)
    count = post(client, COUNTS, SCHEDULED, 201).json()
    assert count["status"] == "planned"
    route = count_route(count["id"])
    post(client, route, {"status": "submitted"}, 409)
    sign_in(client, kc, **TEACHER)
    post(client, route, {"status": "counting"}, 200)
    body = line(count["id"])
    assert_field(post(client, LINES, {**body, "note": None}, 422), "note")
    first = post(client, LINES, body, 201).json()
    assert (first["expectedQuantity"], first["variance"]) == (7, -2)
    post(client, LINES, line(count["id"]), 409)
    zero = line(count["id"], stockItemId=OTHER, countedQuantity=0, note=None)
    assert post(client, LINES, zero, 201).json()["expectedQuantity"] == 0
    submit = {"status": "submitted"}
    post(client, route, submit, 200)
    post(client, LINES, line(count["id"], stockItemId=OTHER), 409)
    assert post(client, LINES, body, 200).json() == first
    approve, cancel = {"status": "approved"}, {"status": "cancelled"}
    post(client, route, approve, 403)
    post(client, route, cancel, 403)
    sign_in(client, kc)
    key = str(uuid4())
    approved = post(client, route, approve, 200, key=key).json()
    assert approved["approvedByStaffProfileId"] == PRIYA
    assert post(client, route, approve, 200, key=key).json() == approved
    assert stock(records) == {(STORE, ITEM): 5}
    with records.connect() as conn:
        assert conn.execute(
            text("SELECT stock_item_id, quantity, reason FROM stock_movements WHERE kind='count_correction'")
        ).all() == [(ITEM, -2, "count")]
    cancel_route = count_route("m57-ls-empty")
    cancel_key = str(uuid4())
    post(client, cancel_route, cancel, 200, key=cancel_key)
    # Remove manage while retaining count access, then replay with the same user and same key.
    with records.begin() as conn:
        removed = (
            conn.execute(
                text(
                    "DELETE FROM role_permissions WHERE tenant_id='ten-ls' AND permission_code='m57.inventory.manage' "
                    "RETURNING tenant_id, role_id, permission_code"
                )
            )
            .mappings()
            .all()
        )
    try:
        assert removed
        post(client, route, approve, 403, key=key)
        post(client, cancel_route, cancel, 403, key=cancel_key)
    finally:
        with records.begin() as conn:
            conn.execute(
                text(
                    "INSERT INTO role_permissions (tenant_id, role_id, permission_code) "
                    "VALUES (:tenant_id, :role_id, :permission_code)"
                ),
                [dict(row) for row in removed],
            )


def test_self_approval_and_atomic_correction(client: TestClient, kc: FakeKeycloak, records: Engine) -> None:
    sign_in(client, kc)
    route = count_route("m57-ls-count")
    post(client, MOVES, move(stockItemId=OTHER), 201)
    post(client, LINES, line("m57-ls-count", stockItemId=OTHER, countedQuantity=0), 201)
    with records.begin() as conn:
        conn.execute(text("UPDATE stock_count_lines SET counted_quantity=8, variance=1 WHERE id='m57-ls-count-line'"))
    post(client, route, {"status": "submitted"}, 200)
    post(client, route, {"status": "approved"}, 409)
    with records.begin() as conn:
        conn.execute(
            text("UPDATE stock_counts SET submitted_by_staff_profile_id='rp-ls-arjun-staff' WHERE id='m57-ls-count'")
        )
    post(client, LINES, line("m57-ls-count"), 409)
    post(client, MOVES, move(kind="issue", stockItemId=OTHER), 201)
    post(client, route, {"status": "approved"}, 409)
    with records.connect() as conn:
        assert conn.scalar(text("SELECT status FROM stock_counts WHERE id='m57-ls-count'")) == "submitted"
        assert conn.scalar(text("SELECT count(*) FROM stock_movements WHERE kind='count_correction'")) == 0
    assert stock(records) == {(STORE, ITEM): 7, (STORE, OTHER): 0}


def test_online_writes_and_actor_scoped_keys(client: TestClient, kc: FakeKeycloak, records: Engine) -> None:
    sign_in(client, kc)
    assert_field(post(client, REORDER, {"decision": "edited", "decidedQuantity": None}, 422), "decidedQuantity")
    body = {"decision": "edited", "decidedQuantity": 30}
    decided = post(client, REORDER, body, 200).json()
    assert (decided["aiGenerated"], decided["decidedQuantity"], decided["decidedByStaffProfileId"]) == (True, 30, PRIYA)
    post(client, REORDER, body, 409)
    assert_field(post(client, ASSET, {"status": "disposed", "disposedOn": "2020-01-01"}, 422), "disposedOn")
    disposed = post(client, ASSET, {"status": "disposed", "disposedOn": "2026-12-10"}, 200).json()
    assert disposed["status"] == "disposed"
    post(client, ASSET, {"status": "in_use", "disposedOn": None}, 409)
    route, key = count_route("m57-ls-count"), str(uuid4())
    submit = {"status": "submitted"}
    post(client, route, submit, 200, key=key)
    sign_in(client, kc, **TEACHER)
    post(client, route, submit, 409, key=key)


def test_guard_order_and_body_references(client: TestClient, kc: FakeKeycloak, records: Engine) -> None:
    sign_in(client, kc)
    route = count_route("m57-ls-count")
    for target in (MOVES, COUNTS, LINES, route, ASSET, REORDER):
        assert_field(post(client, target, {}, 400, key=None), "Idempotency-Key")
        response = post(client, target, {"bad": True}, 422)
        assert response.json()["error"]["details"]
    for target, body in (
        (count_route("m57-rv-count"), {"status": "submitted"}),
        ("assets/m57-rv-mid/status", {"status": "lost", "disposedOn": None}),
        ("stock-reorder-suggestions/m57-rv-suggestion/decision", {"decision": "rejected", "decidedQuantity": None}),
    ):
        post(client, target, body, 404)
    for bad, field in (
        (move(storeId="m57-rv-store"), "storeId"),
        (move(stockItemId="m57-rv-item"), "stockItemId"),
        (move(kind="transfer_out", counterpartStoreId="m57-rv-annex"), "counterpartStoreId"),
        (move(kind="issue", issuedToStaffProfileId="rp-rv-helen-staff"), "issuedToStaffProfileId"),
        (move(occurredAt="2099-12-10T00:00:00Z"), "occurredAt"),
        (move(occurredAt="2025-01-15T20:30:00+00:00"), "occurredAt"),
    ):
        assert_field(post(client, MOVES, bad, 422), field)
    assert_field(post(client, COUNTS, {**SCHEDULED, "storeId": "m57-rv-store"}, 422), "storeId")
    assert_field(post(client, LINES, line("m57-rv-count"), 422), "stockCountId")
    assert_field(post(client, LINES, line("m57-ls-count", stockItemId="m57-rv-item"), 422), "stockItemId")
    assert_field(
        post(client, LINES, line("m57-ls-count", stockItemId=OTHER, countedAt="2099-01-01T00:00Z"), 422), "countedAt"
    )
    assert post(client, MOVES, move(clientId=str(CLIENT_ID), storeId="m57-rv-store"), 200).json()["quantity"] == 7
    with records.begin() as conn:
        conn.execute(text("UPDATE inventory_stores SET active=false WHERE id='m57-ls-annex'"))
    assert_field(post(client, MOVES, move(kind="transfer_out", counterpartStoreId=ANNEX), 422), "counterpartStoreId")
    assert_field(post(client, COUNTS, {**SCHEDULED, "storeId": ANNEX}, 422), "storeId")
    sign_in(client, kc, **GUARDIAN)
    post(client, LINES, {}, 403, key=None)
    sign_in(client, kc, **TEACHER)
    post(client, MOVES, {}, 403, key=None)
    sign_in(client, kc)
    with records.begin() as conn:
        conn.execute(text("UPDATE entitlements SET enabled=false WHERE tenant_id='ten-ls' AND module_id='M57'"))
    try:
        assert post(client, MOVES, {}, 403, key=None).json()["error"]["code"] == "module_disabled"
    finally:
        with records.begin() as conn:
            conn.execute(text("UPDATE entitlements SET enabled=true WHERE tenant_id='ten-ls' AND module_id='M57'"))
    with records.begin() as conn:
        conn.execute(text("UPDATE role_profiles SET effective_to=effective_from WHERE id=:id"), {"id": PRIYA})
    try:
        post(client, MOVES, {}, 403, key=None)
    finally:
        with records.begin() as conn:
            conn.execute(text("UPDATE role_profiles SET effective_to=NULL WHERE id=:id"), {"id": PRIYA})
