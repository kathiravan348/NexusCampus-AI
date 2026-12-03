"""Real circulation writes, including deny order, replay and hold transitions."""

import logging
from datetime import UTC, datetime
from typing import Any
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from nexus.modules.m39 import service
from tests.db.auth_fixtures import PRIYA
from tests.db.m39 import (
    API,
    ARJUN,
    CHILD,
    DESK,
    DIGITAL,
    FOREIGN,
    FOREIGN_RECORD,
    MANAGER,
    OTHER,
    REASON,
    STAFF,
    SUNITA,
    TITLE,
    as_user,
    post,
)
from tests.db.m39 import m39 as m39
from tests.fake_keycloak import FakeKeycloak


def issue_body(**fields: object) -> dict[str, object]:
    return {
        "clientId": str(uuid4()),
        "deviceId": None,
        "copyId": "m39-copy-desk",
        "borrowerProfileId": STAFF,
        "dueOn": "2026-12-13",
        **fields,
    }


def place_body(borrower: str = STAFF, record: str = DESK) -> dict[str, str]:
    return {"recordId": record, "borrowerProfileId": borrower}


def result(response: Any, status: int) -> dict[str, Any]:
    assert response.status_code == status, response.text
    return dict(response.json())


def invalid(response: Any, path: str) -> None:
    error = result(response, 422)["error"]
    assert error["code"] == "invalid_request"
    assert error["details"] == [{"path": path, "message": "Invalid library field"}]


def audits(engine: Engine, target: str, *actions: str) -> None:
    with engine.connect() as conn:
        rows = conn.execute(
            text("SELECT action, changes::text FROM audit_events WHERE target_id = :id ORDER BY seq"),
            {"id": target},
        ).all()
    assert [row.action for row in rows] == list(actions)
    assert all(row.changes == "[]" for row in rows)


def expire_replays(engine: Engine, email: str) -> None:
    with engine.begin() as conn:
        conn.execute(
            text("DELETE FROM idempotency_keys WHERE user_id = (SELECT id FROM users WHERE email = :email)"),
            {"email": email},
        )


def hold_state(client: TestClient) -> dict[str, tuple[str, int, str | None]]:
    response = result(client.get(API + "/holds"), 200)
    return {row["id"]: (row["status"], row["position"], row["readyUntil"]) for row in response["items"]}


def copy_status(client: TestClient) -> str:
    copies = result(client.get(API + "/library-copies", params={"recordId": DESK}), 200)["items"]
    return str(copies[0]["status"])


def test_issue_check_order_and_replays(client: TestClient, kc: FakeKeycloak, m39: Engine) -> None:
    as_user(client, kc, ARJUN)
    assert post(client, "/loans", None, "not JSON").status_code == 403
    as_user(client, kc)
    for copy in ("missing", "m39-copy-foreign"):
        assert post(client, "/loans", None, issue_body(copyId=copy)).status_code == 404
    for borrower in (FOREIGN, "missing"):
        body = issue_body(borrowerProfileId=borrower)
        missing_key = result(post(client, "/loans", None, body), 400)["error"]
        assert missing_key["details"][0]["path"] == "Idempotency-Key"
        invalid(post(client, "/loans", "issue-invalid", body), "borrowerProfileId")
    invalid(post(client, "/loans", "issue-invalid", "not JSON"), "body")
    invalid(post(client, "/loans", "issue-invalid", issue_body(dueOn="2026-02-30")), "dueOn")
    invalid(post(client, "/loans", "issue-invalid", issue_body(dueOn="2026-12-02")), "dueOn")
    invalid(post(client, "/loans", "issue-invalid", issue_body(dueOn="2027-04-03")), "dueOn")
    assert post(client, "/loans", "issue-unavailable", issue_body(copyId="m39-copy-staff")).status_code == 409

    body = issue_body(dueOn="2027-04-02")
    issued = result(post(client, "/loans", "issue", body), 201)
    assert (issued["issuedAt"], issued["dueOn"], issued["issuedByStaffProfileId"]) == (
        "2026-12-02T20:00:00Z",
        "2027-04-02",
        MANAGER,
    )
    assert issued["status"] == "active" and issued["borrowerKind"] == "staff" and issued["returnedAt"] is None
    assert copy_status(client) == "on_loan"
    assert result(post(client, "/loans", "issue", body), 201) == issued
    assert post(client, "/loans", "issue", "not JSON").status_code == 409
    expire_replays(m39, PRIYA["email"])
    assert result(post(client, "/loans", "issue", "not JSON"), 200) == issued
    assert result(post(client, "/loans", "other-key", body), 200) == issued
    assert post(client, "/loans", "fresh-key", issue_body()).status_code == 409
    audits(m39, issued["id"], "m39.loan.issued")


def test_issue_due_date_must_also_be_on_or_after_the_utc_issue_date(
    client: TestClient, kc: FakeKeycloak, m39: Engine, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(service, "_now", lambda: datetime(2026, 12, 3, 1, tzinfo=UTC))
    as_user(client, kc)
    with m39.begin() as conn:
        institution, zone = conn.execute(
            text("SELECT id, time_zone FROM institutions WHERE tenant_id = 'ten-ls' ORDER BY id LIMIT 1")
        ).one()
        set_zone = text("UPDATE institutions SET time_zone = :zone WHERE id = :id")
        conn.execute(set_zone, {"id": institution, "zone": "America/Los_Angeles"})
    try:
        invalid(post(client, "/loans", "local-day", issue_body(dueOn="2026-12-02")), "dueOn")
        loan = result(post(client, "/loans", "utc-day", issue_body(dueOn="2026-12-03")), 201)
        assert (loan["dueOn"], loan["issuedAt"]) == ("2026-12-03", "2026-12-03T01:00:00Z")
    finally:
        with m39.begin() as conn:
            conn.execute(set_zone, {"id": institution, "zone": zone})


def test_return_places_reserved_copy_and_cancel_advances_queue(
    client: TestClient, kc: FakeKeycloak, m39: Engine, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    as_user(client, kc)
    for path in ("/loans/missing/return", "/loans/m39-loan-foreign/return", "/holds/m39-hold-3/cancel"):
        assert post(client, path, None).status_code == 404
    for record, borrower in ((FOREIGN_RECORD, STAFF), (DESK, FOREIGN)):
        assert post(client, "/holds", None, place_body(borrower, record)).status_code == 404
    assert post(client, "/holds", None, "not JSON").status_code == 400
    invalid(post(client, "/holds", "hold-invalid", {**place_body(), "extra": TITLE}), "body")
    for record in (DIGITAL, DESK):
        assert post(client, "/holds", "hold-conflict", place_body(record=record)).status_code == 409

    loan = result(post(client, "/loans", "queue-issue", issue_body(borrowerProfileId=MANAGER)), 201)
    path = f"/loans/{loan['id']}"
    assert post(client, path + "/return", None).status_code == 400
    assert post(client, "/loans/m39-loan-returned/return", "closed-return").status_code == 409
    as_user(client, kc, ARJUN)
    assert post(client, path + "/return", None).status_code == 403
    first = result(post(client, "/holds", "queue-hold", place_body()), 201)
    assert result(post(client, "/holds", "queue-hold", place_body()), 201) == first
    expire_replays(m39, ARJUN["email"])
    assert result(post(client, "/holds", "queue-hold", place_body()), 200) == first

    as_user(client, kc)
    assert post(client, "/holds", "queue-hold", place_body(CHILD)).status_code == 409
    expire_replays(m39, ARJUN["email"])
    second = result(post(client, "/holds", "queue-hold", place_body(CHILD)), 201)
    third = result(post(client, "/holds", "hold-3", place_body(OTHER)), 201)
    assert [row["position"] for row in (first, second, third)] == [1, 2, 3]
    assert post(client, "/holds", "duplicate", place_body(CHILD)).status_code == 409
    assert post(client, path + "/renew", "waiters").status_code == 409

    returned = result(post(client, path + "/return", "return"), 200)
    assert returned["status"] == "returned" and returned["returnedAt"] == "2026-12-02T20:00:00Z"
    assert result(post(client, path + "/return", "return"), 200) == returned
    assert post(client, path + "/return", "return-again").status_code == 409
    assert copy_status(client) == "on_hold"
    ready = "2026-12-05T20:00:00Z"
    assert hold_state(client)[first["id"]] == ("ready", 1, ready)
    assert post(client, "/loans", "reserved", issue_body(borrowerProfileId=CHILD)).status_code == 409
    as_user(client, kc, SUNITA)
    assert post(client, f"/holds/{second['id']}/cancel", None).status_code == 404
    assert post(client, "/holds", None, place_body(CHILD)).status_code == 404

    as_user(client, kc, ARJUN)
    cancel = f"/holds/{first['id']}/cancel"
    assert post(client, cancel, None).status_code == 400
    cancelled = result(post(client, cancel, "cancel"), 200)
    assert cancelled["status"] == "cancelled" and cancelled["readyUntil"] is None
    assert result(post(client, cancel, "cancel"), 200) == cancelled
    assert post(client, cancel, "cancel-again").status_code == 409
    as_user(client, kc)
    queue = hold_state(client)
    assert queue[second["id"]] == ("ready", 1, ready)
    assert queue[third["id"]] == ("waiting", 2, None)
    reissued = result(post(client, "/loans", "reserved", issue_body(borrowerProfileId=CHILD)), 201)
    queue = hold_state(client)
    assert queue[second["id"]] == ("fulfilled", 1, None)
    assert queue[third["id"]] == ("waiting", 1, None)
    assert copy_status(client) == "on_loan"
    assert post(client, f"/holds/{third['id']}/cancel", "remove-waiter").status_code == 200
    assert post(client, f"/loans/{reissued['id']}/return", "back-on-shelf").status_code == 200
    assert copy_status(client) == "available"
    audits(m39, first["id"], "m39.hold.placed", "m39.hold.cancelled")
    audits(m39, loan["id"], "m39.loan.issued", "m39.loan.returned")
    assert TITLE not in caplog.text and REASON not in caplog.text


def test_renew_checks_visibility_status_and_three_renewal_limit(
    client: TestClient, kc: FakeKeycloak, m39: Engine
) -> None:
    as_user(client, kc, SUNITA)
    assert post(client, "/loans/m39-loan-child/renew", None).status_code == 404
    as_user(client, kc)
    assert post(client, "/loans/m39-loan-overdue/renew", "overdue").status_code == 409
    assert post(client, "/loans/m39-loan-returned/renew", "returned").status_code == 409
    returned = result(post(client, "/loans/m39-loan-overdue/return", "overdue"), 200)
    assert returned["status"] == "returned"

    as_user(client, kc, ARJUN)
    path = "/loans/m39-loan-staff/renew"
    for loan in ("m39-loan-child", "m39-loan-foreign", "missing"):
        assert post(client, f"/loans/{loan}/renew", None).status_code == 404
    assert post(client, path, None).status_code == 400
    for n, due_on in enumerate(("2026-12-10", "2026-12-20", "2026-12-30"), start=1):
        key = f"renew-{n}"
        renewed = result(post(client, path, key), 200)
        assert (renewed["renewals"], renewed["dueOn"]) == (n, due_on)
        assert result(post(client, path, key), 200) == renewed
    expire_replays(m39, ARJUN["email"])
    assert result(post(client, path, "renew-1"), 200)["renewals"] == 3
    assert post(client, path, "renew-4").status_code == 409
    audits(m39, "m39-loan-staff", *("m39.loan.renewed",) * 3)


def test_writes_check_entitlement_first(client: TestClient, kc: FakeKeycloak, m39: Engine) -> None:
    as_user(client, kc)
    switch = text("UPDATE entitlements SET enabled = :on WHERE tenant_id = 'ten-ls' AND module_id = 'M39'")
    with m39.begin() as conn:
        conn.execute(switch, {"on": False})
    try:
        for path in ("/loans", "/loans/missing/return", "/loans/missing/renew", "/holds", "/holds/missing/cancel"):
            assert result(post(client, path, None, "not JSON"), 403)["error"]["code"] == "module_disabled"
    finally:
        with m39.begin() as conn:
            conn.execute(switch, {"on": True})


@pytest.mark.usefixtures("m39")
def test_desk_writes_require_an_active_staff_profile(
    client: TestClient, kc: FakeKeycloak, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(service, "_now", lambda: datetime(2000, 1, 1, tzinfo=UTC))
    as_user(client, kc)
    assert post(client, "/loans", None, "not JSON").status_code == 403
    assert post(client, "/loans/missing/return", None).status_code == 403
