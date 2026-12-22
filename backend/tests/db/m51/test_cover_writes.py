"""Real M51 writes, permissions, coverage and replay against PostgreSQL."""

from collections.abc import Iterator
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from httpx2 import Response
from sqlalchemy import Engine, text

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from nexus.modules.m51.schemas import CoverAssignmentOut, CoverProposalOut
from tests.db.auth_fixtures import sign_in
from tests.db.m51.test_cover import API, ARJUN, GUARDIAN, HELEN, PRIYA, TEACHER
from tests.db.m51.test_cover import cover as cover
from tests.fake_keycloak import FakeKeycloak

ASSIGNMENTS = "cover-assignments"
REQUEST = "m51-ls-mon"
PROPOSAL = f"cover-proposals/{REQUEST}"
ASSIGNMENT = f"{ASSIGNMENTS}/{REQUEST}"
FIRST = "m51-ls-first"
SECOND = "m51-ls-second"
MANUAL: dict[str, object] = {"coverRequestId": REQUEST, "timetableSlotId": FIRST, "coverStaffProfileId": ARJUN}
OVERRIDE: dict[str, object] = {"chosenStaffProfileId": ARJUN}


@pytest.fixture
def records(cover: Engine) -> Iterator[Engine]:
    try:
        yield cover
    finally:
        with cover.begin() as conn:
            conn.execute(
                text("DELETE FROM cover_assignments WHERE cover_request_id = :id AND id LIKE 'cover-asg-%'"),
                {"id": REQUEST},
            )


def post(
    client: TestClient,
    route: str,
    status: int,
    body: dict[str, object] | None = None,
    *,
    key: str | None = "",
) -> Response:
    headers = {CSRF_HEADER: client.cookies[CSRF_COOKIE]}
    if key is not None:
        headers["Idempotency-Key"] = key or str(uuid4())
    response = client.post(API + route, headers=headers, json=body)
    assert response.status_code == status, (route, response.status_code, response.text)
    return response


def _field(response: Response, path: str) -> None:
    assert [detail["path"] for detail in response.json()["error"]["details"]] == [path]


def _request_state(client: TestClient) -> tuple[str, str]:
    row = client.get(API + f"cover-requests/{REQUEST}").json()
    return row["status"], row["updatedAt"]


@pytest.mark.parametrize("action", ["accept", "override"])
def test_proposal_decisions(client: TestClient, kc: FakeKeycloak, records: Engine, action: str) -> None:
    sign_in(client, kc)
    route = f"{PROPOSAL}/{action}"
    body = OVERRIDE if action == "override" else None
    post(client, route, 409, body)  # The first slot is already filled.
    post(client, f"{ASSIGNMENT}/cancel", 200)
    if action == "override":
        with records.begin() as conn:
            conn.execute(
                text("UPDATE cover_proposals SET proposed_staff_profile_id = :id WHERE id = :row"),
                {"id": PRIYA, "row": REQUEST},
            )
    with records.begin() as conn:
        baseline = conn.scalar(text("SELECT max(seq) FROM audit_events WHERE tenant_id = 'ten-ls'"))
        conn.execute(text("UPDATE cover_proposals SET updated_at = '2099-01-01Z' WHERE id = :id"), {"id": REQUEST})

    key = str(uuid4())
    response = post(client, route, 200, body, key=key)
    proposal = CoverProposalOut.model_validate(response.json())
    assert proposal.decision == ("accepted" if action == "accept" else "overridden")
    assert proposal.chosen_staff_profile_id == (None if action == "accept" else ARJUN)
    assert proposal.decided_by_staff_profile_id == PRIYA
    assert proposal.decided_at is not None and proposal.decided_at.year == 2099
    replay = post(client, route, 200, body, key=key)
    assert replay.headers["Idempotent-Replay"] == "true" and replay.json() == response.json()
    post(client, route, 409, body)
    assignments = client.get(API + ASSIGNMENTS, params={"coverRequestId": REQUEST}).json()["items"]
    (row,) = [CoverAssignmentOut.model_validate(item) for item in assignments if item["status"] == "assigned"]
    assert (row.cover_staff_profile_id, row.source, row.cover_proposal_id) == (
        ARJUN,
        "proposal" if action == "accept" else "manual",
        REQUEST if action == "accept" else None,
    )
    assert _request_state(client)[0] == "covered"
    with records.connect() as conn:
        (audit,) = conn.execute(
            text("SELECT action, changes FROM audit_events WHERE tenant_id = 'ten-ls' AND seq > :seq"),
            {"seq": baseline},
        )
        updated_at = conn.scalar(text("SELECT updated_at FROM cover_proposals WHERE id = :id"), {"id": REQUEST})
    assert audit.action == f"m51.coverProposal.{proposal.decision}"
    assert updated_at == proposal.decided_at
    assert {item["field"] for item in audit.changes} == {
        "decision",
        "chosenStaffProfileId",
        "decidedByStaffProfileId",
        "decidedAt",
        "coverAssignment",
    }


def test_manual_assignment_and_coverage(client: TestClient, kc: FakeKeycloak, records: Engine) -> None:
    sign_in(client, kc)
    with records.begin() as conn:
        conn.execute(
            text("""
            UPDATE cover_requests
            SET periods = periods || jsonb_build_array(
                periods->0 || jsonb_build_object('timetableSlotId', CAST(:second AS text))
            )
            WHERE id = :id
        """),
            {"second": SECOND, "id": REQUEST},
        )
    post(client, f"{ASSIGNMENT}/cancel", 200)
    assert _request_state(client)[0] == "open"
    key = str(uuid4())
    response = post(client, ASSIGNMENTS, 201, MANUAL, key=key)
    first = CoverAssignmentOut.model_validate(response.json())
    replay = post(client, ASSIGNMENTS, 201, MANUAL, key=key)
    assert replay.json() == response.json() and replay.headers["Idempotent-Replay"] == "true"
    assert (first.source, first.cover_proposal_id, first.assigned_by_staff_profile_id) == ("manual", None, PRIYA)
    assert _request_state(client)[0] == "partly_covered"
    second = post(client, ASSIGNMENTS, 201, {**MANUAL, "timetableSlotId": SECOND}).json()
    covered = _request_state(client)
    assert covered[0] == "covered"

    route = f"{ASSIGNMENTS}/{first.id}"
    notified = post(client, f"{route}/notify", 200).json()
    assert notified["notifiedAt"] == notified["updatedAt"]
    assert _request_state(client) == covered
    post(client, f"{route}/notify", 409)
    post(client, f"{ASSIGNMENTS}/{second['id']}/cancel", 200)
    assert _request_state(client)[0] == "partly_covered"
    post(client, f"{route}/cancel", 200)
    assert _request_state(client)[0] == "open"
    post(client, f"{route}/cancel", 409)
    post(client, f"{route}/notify", 409)


def test_completion_is_owned_and_repeatable(client: TestClient, kc: FakeKeycloak, records: Engine) -> None:
    route = f"{ASSIGNMENT}/done"
    sign_in(client, kc)
    post(client, route, 403, key=None)
    with records.begin() as conn:
        conn.execute(
            text("UPDATE cover_assignments SET cover_staff_profile_id = :id WHERE id = :row"),
            {"id": PRIYA, "row": REQUEST},
        )
    sign_in(client, kc, **TEACHER)
    post(client, route, 404, key=None)
    with records.begin() as conn:
        conn.execute(
            text("UPDATE cover_assignments SET cover_staff_profile_id = :id WHERE id = :row"),
            {"id": ARJUN, "row": REQUEST},
        )
    post(client, route, 400, key=None)
    post(client, f"{ASSIGNMENTS}/m51-ls-cancelled/done", 409)
    key = str(uuid4())
    done = post(client, route, 200, key=key).json()
    assert done["status"] == "done"
    assert post(client, route, 200, key=key).json() == done
    assert post(client, route, 200).json() == done
    with records.connect() as conn:
        assert conn.scalar(text("SELECT count(*) FROM audit_events WHERE action = 'm51.coverAssignment.done'")) == 1
    sign_in(client, kc)
    post(client, route, 403, key=key)
    post(client, f"{ASSIGNMENT}/cancel", 409)
    post(client, f"{ASSIGNMENT}/notify", 409)


def test_invalid_cover_and_conflicts(client: TestClient, kc: FakeKeycloak, records: Engine) -> None:
    sign_in(client, kc)
    post(client, ASSIGNMENTS, 400, key=None)
    post(client, f"{PROPOSAL}/accept", 400, key=None)
    _field(post(client, ASSIGNMENTS, 422, {**MANUAL, "unexpected": "value"}), "body")
    _field(post(client, ASSIGNMENTS, 422, {**MANUAL, "timetableSlotId": 1}), "timetableSlotId")
    _field(post(client, ASSIGNMENTS, 422, {**MANUAL, "timetableSlotId": SECOND}), "timetableSlotId")
    _field(post(client, ASSIGNMENTS, 422, {**MANUAL, "coverStaffProfileId": PRIYA}), "coverStaffProfileId")
    _field(post(client, ASSIGNMENTS, 422, {**MANUAL, "coverStaffProfileId": HELEN}), "coverStaffProfileId")
    post(client, ASSIGNMENTS, 409, MANUAL)
    _field(post(client, f"{PROPOSAL}/override", 422, {}), "chosenStaffProfileId")
    _field(post(client, f"{PROPOSAL}/override", 422, {"chosenStaffProfileId": PRIYA}), "chosenStaffProfileId")

    with records.begin() as conn:
        conn.execute(
            text("UPDATE cover_proposals SET timetable_slot_id = :slot WHERE id = :id"), {"slot": SECOND, "id": REQUEST}
        )
    post(client, f"{PROPOSAL}/accept", 409)
    with records.begin() as conn:
        conn.execute(
            text("UPDATE cover_proposals SET proposed_staff_profile_id = :staff WHERE id = :id"),
            {"staff": PRIYA, "id": REQUEST},
        )
    post(client, f"{PROPOSAL}/accept", 409)
    sign_in(client, kc, **TEACHER)
    post(client, f"{ASSIGNMENT}/done", 200)
    with records.begin() as conn:
        conn.execute(text("UPDATE cover_requests SET status = 'cancelled' WHERE id = :id"), {"id": REQUEST})
    post(client, f"{ASSIGNMENT}/done", 409)
    sign_in(client, kc)
    _field(post(client, f"{PROPOSAL}/override", 422, {}), "chosenStaffProfileId")
    post(client, f"{PROPOSAL}/override", 409, OVERRIDE)
    post(client, ASSIGNMENTS, 409, MANUAL)
    post(client, f"{ASSIGNMENT}/notify", 409)
    post(client, f"{ASSIGNMENT}/cancel", 409)


def test_tenant_permission_entitlement_and_active_staff(client: TestClient, kc: FakeKeycloak, records: Engine) -> None:
    sign_in(client, kc)
    for row in ("missing", "m51-rv-mon"):
        post(client, f"cover-proposals/{row}/accept", 404, key=None)
        post(client, f"cover-proposals/{row}/override", 404, {}, key=None)
        post(client, ASSIGNMENTS, 404, {**MANUAL, "coverRequestId": row})
        for action in ("notify", "cancel", "done"):
            post(client, f"{ASSIGNMENTS}/{row}/{action}", 404, key=None)

    managers = (
        ASSIGNMENTS,
        f"{PROPOSAL}/accept",
        f"{PROPOSAL}/override",
        f"{ASSIGNMENT}/notify",
        f"{ASSIGNMENT}/cancel",
    )
    sign_in(client, kc, **TEACHER)
    for route in managers:
        post(client, route, 403, key=None)
    sign_in(client, kc, **GUARDIAN)
    post(client, f"{ASSIGNMENT}/done", 403, key=None)
    sign_in(client, kc)

    with records.begin() as conn:
        conn.execute(text("UPDATE entitlements SET enabled = false WHERE tenant_id = 'ten-ls' AND module_id = 'M51'"))
    for route in (*managers, f"{ASSIGNMENT}/done"):
        assert post(client, route, 403, key=None).json()["error"]["code"] == "module_disabled"
    with records.begin() as conn:
        conn.execute(text("UPDATE entitlements SET enabled = true WHERE tenant_id = 'ten-ls' AND module_id = 'M51'"))
        active_from = conn.scalar(text("SELECT effective_from FROM role_profiles WHERE id = :id"), {"id": PRIYA})
        conn.execute(text("UPDATE role_profiles SET effective_to = effective_from WHERE id = :id"), {"id": PRIYA})
    try:
        assert active_from is not None
        post(client, f"{PROPOSAL}/accept", 403, key=None)
    finally:
        with records.begin() as conn:
            conn.execute(text("UPDATE role_profiles SET effective_to = NULL WHERE id = :id"), {"id": PRIYA})
