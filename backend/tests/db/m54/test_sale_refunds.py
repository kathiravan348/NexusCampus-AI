"""Refunds and voids of till sales: limits, wallet credit, locks, grants and audit."""

from collections.abc import Iterator, Mapping
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from threading import Barrier
from typing import Any, cast
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, text
from sqlalchemy.exc import ProgrammingError

from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.db.m54.test_canteen import canteen_db as canteen_db
from tests.db.m54.test_preorder_collection import Till
from tests.db.m60 import API, TEACHER
from tests.fake_keycloak import FakeKeycloak

ITEM = "m54-ten-nb-item"
TABLES = ("pos_sale_refund_lines", "pos_sale_refunds")
VOID = {"kind": "void", "reason": "duplicate"}


def back(quantity: int = 1, price: int = 100, item: str = ITEM) -> dict[str, Any]:
    lines = [{"itemId": item, "unitPrice": price, "quantity": quantity}]
    return {"kind": "refund", "reason": "wrong_item", "lines": lines}


class Desk(Till):
    """The till fixture plus a manager who corrects its sales."""

    def sale(self, quantity: int = 2, **changes: Any) -> str:
        lines = [{"itemId": ITEM, "quantity": quantity, "unitPrice": 100}]
        now = datetime.now(UTC).isoformat().replace("+00:00", "Z")
        body = {"lines": lines, "total": quantity * 100, "payment": "wallet", "at": now, **changes}
        return cast(str, self.sell(201, **body)["id"])

    def post(self, sale: str, body: Mapping[str, Any], key: str | None = None) -> Any:
        return self.client.post(
            f"{API}pos-sales/{sale}/refunds", json=body, headers={"Idempotency-Key": key or str(uuid4())}
        )

    def refund(self, sale: str, body: Mapping[str, Any]) -> dict[str, Any]:
        response = self.post(sale, body)
        assert response.status_code == 201, response.text
        return cast(dict[str, Any], response.json())

    def rejected(self, status: int, sale: str, body: Mapping[str, Any]) -> None:
        """A rejected correction writes no refund and no wallet entry."""
        before = self.rows()
        assert self.post(sale, body).status_code == status
        assert self.rows() == before

    def rows(self) -> tuple[int, int, int]:
        with self.db.connect() as conn:
            refunds = conn.execute(text("SELECT count(*) FROM pos_sale_refunds")).scalar_one()
        return (*self.counts(), refunds)

    def balance(self) -> int:
        with self.db.connect() as conn:
            total = conn.scalar(text("SELECT sum(amount)::bigint FROM wallet_entries WHERE wallet_id = 'm54-wallet'"))
        return cast(int, total)


@pytest.fixture
def desk(client: TestClient, kc: FakeKeycloak, canteen_db: Engine) -> Iterator[Desk]:
    try:
        yield Desk(client, kc, canteen_db)
    finally:
        with canteen_db.begin() as conn:
            for table in TABLES:
                conn.execute(text(f"ALTER TABLE {table} DISABLE TRIGGER {table}_append_only"))
                conn.execute(text(f"DELETE FROM {table}"))  # noqa: S608
                conn.execute(text(f"ALTER TABLE {table} ENABLE TRIGGER {table}_append_only"))


def test_partial_refund_credits_the_wallet(desk: Desk) -> None:
    sale = desk.sale()
    before = desk.balance()
    key = str(uuid4())
    first = desk.post(sale, back(), key)
    assert first.status_code == 201, first.text
    row = first.json()
    assert (row["saleId"], row["kind"], row["total"], row["currency"]) == (sale, "refund", 100, "INR")
    assert desk.balance() == before + 100
    with desk.db.connect() as conn:
        entry = conn.execute(
            text("SELECT id, kind, amount, source_module FROM wallet_entries WHERE source_ref_id = :id"),
            {"id": row["id"]},
        ).one()
        audit = conn.execute(
            text("SELECT target_type, action, changes::text FROM audit_events WHERE target_id = :id"), {"id": row["id"]}
        ).one()
        assert conn.scalar(text("SELECT total FROM pos_sales WHERE id = :id"), {"id": sale}) == 200
    assert tuple(entry) == (row["walletEntryId"], "refund", 100, "M54")
    assert tuple(audit[:2]) == ("posSaleRefund", "m54.menu.manage")
    assert "Rice" not in audit[2] and ITEM not in audit[2] and desk.profile not in audit[2] and "100" not in audit[2]

    replay = desk.post(sale, back(), key)
    assert replay.json() == row
    assert desk.balance() == before + 100
    desk.rejected(409, sale, back(2))
    desk.rejected(409, sale, back(price=99))
    desk.rejected(409, sale, back(item="unknown"))
    desk.rejected(409, sale, VOID)
    desk.refund(sale, back())
    desk.rejected(409, sale, back())
    listed = desk.client.get(API + "pos-sale-refunds", params={"saleId": sale}).json()
    assert (listed["total"], listed["items"][1]) == (2, row)
    assert desk.client.get(API + "pos-sale-refunds?saleId=other").json()["total"] == 0


def test_void_once_on_the_same_day(desk: Desk) -> None:
    sale = desk.sale()
    before = desk.balance()
    row = desk.refund(sale, VOID)
    assert (row["total"], row["lines"]) == (200, [{"itemId": ITEM, "quantity": 2, "unitPrice": 100}])
    assert desk.balance() == before + 200
    desk.rejected(409, sale, VOID)
    desk.rejected(409, sale, back())
    old = desk.sale(at=(datetime.now(UTC) - timedelta(days=2)).isoformat().replace("+00:00", "Z"))
    desk.rejected(409, old, VOID)
    desk.refund(old, back())


def test_payments_without_a_wallet_entry(desk: Desk) -> None:
    before = desk.balance()
    assert desk.refund(desk.sale(payment="cash"), back())["walletEntryId"] is None
    with desk.db.begin() as conn:
        conn.execute(
            text("""
                INSERT INTO meal_plans (id, tenant_id, learner_id, name, services, starts_on, ends_on, price,
                    currency, status)
                VALUES ('m54-plan', 'ten-nb', :learner, 'Lunch', ARRAY['lunch'], current_date - 5, current_date + 5,
                    0, 'INR', 'active')
            """),
            {"learner": desk.learner},
        )
    plan = desk.sale(payment="meal_plan")
    desk.rejected(409, plan, back())
    assert desk.refund(plan, VOID)["walletEntryId"] is None
    free = desk.sale(lines=[{"itemId": ITEM, "quantity": 1, "unitPrice": 0}], total=0, payment="cash")
    assert desk.refund(free, VOID)["total"] == 0
    assert desk.balance() == before


def test_refund_gives_the_daily_limit_back(desk: Desk) -> None:
    desk.limit(200, None)
    sale = desk.sale()
    line = {"lines": [{"itemId": ITEM, "quantity": 1, "unitPrice": 100}], "total": 100, "payment": "wallet"}
    now = datetime.now(UTC).isoformat().replace("+00:00", "Z")
    desk.refuse(409, **line, at=now)
    desk.refund(sale, back())
    desk.sell(201, **line, at=now)


def test_frozen_wallet_is_still_credited(desk: Desk) -> None:
    sale = desk.sale()
    with desk.db.begin() as conn:
        conn.execute(text("UPDATE wallets SET status = 'frozen' WHERE id = 'm54-wallet'"))
    before = desk.balance()
    desk.refund(sale, VOID)
    assert desk.balance() == before + 200


def test_concurrent_voids(desk: Desk) -> None:
    sale = desk.sale()
    before = desk.balance()
    start = Barrier(2)

    def void(_: int) -> int:
        start.wait(timeout=10)
        return cast(int, desk.post(sale, VOID).status_code)

    with ThreadPoolExecutor(2) as pool:
        assert sorted(pool.map(void, range(2))) == [201, 409]
    assert desk.balance() == before + 200


def test_input_scope_and_permission(desk: Desk, kc: FakeKeycloak) -> None:
    sale = desk.sale()
    line = back()["lines"][0]
    for body in (
        {**VOID, "lines": [line]},
        {**VOID, "reason": "Free text"},
        {"kind": "refund", "reason": "other"},
        {**back(), "lines": []},
        {**back(), "lines": [line, line]},
        {**back(), "walletId": "m54-wallet"},
    ):
        desk.rejected(422, sale, body)
    desk.rejected(404, "missing", VOID)
    with desk.db.begin() as conn:
        conn.execute(
            text("""
                INSERT INTO pos_sales (id, tenant_id, campus_id, buyer_kind, total, currency, payment, at, client_id,
                    recorded_by_staff_profile_id)
                SELECT 'm54-foreign', 'ten-rv', m.campus_id, 'guest', 0, 'INR', 'cash', now(), gen_random_uuid(), p.id
                FROM daily_menus m JOIN role_profiles p ON p.tenant_id = m.tenant_id AND p.kind = 'staff'
                WHERE m.id = 'm54-ten-rv-menu' ORDER BY p.id LIMIT 1
            """)
        )
    desk.rejected(404, "m54-foreign", VOID)
    assert desk.client.post(f"{API}pos-sales/{sale}/refunds", json=VOID).status_code == 422
    sign_in(desk.client, kc, **TEACHER)
    desk.rejected(403, sale, VOID)
    assert desk.client.get(API + "pos-sale-refunds").status_code == 403


def test_append_only_and_tenant_scope(desk: Desk, test_db: DbUrls) -> None:
    desk.refund(desk.sale(), VOID)
    changes = [
        statement
        for table, column in (("pos_sale_refunds", "total"), ("pos_sale_refund_lines", "quantity"))
        for statement in (
            f"UPDATE {table} SET {column} = 1",  # noqa: S608
            f"DELETE FROM {table}",  # noqa: S608
            f"TRUNCATE {table} CASCADE",
        )
    ]
    app = create_engine(test_db.app_url)
    try:
        for engine in (app, desk.db):
            for statement in changes:
                with pytest.raises(ProgrammingError), engine.begin() as conn:
                    conn.execute(text("SELECT set_config('app.tenant_id', 'ten-nb', true)"))
                    conn.execute(text(statement))
        for tenant, expected in (("ten-nb", 1), ("ten-rv", 0)):
            with app.begin() as conn:
                conn.execute(text("SELECT set_config('app.tenant_id', :tenant, true)"), {"tenant": tenant})
                for table in TABLES:
                    count = conn.scalar(text(f"SELECT count(*) FROM {table}"))  # noqa: S608
                    assert count == expected
    finally:
        app.dispose()
