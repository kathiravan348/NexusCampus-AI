"""M49 writes: clock in / out replay, leave apply / cancel / decision, balances, permissions and audit (NEX-465)."""

from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from sqlalchemy.exc import IntegrityError

from tests.db.auth_fixtures import sign_in
from tests.db.m47.test_staff_records import csrf
from tests.db.m49.test_staff_attendance import ARJUN, GUARDIAN, PRIYA, TEACHER, attendance  # noqa: F401 (fixture)
from tests.fake_keycloak import FakeKeycloak

API = "/api/v1/"
CLIENT = "7b0c4c1e-2f7a-4a55-9a8e-1d2c3b4a5f60"
REASON = "Family wedding out of town."


@pytest.fixture
def writes(attendance: Engine) -> Iterator[Engine]:  # noqa: F811
    yield attendance
    with attendance.begin() as conn:
        conn.execute(text("DELETE FROM staff_leave_requests WHERE leave_type_id = 'm49-lt' AND id NOT LIKE 'm49-%'"))
        conn.execute(text("DELETE FROM staff_clock_events WHERE id NOT LIKE 'm49-%' AND staff_profile_id IN (:a, :p)"),
                     {"a": ARJUN, "p": PRIYA})  # fmt: skip


def _balance(engine: Engine, staff: str) -> tuple[Decimal, ...]:
    with engine.connect() as conn:
        row = conn.execute(
            text("SELECT taken, pending, available FROM leave_balances WHERE staff_profile_id = :s AND year = 2026"),
            {"s": staff},
        ).one()
    return tuple(row)


def _event(at: datetime, client: str = CLIENT, **extra: object) -> dict[str, object]:
    stamp = at.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    return {"clientId": client, "kind": "in", "at": stamp, "method": "app", "deviceId": None, **extra}


def test_clock_events_replay_by_client_id(client: TestClient, kc: FakeKeycloak, writes: Engine) -> None:
    now = datetime.now(UTC)
    sign_in(client, kc, **TEACHER)
    url = API + "staff-clock-events"
    missing = client.post(url, json=_event(now), headers=csrf(client, None))
    assert missing.status_code == 400 and missing.json()["error"]["details"][0]["path"] == "Idempotency-Key"
    for body, path in (
        (_event(now + timedelta(minutes=10), client="11111111-1111-4111-8111-111111111111"), "at"),
        (_event(now, client="22222222-2222-4222-8222-222222222222", method="manual"), "method"),
    ):
        res = client.post(url, json=body, headers=csrf(client, f"m49w-c-{path}"))
        assert res.status_code == 422 and res.json()["error"]["details"][0]["path"] == path, res.text
    first = client.post(url, json=_event(now), headers=csrf(client, "m49w-c1"))
    assert first.status_code == 201 and first.json()["staffProfileId"] == ARJUN
    assert first.json()["geofence"] == "not_checked" and first.json()["recordedByStaffProfileId"] is None
    again = client.post(url, json=_event(now), headers=csrf(client, "m49w-c2"))
    assert again.status_code == 200 and again.json() == first.json()
    sign_in(client, kc)
    assert client.post(url, json=_event(now), headers=csrf(client, "m49w-c3")).status_code == 409
    sign_in(client, kc, **GUARDIAN)
    assert client.post(url, json=_event(now), headers=csrf(client, "m49w-c4")).status_code == 403


def test_leave_apply_cancel_and_balances(client: TestClient, kc: FakeKeycloak, writes: Engine) -> None:
    sign_in(client, kc, **TEACHER)
    url = API + "staff-leave-requests"
    body = {"leaveTypeId": "m49-lt", "from": "2026-12-21", "to": "2026-12-23", "halfDay": "none",
            "reason": f"  {REASON} ", "coverNeeded": True}  # fmt: skip
    bad = (
        ({**body, "to": "2026-12-20", "halfDay": "first_half"}, ["to", "halfDay"]),
        ({**body, "leaveTypeId": "m49-lt-rv"}, ["leaveTypeId"]),
        ({**body, "from": "2026-01-01", "to": "2027-02-01"}, ["to"]),
        ({**body, "extra": 1}, ["body"]),
    )
    for n, (payload, paths) in enumerate(bad):
        res = client.post(url, json=payload, headers=csrf(client, f"m49w-bad-{n}"))
        assert res.status_code == 422 and [d["path"] for d in res.json()["error"]["details"]] == paths, res.text
    first = client.post(url, json=body, headers=csrf(client, "m49w-l1"))
    assert first.status_code == 201, first.text
    created = first.json()
    assert (created["days"], created["status"], created["reason"]) == (3, "pending", REASON)
    assert client.post(url, json=body, headers=csrf(client, "m49w-l1")).json()["id"] == created["id"]
    assert _balance(writes, ARJUN) == (Decimal(2), Decimal("4.5"), Decimal("5.5"))
    with writes.connect() as conn:
        stored = conn.scalar(text("SELECT reason FROM staff_leave_requests WHERE id = :i"), {"i": created["id"]})
    assert stored is not None and stored.startswith("v1:") and REASON not in stored
    overlap = {**body, "from": "2026-12-23", "to": "2026-12-24"}
    assert client.post(url, json=overlap, headers=csrf(client, "m49w-l2")).status_code == 409
    too_long = {**body, "from": "2026-11-01", "to": "2026-11-10"}
    assert client.post(url, json=too_long, headers=csrf(client, "m49w-l3")).status_code == 409  # 10 > 5.5 available
    cancel = API + f"staff-leave-requests/{created['id']}/cancel"
    assert client.post(cancel, headers=csrf(client, "m49w-l4")).json()["status"] == "cancelled"
    assert client.post(cancel, headers=csrf(client, "m49w-l5")).status_code == 409
    assert _balance(writes, ARJUN) == (Decimal(2), Decimal("1.5"), Decimal("8.5"))
    assert client.post(API + "staff-leave-requests/m49-lr/cancel", headers=csrf(client, "m49w-l6")).status_code == 404
    with writes.connect() as conn:
        audit = conn.execute(text("SELECT action, changes FROM audit_events WHERE target_id = :i ORDER BY seq"),
                             {"i": created["id"]}).all()  # fmt: skip
    assert [row.action for row in audit] == ["m49.staffLeaveRequest.applied", "m49.staffLeaveRequest.cancelled"]
    assert REASON not in str([row.changes for row in audit])


def test_leave_decision_rules(client: TestClient, kc: FakeKeycloak, writes: Engine) -> None:
    sign_in(client, kc, **TEACHER)
    decision = API + "staff-leave-requests/m49-lr-a/decision"
    assert (
        client.post(decision, json={"decision": "approved", "note": None}, headers=csrf(client, "m49w-d0")).status_code
        == 403
    )
    sign_in(client, kc)
    own = client.post(API + "staff-leave-requests/m49-lr/decision", json={"decision": "approved", "note": None},
                      headers=csrf(client, "m49w-d1"))  # fmt: skip
    assert own.status_code == 403
    rejected = client.post(decision, json={"decision": "rejected", "note": None}, headers=csrf(client, "m49w-d2"))
    assert rejected.status_code == 422 and rejected.json()["error"]["details"][0]["path"] == "note"
    approved = client.post(
        decision, json={"decision": "approved", "note": " Get well "}, headers=csrf(client, "m49w-d3")
    )
    assert approved.status_code == 200, approved.text
    assert (approved.json()["decidedByStaffProfileId"], approved.json()["decisionNote"]) == (PRIYA, "Get well")
    assert approved.json()["reason"] is not None  # an approver sees the reason
    with writes.connect() as conn:  # the note is sealed under field_health (D190)
        stored = conn.scalar(text("SELECT decision_note FROM staff_leave_requests WHERE id = 'm49-lr-a'"))
    assert stored is not None and stored.startswith("v1:") and "Get well" not in stored
    assert client.get(API + "staff-leave-requests/m49-lr-a").json()["decisionNote"] == "Get well"
    with writes.begin() as conn:  # sealed for another field: cannot be unsealed, reads as null (D177)
        conn.execute(text("UPDATE staff_leave_requests SET decision_note = reason WHERE id = 'm49-lr-a'"))
    assert client.get(API + "staff-leave-requests/m49-lr-a").json()["decisionNote"] is None
    with pytest.raises(IntegrityError), writes.begin() as conn:
        conn.execute(text("UPDATE staff_leave_requests SET decision_note = 'plain' WHERE id = 'm49-lr-a'"))
    assert _balance(writes, ARJUN) == (Decimal("2.5"), Decimal("1.0"), Decimal("8.5"))
    again = client.post(decision, json={"decision": "rejected", "note": "No"}, headers=csrf(client, "m49w-d4"))
    assert again.status_code == 409
    assert client.post(API + "staff-leave-requests/m49-lr-rv/decision", json={"decision": "approved", "note": None},
                       headers=csrf(client, "m49w-d5")).status_code == 404  # fmt: skip
