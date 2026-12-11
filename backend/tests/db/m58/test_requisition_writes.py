"""Exercise M58 writes through the API as nexus_app on PostgreSQL."""

from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from httpx2 import Response
from sqlalchemy import Engine, select, text

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from tests.db.auth_fixtures import sign_in
from tests.db.m58 import COMPARISONS, PRIYA, QUOTES, REQUISITIONS
from tests.db.m58.test_procurement import API, TEACHER
from tests.db.m58.test_procurement import procurement as procurement
from tests.fake_keycloak import FakeKeycloak

REQ = "purchase-requisitions"
QUOTE = "vendor-quotes"
AI = "procurement-quote-comparisons"
SUBMIT = {"status": "submitted"}
CANCEL = {"status": "cancelled"}
APPROVE = {"decision": "approved"}
REQ_A = "m58-ls-req-a"
REQ_B = "m58-ls-req-b"
COMPARE = "m58-ls-comparison"
PURPOSE = "NEX-472 test materials"
REF = "NEX-472-TEST-QUOTE"
LINE = {"lineNo": 1, "stockItemId": None, "description": "Paper", "quantity": 2, "estimatedUnitCost": 100}
CREATE = {"purpose": PURPOSE, "currency": "INR", "lines": [LINE]}
QUOTE_LINES: list[dict[str, int | None]] = [
    {"lineNo": 1, "unitPrice": 500, "leadTimeDays": None},
    {"lineNo": 2, "unitPrice": 100, "leadTimeDays": 2},
]
QUOTE_BODY = {
    "requisitionId": REQ_A,
    "vendorId": "m58-ls-vendor-a",
    "quoteRef": REF,
    "validUntil": "2099-12-31",
    "lines": QUOTE_LINES,
}


@pytest.fixture
def records(procurement: Engine) -> Iterator[Engine]:
    with procurement.begin() as conn:
        conn.execute(REQUISITIONS.update().where(REQUISITIONS.c.id == REQ_A).values(number="PR-LS-001"))
        conn.execute(REQUISITIONS.update().where(REQUISITIONS.c.id == REQ_B).values(number="PR-LS-003"))
        conn.execute(
            text(
                "INSERT INTO stock_items (id, tenant_id, sku, name, unit, reorder_level, "
                "reorder_quantity, unit_cost, currency, active) VALUES "
                "('m58-ls-stock', 'ten-ls', 'NEX-472', 'Paper', 'each', 0, 0, 0, 'INR', false), "
                "('m58-rv-stock', 'ten-rv', 'NEX-472', 'Paper', 'each', 0, 0, 0, 'GBP', true)"
            )
        )
    try:
        yield procurement
    finally:
        with procurement.begin() as conn:
            conn.execute(QUOTES.delete().where(QUOTES.c.quote_ref == REF))
            conn.execute(REQUISITIONS.delete().where(REQUISITIONS.c.purpose == PURPOSE))
            conn.execute(text("DELETE FROM stock_items WHERE id IN ('m58-ls-stock', 'm58-rv-stock')"))


def request(client: TestClient, path: str, data: object, key: str | None = None) -> Response:
    headers = {CSRF_HEADER: client.cookies[CSRF_COOKIE]}
    if key is not None:
        headers["Idempotency-Key"] = key
    return client.post(API + path, json=data, headers=headers)


def post(
    client: TestClient, path: str, data: object, status: int, *, key: str | None = None, field: str | None = None
) -> Response:
    response = request(client, path, data, key or str(uuid4()))
    assert response.status_code == status, response.text
    if field is not None:
        assert [detail["path"] for detail in response.json()["error"]["details"]] == [field]
    return response


def test_requester_scope_lifecycle_and_replay(client: TestClient, kc: FakeKeycloak, records: Engine) -> None:
    sign_in(client, kc, **TEACHER)
    body = {**CREATE, "lines": [{**LINE, "stockItemId": "m58-ls-stock"}]}
    key = str(uuid4())
    created = post(client, REQ, body, 201, key=key).json()
    row_id = created["id"]
    assert created["institutionId"] == "ins-ls" and created["number"] == "PR-LS-002"
    assert created["status"] == "draft" and created["submittedAt"] is None
    assert created["requestedByStaffProfileId"] == "rp-ls-arjun-staff"
    retry = post(client, REQ, body, 201, key=key)
    assert retry.headers["Idempotent-Replay"] == "true" and retry.json() == created
    post(client, REQ, {**body, "purpose": "Different body"}, 409, key=key)
    status_path = f"{REQ}/{row_id}/status"
    submitted = post(client, status_path, SUBMIT, 200).json()
    assert submitted["status"] == "submitted" and submitted["submittedAt"] is not None
    post(client, status_path, SUBMIT, 409)
    cancelled = post(client, status_path, CANCEL, 200).json()
    assert cancelled["status"] == "cancelled" and cancelled["submittedAt"] == submitted["submittedAt"]
    post(client, status_path, CANCEL, 409)
    post(client, f"{REQ}/{REQ_B}/status", {}, 404)
    for path in (f"{REQ}/{REQ_A}/decision", QUOTE, f"{AI}/{COMPARE}/decision"):
        post(client, path, {}, 403)

    sign_in(client, kc)
    other = post(client, REQ, body, 201, key=key)
    assert "Idempotent-Replay" not in other.headers
    own_id = other.json()["id"]
    assert own_id != row_id and other.json()["requestedByStaffProfileId"] == PRIYA
    draft_cancel = post(client, f"{REQ}/{own_id}/status", CANCEL, 200).json()
    assert draft_cancel["submittedAt"] == draft_cancel["updatedAt"]
    with records.connect() as conn:
        audit = conn.execute(
            text("SELECT action, changes FROM audit_events WHERE target_id = :id"), {"id": row_id}
        ).all()
    assert sorted(action for action, _ in audit) == [
        "m58.purchaseRequisition.cancelled",
        "m58.purchaseRequisition.created",
        "m58.purchaseRequisition.submitted",
    ]
    assert all(set(change) == {"field", "sensitive"} for _, changes in audit for change in changes)


def test_authorization_order_and_input_errors(client: TestClient, kc: FakeKeycloak, records: Engine) -> None:
    sign_in(client, kc, **TEACHER)
    missing = request(client, REQ, {})
    assert missing.status_code == 400 and missing.json()["error"]["details"][0]["path"] == "Idempotency-Key"
    post(client, REQ, {**CREATE, "currency": "ZZZ"}, 422, field="currency")
    post(client, REQ, {**CREATE, "lines": [LINE, LINE]}, 422, field="lines")
    post(client, REQ, {**CREATE, "lines": [{**LINE, "quantity": True}]}, 422, field="lines.0.quantity")
    post(client, REQ, {**CREATE, "lines": [{**LINE, "stockItemId": "m58-rv-stock"}]}, 422, field="lines.0.stockItemId")
    with records.begin() as conn:
        conn.execute(text("UPDATE role_profiles SET status = 'inactive' WHERE id = 'rp-ls-arjun-staff'"))
    try:
        assert request(client, REQ, {}).status_code == 403
        post(client, REQ, CREATE, 403)
    finally:
        with records.begin() as conn:
            conn.execute(text("UPDATE role_profiles SET status = 'active' WHERE id = 'rp-ls-arjun-staff'"))
    with records.begin() as conn:
        conn.execute(text("UPDATE entitlements SET enabled = false WHERE tenant_id = 'ten-ls' AND module_id = 'M58'"))
    try:
        disabled = post(client, REQ, CREATE, 403)
        assert disabled.json()["error"]["code"] == "module_disabled"
    finally:
        with records.begin() as conn:
            conn.execute(
                text("UPDATE entitlements SET enabled = true WHERE tenant_id = 'ten-ls' AND module_id = 'M58'")
            )


def test_manager_decisions_and_cross_tenant_paths(client: TestClient, kc: FakeKeycloak, records: Engine) -> None:
    sign_in(client, kc)
    for path in (f"{REQ}/m58-rv-req-a/status", f"{REQ}/m58-rv-req-a/decision", f"{AI}/m58-rv-comparison/decision"):
        post(client, path, {}, 404)
    post(client, f"{REQ}/{REQ_A}/status", SUBMIT, 403)
    post(client, f"{REQ}/{REQ_B}/decision", APPROVE, 409)
    post(client, f"{REQ}/{REQ_B}/status", SUBMIT, 200)
    post(client, f"{REQ}/{REQ_B}/decision", APPROVE, 409)
    with records.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO role_profiles (id, tenant_id, person_id, institution_id, kind, status, effective_from) "
                "SELECT 'zz-m58-priya-staff', tenant_id, person_id, institution_id, kind, status, effective_from "
                "FROM role_profiles WHERE id = :id"
            ),
            {"id": PRIYA},
        )
        conn.execute(
            REQUISITIONS.update()
            .where(REQUISITIONS.c.id == REQ_B)
            .values(requested_by_staff_profile_id="zz-m58-priya-staff")
        )
    try:
        post(client, f"{REQ}/{REQ_B}/decision", APPROVE, 409)
        assert post(client, f"{REQ}/{REQ_B}/status", CANCEL, 200).json()["status"] == "cancelled"
    finally:
        with records.begin() as conn:
            conn.execute(
                REQUISITIONS.update().where(REQUISITIONS.c.id == REQ_B).values(requested_by_staff_profile_id=PRIYA)
            )
            conn.execute(text("DELETE FROM role_profiles WHERE id = 'zz-m58-priya-staff'"))
    decision = f"{REQ}/{REQ_A}/decision"
    post(client, decision, {"decision": "rejected"}, 422, field="note")
    rejected = post(client, decision, {"decision": "rejected", "note": "  Try next term  "}, 200).json()
    assert rejected["decisionNote"] == "Try next term" and rejected["decidedByStaffProfileId"] == PRIYA
    assert rejected["decidedAt"] >= rejected["submittedAt"]
    post(client, decision, APPROVE, 409)


def test_quotes_and_ai_comparison(client: TestClient, kc: FakeKeycloak, records: Engine) -> None:
    sign_in(client, kc)
    post(client, QUOTE, {**QUOTE_BODY, "requisitionId": "m58-rv-req-a"}, 422, field="requisitionId")
    post(client, QUOTE, {**QUOTE_BODY, "vendorId": "m58-rv-vendor-a"}, 422, field="vendorId")
    post(client, QUOTE, QUOTE_BODY, 409)
    assert post(client, f"{REQ}/{REQ_A}/decision", APPROVE, 200).json()["status"] == "approved"
    post(client, QUOTE, {**QUOTE_BODY, "vendorId": "m58-ls-vendor-b"}, 409)
    post(client, QUOTE, {**QUOTE_BODY, "validUntil": "2001-01-01"}, 422, field="validUntil")
    post(client, QUOTE, {**QUOTE_BODY, "validUntil": "2099-02-29"}, 422, field="validUntil")
    post(client, QUOTE, {**QUOTE_BODY, "lines": QUOTE_LINES[:1]}, 422, field="lines")
    wrong_line = {**QUOTE_LINES[0], "lineNo": 3}
    post(client, QUOTE, {**QUOTE_BODY, "lines": [wrong_line, QUOTE_LINES[1]]}, 422, field="lines")
    overflow = {**QUOTE_LINES[0], "unitPrice": 9_007_199_254_740_991}
    post(client, QUOTE, {**QUOTE_BODY, "lines": [overflow, QUOTE_LINES[1]]}, 422, field="lines")
    key = str(uuid4())
    quote = post(client, QUOTE, QUOTE_BODY, 201, key=key).json()
    assert quote["totalAmount"] == 1300 and quote["currency"] == "INR" and quote["fileId"] is None
    assert quote["receivedAt"] == quote["createdAt"]
    assert post(client, QUOTE, QUOTE_BODY, 201, key=key).json() == quote
    path = f"{AI}/{COMPARE}/decision"
    recommended, alternative = "m58-ls-quote-a", "m58-ls-quote-b"
    post(client, path, {"decision": "accepted", "chosenQuoteId": alternative}, 422, field="chosenQuoteId")
    post(client, path, {"decision": "overridden"}, 422, field="chosenQuoteId")
    with records.begin() as conn:
        other = "m58-ls-quote-other-req"
        template = conn.execute(select(QUOTES).where(QUOTES.c.id == alternative)).mappings().one()
        conn.execute(QUOTES.insert(), dict(template, id=other, requisition_id=REQ_B))
        conn.execute(
            COMPARISONS.update()
            .where(COMPARISONS.c.id == COMPARE)
            .values(ranked_quote_ids=[recommended, alternative, other, "m58-rv-quote-b"])
        )
    for choice in (recommended, quote["id"], other, "m58-rv-quote-b"):
        post(client, path, {"decision": "overridden", "chosenQuoteId": choice}, 422, field="chosenQuoteId")
    decision = post(client, path, {"decision": "overridden", "chosenQuoteId": alternative}, 200).json()
    assert decision["aiGenerated"] is True and decision["chosenQuoteId"] == alternative
    assert decision["decidedByStaffProfileId"] == PRIYA
    post(client, path, {"decision": "accepted"}, 409)


@pytest.mark.usefixtures("records")
def test_concurrent_numbers(client: TestClient, kc: FakeKeycloak) -> None:
    sign_in(client, kc)
    barrier = Barrier(2)

    def raise_requisition(_: int) -> str:
        barrier.wait(timeout=10)
        number: str = post(client, REQ, CREATE, 201).json()["number"]
        return number

    with ThreadPoolExecutor(2) as pool:
        assert set(pool.map(raise_requisition, range(2))) == {"PR-LS-002", "PR-LS-004"}


def test_requisition_number_exhaustion(client: TestClient, kc: FakeKeycloak, records: Engine) -> None:
    sign_in(client, kc)
    with records.begin() as conn:
        template = conn.execute(select(REQUISITIONS).where(REQUISITIONS.c.id == REQ_A)).mappings().one()
        conn.execute(
            REQUISITIONS.insert(),
            [
                dict(template, id=f"m58-nex-472-{number}", number=f"PR-LS-{number:03d}", purpose=PURPOSE)
                for number in range(1, 1000)
                if number not in {1, 3}
            ],
        )
    post(client, REQ, CREATE, 409)
