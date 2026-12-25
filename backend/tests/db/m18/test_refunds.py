"""Refunds and receipts (NEX-807): what is left of a payment, the steps, places, families and the encrypted reason."""

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from tests.db.auth_fixtures import sign_in
from tests.db.m18.test_fees import API, PAY, TEACHER, csrf, guardian
from tests.db.m18.test_fees import fees as fees
from tests.db.m18.test_fees import m13_vault as m13_vault
from tests.db.m18.test_setup import PRIVATE, Api
from tests.fake_keycloak import FakeKeycloak


@pytest.fixture
def clean(fees: Engine) -> Iterator[Engine]:
    try:
        yield fees
    finally:
        with fees.begin() as conn:
            conn.execute(text("DELETE FROM fee_refunds WHERE tenant_id = 'ten-ls' AND id LIKE 'ref\\_%'"))


def test_refund_steps(client: TestClient, kc: FakeKeycloak, clean: Engine) -> None:
    sign_in(client, kc)
    api = Api(client)
    body = {"paymentId": "m18-pay-old", "amount": 50, "reason": PRIVATE}
    # 50 of the 100 are already asked for by `m18-ref`.
    assert api.refused("POST", "fee-refunds", {**body, "amount": 51}, 400) == "amount"
    assert api.refused("POST", "fee-refunds", {**body, "paymentId": "nope"}, 400) == "paymentId"
    made = api("POST", "fee-refunds", body, 201)
    assert (made["status"], made["reason"], made["decidedAt"]) == ("requested", PRIVATE, None)
    assert api.refused("POST", "fee-refunds", {**body, "amount": 1}, 400) == "amount"
    path = f"fee-refunds/{made['id']}/decide"
    assert api.refused("POST", path, {"status": "paid"}, 409) == "status"
    assert api.refused("POST", path, {"status": "requested"}, 400) == "status"
    done = api("POST", path, {"status": "approved"}, 200)
    assert done["decidedByStaffProfileId"] == "rp-ls-priya-staff"
    assert api("GET", "fee-payments/m18-pay-old/receipt", None, 200)["refunded"] == 0
    assert api("POST", path, {"status": "paid"}, 200)["status"] == "paid"
    assert api.refused("POST", path, {"status": "rejected"}, 409) == "status"
    assert api("GET", "fee-payments/m18-pay-old/receipt", None, 200)["refunded"] == 50
    # A rejected request frees its amount.
    api("POST", "fee-refunds/m18-ref/decide", {"status": "rejected"}, 200)
    api("POST", "fee-refunds", body, 201)
    with clean.connect() as conn:
        assert PRIVATE not in str(conn.execute(text("SELECT reason FROM fee_refunds")).all())
        audits = conn.execute(text("SELECT action, changes::text FROM audit_events WHERE action LIKE 'm18.%'")).all()
        assert conn.scalar(text("SELECT paid FROM fee_invoices WHERE id = 'm18-inv2'")) == 500
    assert {"m18.feeRefund.requested", "m18.feeRefund.approved", "m18.feeRefund.paid"} <= {a for a, _ in audits}
    assert PRIVATE not in str(audits)


def test_receipt_and_who_may_see_it(client: TestClient, kc: FakeKeycloak, clean: Engine) -> None:
    sign_in(client, kc)
    api = Api(client)
    paid = client.post(API + "fee-payments", json=PAY, headers=csrf(client)).json()
    path = f"fee-payments/{paid['id']}/receipt"
    res = client.get(API + path)
    assert res.headers["cache-control"] == "private, no-store"
    shown = res.json()
    assert shown["payment"]["receiptNumber"] == paid["receiptNumber"]
    assert {(r["invoiceNumber"], r["amount"]) for r in shown["lines"]} == {("m18-inv2", 1500), ("m18-inv1", 500)}
    assert all(r["learnerName"] and r["learnerNumber"] == "m18-a" for r in shown["lines"])
    assert api("GET", "fee-payments/m18-pay-old/receipt", None, 200)["lines"][0]["amount"] == 100
    api("GET", "fee-payments/nope/receipt", None, 404)
    with clean.begin() as conn:  # as a payment from before 0135, whose split was not kept
        conn.execute(text("DELETE FROM fee_payment_allocations WHERE payment_id = :id"), {"id": paid["id"]})
    shown = client.get(API + path).json()
    assert [r["amount"] for r in shown["lines"]] == [None, None]
    guardian(client, kc, clean)
    assert client.get(API + path).json()["lines"] == shown["lines"]
    api("GET", "fee-payments/m18-pay-old/receipt", None, 404)  # another family's
    api("POST", "fee-refunds", {"paymentId": paid["id"], "amount": 1, "reason": "x"}, 403)
    sign_in(client, kc, **TEACHER)
    api("GET", path, None, 403)


def test_only_fee_staff_of_the_place(client: TestClient, kc: FakeKeycloak, clean: Engine) -> None:
    sign_in(client, kc)
    api = Api(client)
    with clean.begin() as conn:
        before = conn.execute(
            text("SELECT id, scope_kind, scope_target_id FROM role_assignments WHERE user_id = 'usr-ls-priya'")
        ).all()
        conn.execute(
            text(
                "UPDATE role_assignments SET scope_kind = 'campus', scope_target_id = 'cmp-ls-main' "
                "WHERE user_id = 'usr-ls-priya'"
            )
        )
    try:
        body = {"paymentId": "m18-pay-old", "amount": 1, "reason": "x"}
        assert api.refused("POST", "fee-refunds", body, 400) == "paymentId"
        api("POST", "fee-refunds/m18-ref/decide", {"status": "approved"}, 404)
        api("POST", "fee-invoices/m18-inv1/void", None, 404)
    finally:
        with clean.begin() as conn:
            for row in before:
                conn.execute(
                    text("UPDATE role_assignments SET scope_kind = :k, scope_target_id = :t WHERE id = :id"),
                    {"k": row.scope_kind, "t": row.scope_target_id, "id": row.id},
                )
