"""Exercise maintenance writes and offline replay under the PostgreSQL application role."""

from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from threading import Barrier
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, select, text

from tests.db.auth_fixtures import sign_in
from tests.db.m16.test_timetable import TEACHER
from tests.db.m59 import ARJUN, NOW, TICKETS
from tests.db.m59.test_booking_writes import iso, post, send
from tests.db.m59.test_facilities import API, TICKET, TRIAGE
from tests.db.m59.test_facilities import facilities as facilities
from tests.fake_keycloak import FakeKeycloak

RAISE = "maintenance-tickets"
STATUS = TICKET + "/status"
DECISION = TRIAGE + "/m59-ls-triage/decision"
ASSIGN = {"status": "assigned", "assignedToStaffProfileId": ARJUN}
DESCRIPTION = "NEX-476 maintenance test"
STATES = ("open", "assigned", "in_progress", "on_hold", "resolved", "closed")
MOVES = {
    "open": {"assigned"},
    "assigned": {"assigned", "in_progress"},
    "in_progress": {"assigned", "on_hold", "resolved"},
    "on_hold": {"assigned", "in_progress", "resolved"},
    "resolved": {"closed"},
    "closed": set(),
}


@pytest.fixture
def maintenance(facilities: Engine) -> Iterator[Engine]:
    with facilities.begin() as conn:
        conn.execute(
            text("""
                INSERT INTO assets (
                    id, tenant_id, institution_id, tag, name, category, purchased_on, purchase_cost,
                    currency, depreciation_method, residual_value, status
                )
                SELECT 'm59-rv-asset', 'ten-rv', 'ins-rv', tag, name, category, purchased_on, purchase_cost,
                    currency, depreciation_method, residual_value, status
                FROM assets WHERE id = 'm59-other-asset'
                """)
        )
    try:
        yield facilities
    finally:
        with facilities.begin() as conn:
            conn.execute(TICKETS.delete().where(TICKETS.c.description == DESCRIPTION))
            conn.execute(text("DELETE FROM assets WHERE id = 'm59-rv-asset'"))


def report(**overrides: object) -> dict[str, object]:
    return {
        "clientId": str(uuid4()).upper(),
        "roomId": "m59-ls-room",
        "assetId": None,
        "locationText": None,
        "category": "plumbing",
        "priority": "normal",
        "description": f"  {DESCRIPTION}  ",
        "reportedAt": iso(datetime.now(UTC) - timedelta(days=1)),
        **overrides,
    }


def audit(engine: Engine, row_id: str) -> list[str]:
    with engine.connect() as conn:
        rows = conn.execute(
            text("SELECT action, changes FROM audit_events WHERE target_id = :id"), {"id": row_id}
        ).all()
    assert all(set(change) == {"field", "sensitive"} for _, fields in rows for change in fields)
    return sorted(action for action, _ in rows)


def test_offline_replay_is_current_and_reporter_bound(
    client: TestClient, kc: FakeKeycloak, maintenance: Engine
) -> None:
    sign_in(client, kc, **TEACHER)
    key = str(uuid4())
    data = report()
    created = post(client, RAISE, data, 201, key=key).json()
    assert (created["reportedByPersonId"], created["institutionId"], created["status"]) == (
        "per-ls-arjun",
        "ins-ls",
        "open",
    )
    assert created["description"] == DESCRIPTION and created["photoFileIds"] == []
    assert created["clientId"] == str(data["clientId"]).lower()
    path = f"{RAISE}/{created['id']}/status"
    post(client, path, ASSIGN, 403)
    post(client, DECISION, {"decision": "accepted"}, 403)

    sign_in(client, kc)
    post(client, RAISE, data, 409, key=key, field="Idempotency-Key")
    post(client, RAISE, data, 404)
    status_key = str(uuid4())
    assigned = post(client, path, ASSIGN, 200, key=status_key).json()
    assert post(client, path, ASSIGN, 200, key=status_key).json() == assigned
    assert assigned["assignedToStaffProfileId"] == ARJUN
    post(client, path, {"status": "in_progress"}, 200)
    current = post(client, path, {"status": "resolved", "resolutionNote": "  Fixed  "}, 200).json()
    assert current["resolutionNote"] == "Fixed" and current["resolvedAt"] == current["updatedAt"]

    sign_in(client, kc, **TEACHER)
    replay = post(client, RAISE, data, 200, key=key)
    assert replay.headers["Idempotent-Replay"] == "true" and replay.json() == current
    assert post(client, RAISE, {**data, "clientId": created["clientId"]}, 200).json() == current
    post(client, RAISE, {**data, "description": "Changed"}, 409, key=key, field="Idempotency-Key")
    assert audit(maintenance, created["id"]) == ["m59.ticket.raise", *["m59.ticket.status"] * 3]


def test_concurrent_offline_submissions(client: TestClient, kc: FakeKeycloak, maintenance: Engine) -> None:
    sign_in(client, kc, **TEACHER)
    data = report()
    barrier = Barrier(2, timeout=10)

    def submit() -> tuple[int, str]:
        barrier.wait()
        response = send(client, RAISE, data, str(uuid4()))
        assert response.status_code in (200, 201), response.text
        return response.status_code, str(response.json()["id"])

    with ThreadPoolExecutor(max_workers=2) as executor:
        results = [executor.submit(submit) for _ in range(2)]
        statuses, ids = zip(*(result.result() for result in results), strict=True)
    assert sorted(statuses) == [200, 201] and len(set(ids)) == 1
    assert audit(maintenance, ids[0]) == ["m59.ticket.raise"]


def set_source(engine: Engine, status: str, assignee: str | None) -> None:
    with engine.begin() as conn:
        conn.execute(
            TICKETS.update()
            .where(TICKETS.c.id == "m59-ls-ticket-a")
            .values(
                status=status,
                assigned_to_staff_profile_id=assignee,
                resolved_at=NOW if status in ("resolved", "closed") else None,
                resolution_note="Fixed" if status in ("resolved", "closed") else None,
            )
        )


@pytest.mark.usefixtures("facilities")
def test_status_matrix(client: TestClient, kc: FakeKeycloak, facilities: Engine) -> None:
    sign_in(client, kc)
    for current in STATES:
        assignee = None if current == "open" else ARJUN
        for target in STATES[1:]:
            set_source(facilities, current, assignee)
            data = {"status": target}
            if target == "assigned":
                data.update(ASSIGN)
            if target == "resolved":
                data["resolutionNote"] = "Fixed"
            allowed = target in MOVES[current]
            response = post(client, STATUS, data, 200 if allowed else 409)
            if allowed:
                row = response.json()
                assert row["status"] == target and row["assignedToStaffProfileId"] == ARJUN
                if target == "closed":
                    assert row["resolutionNote"] == "Fixed" and row["resolvedAt"] == iso(NOW)

    set_source(facilities, "on_hold", None)
    post(client, STATUS, {"status": "in_progress", "assignedToStaffProfileId": ARJUN}, 409)
    post(client, STATUS, {"status": "resolved", "resolutionNote": "Fixed"}, 409)


@pytest.mark.parametrize(
    ("input_", "category", "priority"),
    [
        ({"decision": "accepted"}, "electrical", "high"),
        ({"decision": "edited", "finalCategory": "hvac", "finalPriority": "urgent"}, "hvac", "urgent"),
        ({"decision": "rejected"}, "plumbing", "normal"),
    ],
)
def test_triage_decisions(
    client: TestClient, kc: FakeKeycloak, facilities: Engine, input_: dict[str, str], category: str, priority: str
) -> None:
    with facilities.begin() as conn:
        conn.execute(TICKETS.update().where(TICKETS.c.id == "m59-ls-ticket-a").values(category="plumbing"))
    sign_in(client, kc)
    before = client.get(API + TICKET).json()
    prior_decisions = audit(facilities, "m59-ls-triage").count("m59.triage.decide")
    key = str(uuid4())
    row = post(client, DECISION, input_, 200, key=key).json()
    assert row["aiGenerated"] is True and row["ticketId"] == before["id"]
    assert row["decision"] == input_["decision"] and row["decidedByStaffProfileId"] == "rp-ls-priya-staff"
    assert row["finalCategory"] == input_.get("finalCategory") and row["finalPriority"] == input_.get("finalPriority")
    assert post(client, DECISION, input_, 200, key=key).json() == row
    post(client, DECISION, input_, 409)
    after = client.get(API + TICKET).json()
    assert (after["category"], after["priority"], after["status"]) == (category, priority, "open")
    if input_["decision"] == "rejected":
        assert after == before
    else:
        assert after["updatedAt"] == row["decidedAt"]
    assert audit(facilities, row["id"]).count("m59.triage.decide") == prior_decisions + 1


def test_validation_scope_and_guard_order(client: TestClient, kc: FakeKeycloak, maintenance: Engine) -> None:
    sign_in(client, kc)
    for route in (RAISE, STATUS, DECISION):
        assert send(client, route, {}, None).status_code == 400
    for route in (f"{RAISE}/m59-rv-ticket-a/status", f"{TRIAGE}/m59-rv-triage/decision", f"{RAISE}/absent/status"):
        post(client, route, [], 404)
    for changes, field in (
        ({"clientId": "bad"}, "clientId"),
        ({"roomId": None}, "locationText"),
        ({"roomId": "m59-rv-room"}, "roomId"),
        ({"roomId": "m59-other-room"}, "roomId"),
        ({"assetId": "m59-rv-asset"}, "assetId"),
        ({"reportedAt": iso(datetime.now(UTC) + timedelta(days=1))}, "reportedAt"),
        ({"description": "  "}, "description"),
    ):
        post(client, RAISE, report(**changes), 422, field=field)
    post(client, STATUS, {"status": "open"}, 422, field="status")
    post(client, STATUS, {"status": "assigned"}, 422, field="assignedToStaffProfileId")
    post(
        client,
        STATUS,
        {**ASSIGN, "assignedToStaffProfileId": "rp-rv-helen-staff"},
        422,
        field="assignedToStaffProfileId",
    )
    post(client, STATUS, {"status": "resolved"}, 422, field="resolutionNote")
    post(client, DECISION, {"decision": "pending"}, 422, field="decision")
    post(client, DECISION, {"decision": "edited", "finalPriority": "urgent"}, 422, field="finalCategory")
    post(client, DECISION, {"decision": "accepted", "finalPriority": "urgent"}, 422, field="finalPriority")
    for status in ("resolved", "closed"):
        set_source(maintenance, status, ARJUN)
        post(client, DECISION, {"decision": "accepted"}, 409)

    with maintenance.begin() as conn:
        conn.execute(text("UPDATE role_profiles SET status = 'inactive' WHERE id = :id"), {"id": ARJUN})
    try:
        set_source(maintenance, "open", None)
        post(client, STATUS, ASSIGN, 422, field="assignedToStaffProfileId")
        sign_in(client, kc, **TEACHER)
        post(client, RAISE, report(), 403)
    finally:
        with maintenance.begin() as conn:
            conn.execute(text("UPDATE role_profiles SET status = 'active' WHERE id = :id"), {"id": ARJUN})

    sign_in(client, kc)
    switch = text("UPDATE entitlements SET enabled = :enabled WHERE tenant_id = 'ten-ls' AND module_id = 'M59'")
    with maintenance.begin() as conn:
        conn.execute(switch, {"enabled": False})
    try:
        for route in (RAISE, STATUS, DECISION):
            assert post(client, route, {}, 403).json()["error"]["code"] == "module_disabled"
    finally:
        with maintenance.begin() as conn:
            conn.execute(switch, {"enabled": True})
    with maintenance.connect() as conn:
        assert conn.scalar(select(TICKETS.c.id).where(TICKETS.c.description == DESCRIPTION)) is None
