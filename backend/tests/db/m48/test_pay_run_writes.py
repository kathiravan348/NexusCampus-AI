"""M48 pay run writes: transitions, the critical-flag block, publishing, replay, permissions and tenants (NEX-466)."""

from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from tests.db.auth_fixtures import sign_in
from tests.db.m47.test_staff_records import csrf
from tests.db.m48.test_payroll import GUARDIAN, LINES, PRIYA, TEACHER, payroll  # noqa: F401 (fixture)
from tests.fake_keycloak import FakeKeycloak

API = "/api/v1/"
RUN, EMPTY = "m48w-run", "m48w-run-empty"
FLAG = (
    "INSERT INTO payroll_anomaly_flags (id, tenant_id, pay_run_id, payslip_id, ai_generated, kind, severity, reasons, "
    "resolution, resolved_by_staff_profile_id, resolved_at, resolution_note) VALUES (:id, 'ten-ls', :run, NULL, true, "
    '\'pay_jump\', :sev, \'[{"field": "gross", "detail": "Gross jumped."}]\', \'open\', NULL, NULL, NULL)'
)


@pytest.fixture
def writes(payroll: Engine) -> Iterator[Engine]:  # noqa: F811
    with payroll.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO pay_runs (id, tenant_id, institution_id, period_start, period_end, pay_date, currency, "
                "status, staff_count, gross_total, deduction_total, net_total, approved_by_staff_profile_id, "
                "approved_at) VALUES (:id, 'ten-ls', 'ins-ls', '2026-12-01', '2026-12-31', '2026-12-31', 'INR', "
                "'draft', 0, 0, 0, 0, NULL, NULL)"
            ),
            [{"id": RUN}, {"id": EMPTY}],
        )
        conn.execute(
            text(
                "INSERT INTO payslips (id, tenant_id, pay_run_id, staff_employment_id, currency, lines, gross, "
                "deductions, net, paid_days, loss_of_pay_days, bank_account_last4, file, storage_key, published_at) "
                "VALUES (:id, 'ten-ls', :run, :emp, 'INR', CAST(:lines AS jsonb), 5000000, 600000, 4400000, 31, 0, "
                "'4321', NULL, NULL, NULL)"
            ),
            [{"id": f"m48w-ps-{e}", "run": RUN, "emp": f"m48-emp-{e}", "lines": LINES} for e in ("a", "p")],
        )
    try:
        yield payroll
    finally:
        with payroll.begin() as conn:
            for table in ("payroll_anomaly_flags", "payslips", "pay_runs"):
                conn.execute(text(f"DELETE FROM {table} WHERE id LIKE 'm48w-%'"))  # noqa: S608


def _post(client: TestClient, action: str, key: str | None, run: str = RUN, **params: Any) -> Any:
    return client.post(API + f"pay-runs/{run}/{action}", params=params, headers=csrf(client, key))


def _audit(engine: Engine, run: str) -> list[Any]:
    with engine.connect() as conn:
        sql = text("SELECT action, changes FROM audit_events WHERE target_id = :r ORDER BY seq")
        return list(conn.execute(sql, {"r": run}).all())


def test_pay_run_lifecycle_and_publish(client: TestClient, kc: FakeKeycloak, writes: Engine) -> None:
    before = len(_audit(writes, RUN))
    sign_in(client, kc)
    for action in ("approve", "pay", "publish-payslips"):
        assert _post(client, action, f"m48w-early-{action}").status_code == 409, action  # still draft
    first = _post(client, "calculate", "m48w-c1")
    assert first.status_code == 200, first.text
    body = first.json()
    assert (body["status"], body["staffCount"]) == ("calculated", 2)
    assert (body["grossTotal"], body["deductionTotal"], body["netTotal"]) == (10000000, 1200000, 8800000)
    replay = _post(client, "calculate", "m48w-c1")
    assert replay.status_code == 200 and replay.json() == body
    assert _post(client, "calculate", "m48w-c2").status_code == 200  # calculated may be recalculated
    assert _post(client, "calculate", "m48w-c3", run=EMPTY).status_code == 409  # no payslips
    with writes.begin() as conn:
        conn.execute(text(FLAG), [{"id": "m48w-af", "run": RUN, "sev": "critical"},
                                  {"id": "m48w-af-w", "run": RUN, "sev": "warning"}])  # fmt: skip
    assert _post(client, "approve", "m48w-a1").status_code == 409  # open critical flag
    with writes.begin() as conn:
        conn.execute(
            text(
                "UPDATE payroll_anomaly_flags SET resolution = 'confirmed_issue', resolved_at = now(), "
                "resolved_by_staff_profile_id = :p WHERE id = 'm48w-af'"
            ),
            {"p": PRIYA},
        )
    approved = _post(client, "approve", "m48w-a2")
    assert approved.status_code == 200, approved.text
    assert (approved.json()["status"], approved.json()["approvedByStaffProfileId"]) == ("approved", PRIYA)
    assert approved.json()["approvedAt"] is not None
    for action in ("approve", "cancel", "calculate"):
        assert _post(client, action, f"m48w-late-{action}").status_code == 409, action
    sign_in(client, kc, **TEACHER)
    assert "m48w-ps-a" not in [s["id"] for s in client.get(API + "payslips").json()["items"]]
    sign_in(client, kc)
    published = _post(client, "publish-payslips", "m48w-p1", pageSize=1)
    assert published.status_code == 200, published.text
    page = published.json()
    assert (page["total"], [s["id"] for s in page["items"]]) == (2, ["m48w-ps-a"])
    assert page["items"][0]["publishedAt"] is not None
    sign_in(client, kc, **TEACHER)
    assert "m48w-ps-a" in [s["id"] for s in client.get(API + "payslips").json()["items"]]
    assert client.get(API + "payslips/m48w-ps-p").status_code == 404  # another person's slip
    sign_in(client, kc)
    paid = _post(client, "pay", "m48w-pay1")
    assert paid.status_code == 200 and paid.json()["status"] == "paid"
    assert _post(client, "pay", "m48w-pay2").status_code == 409
    again = _post(client, "publish-payslips", "m48w-p2")
    assert again.status_code == 200
    assert {s["publishedAt"] for s in again.json()["items"]} >= {page["items"][0]["publishedAt"]}  # kept
    audit = _audit(writes, RUN)[before:]
    assert [row.action for row in audit] == [
        "m48.payRun.calculated",
        "m48.payRun.calculated",
        "m48.payRun.approved",
        "m48.payRun.payslipsPublished",
        "m48.payRun.paid",
        "m48.payRun.payslipsPublished",
    ]
    assert "8800000" not in str([row.changes for row in audit]) and "10000000" not in str(audit)


def test_cancel_and_states(client: TestClient, kc: FakeKeycloak, writes: Engine) -> None:
    before = len(_audit(writes, EMPTY))
    sign_in(client, kc)
    cancelled = _post(client, "cancel", "m48w-x1", run=EMPTY)
    assert cancelled.status_code == 200 and cancelled.json()["status"] == "cancelled"
    for action in ("cancel", "calculate", "approve", "pay", "publish-payslips"):
        assert _post(client, action, f"m48w-x-{action}", run=EMPTY).status_code == 409, action
    assert _post(client, "cancel", "m48w-x2", run="m48-run").status_code == 409  # approved
    assert [row.action for row in _audit(writes, EMPTY)[before:]] == ["m48.payRun.cancelled"]


def test_permissions_order_and_tenants(client: TestClient, kc: FakeKeycloak, writes: Engine) -> None:
    before = len(_audit(writes, RUN))
    for person in (TEACHER, GUARDIAN):
        sign_in(client, kc, **person)
        res = _post(client, "calculate", f"m48w-f-{person['sub']}")
        assert res.status_code == 403 and res.json()["error"]["code"] == "forbidden"
    sign_in(client, kc)
    assert _post(client, "calculate", None, run="missing").status_code == 404  # run before the key
    for action in ("calculate", "approve", "pay", "cancel", "publish-payslips"):
        assert _post(client, action, f"m48w-rv-{action}", run="m48-run-rv").status_code == 404, action
    missing = _post(client, "calculate", None)
    assert missing.status_code == 400 and missing.json()["error"]["details"][0]["path"] == "Idempotency-Key"
    with writes.connect() as conn:
        status = conn.scalar(text("SELECT status FROM pay_runs WHERE id = 'm48-run-rv'"))
    assert status == "calculated" and len(_audit(writes, RUN)) == before
