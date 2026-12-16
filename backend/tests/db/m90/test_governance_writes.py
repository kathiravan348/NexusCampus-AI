"""M90 governance writes on PostgreSQL as nexus_app: meetings, resolutions, minutes, AI decisions, guards (NEX-486)."""

from collections.abc import Iterator
from typing import Any
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from httpx2 import Response
from sqlalchemy import Engine, text

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from tests.db.auth_fixtures import sign_in
from tests.db.m90 import AGENDA, HELEN, cleanup_writes
from tests.db.m90.test_governance import API, MANAGER, NO_ACCESS, READER
from tests.db.m90.test_governance import governance as governance
from tests.fake_keycloak import FakeKeycloak

MEETINGS = "governance-meetings"
RESOLUTIONS = "governance-resolutions"
PAST = {"startsAt": "2026-12-01T09:00:00Z", "endsAt": "2026-12-01T10:00:00Z"}
FUTURE = {"startsAt": "2099-01-01T09:00:00Z", "endsAt": "2099-01-01T21:00:00Z"}
MEETING = {"bodyId": "m90-body-board", "title": " Budget review ", "location": None, "agenda": AGENDA, **PAST}
RESOLUTION = {
    "meetingId": "m90-meet-1",
    "agendaOrder": 1,
    "number": "RES/2026-02",
    "text": "Approve the revised budget",
    "votesFor": 3,
    "votesAgainst": 1,
    "abstentions": 0,
    "outcome": "passed",
}


@pytest.fixture
def writes_db(governance: Engine) -> Iterator[Engine]:
    with governance.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO governance_minutes_ai_summaries (id, tenant_id, minutes_id, ai_generated, summary, "
                "action_items, decision) VALUES ('m90-sum-2', 'ten-rv', 'm90-min-1', true, 'Draft summary.', "
                "'[]', 'pending')"
            )
        )
    try:
        yield governance
    finally:
        with governance.begin() as conn:
            cleanup_writes(conn)


def post(
    client: TestClient, path: str, data: object, status: int, *, key: str | None = "", field: str = ""
) -> Response:
    headers = {CSRF_HEADER: client.cookies[CSRF_COOKIE]}
    if key is not None:
        headers["Idempotency-Key"] = key or str(uuid4())
    response = client.post(API + path, json=data, headers=headers)
    assert response.status_code == status, response.text
    if field:
        assert [detail["path"] for detail in response.json()["error"]["details"]] == [field]
    return response


def audits(engine: Engine, target: str) -> list[str]:
    with engine.begin() as conn:
        sql = "SELECT action FROM audit_events WHERE tenant_id = 'ten-rv' AND target_id = :t ORDER BY seq"
        return list(conn.scalars(text(sql), {"t": target}))


def test_meeting_schedule_dedupe_hold_cancel(client: TestClient, kc: FakeKeycloak, writes_db: Engine) -> None:
    sign_in(client, kc, **MANAGER)
    body: dict[str, Any] = {**MEETING, "clientId": str(uuid4())}
    key = str(uuid4())
    created = post(client, MEETINGS, body, 201, key=key).json()
    meeting_id = created["id"]
    assert created["status"] == "scheduled" and created["title"] == "Budget review"
    assert created["agenda"] == AGENDA and created["packFileId"] is None
    replayed = post(client, MEETINGS, body, 201, key=key)
    assert replayed.json() == created and replayed.headers.get("Idempotent-Replay") == "true"
    assert post(client, MEETINGS, body, 200).json()["id"] == meeting_id

    assert post(client, f"{MEETINGS}/{meeting_id}/hold", None, 200).json()["status"] == "held"
    post(client, f"{MEETINGS}/{meeting_id}/hold", None, 409)
    post(client, f"{MEETINGS}/{meeting_id}/cancel", {"cancelReason": "Moved"}, 409)
    later = post(client, MEETINGS, {**MEETING, **FUTURE, "clientId": str(uuid4())}, 201).json()
    post(client, f"{MEETINGS}/{later['id']}/hold", None, 409)
    post(client, f"{MEETINGS}/{later['id']}/cancel", {"cancelReason": "  "}, 422, field="cancelReason")
    cancelled = post(client, f"{MEETINGS}/{later['id']}/cancel", {"cancelReason": " Quorum lost "}, 200).json()
    assert cancelled["status"] == "cancelled" and cancelled["cancelReason"] == "Quorum lost"
    post(client, f"{MEETINGS}/{later['id']}/cancel", {"cancelReason": "Again"}, 409)
    assert audits(writes_db, meeting_id) == ["m90.governanceMeeting.scheduled", "m90.governanceMeeting.held"]
    with writes_db.begin() as conn:
        rows = conn.scalars(text("SELECT changes::text FROM audit_events WHERE target_id = :t"), {"t": later["id"]})
        assert all("Quorum lost" not in row and "Budget review" not in row for row in rows)

    fresh = {**MEETING, "clientId": str(uuid4())}
    bad_agenda = [{**AGENDA[0], "order": 2}, AGENDA[1]]
    post(client, MEETINGS, {**fresh, "agenda": bad_agenda}, 422, field="agenda")
    post(client, MEETINGS, {**fresh, "endsAt": PAST["startsAt"]}, 422, field="endsAt")
    post(client, MEETINGS, {**fresh, "endsAt": "2026-12-01T21:00:01Z"}, 422, field="endsAt")
    post(client, MEETINGS, {**fresh, "startsAt": "2026-12-01T09:00:00+05:30"}, 422, field="startsAt")
    post(client, MEETINGS, {**fresh, "clientId": "nope"}, 422, field="clientId")
    post(client, MEETINGS, {**fresh, "bodyId": "m90-body-ls"}, 404)
    presenter = [{**AGENDA[0], "presenterStaffProfileId": "rp-ls-priya-staff"}, AGENDA[1]]
    post(client, MEETINGS, {**fresh, "agenda": presenter}, 404)
    status = text("UPDATE institutions SET status = :s WHERE id = 'ins-rv'")
    with writes_db.begin() as conn:
        before = conn.scalar(text("SELECT status FROM institutions WHERE id = 'ins-rv'"))
        conn.execute(status, {"s": "suspended"})
    try:
        post(client, MEETINGS, {**fresh, "bodyId": "m90-body-sub"}, 409)
        post(client, MEETINGS, fresh, 201)  # a whole-tenant body has no institution to check
    finally:
        with writes_db.begin() as conn:
            conn.execute(status, {"s": before})

    sign_in(client, kc, **READER)
    post(client, MEETINGS, {**MEETING, "clientId": body["clientId"]}, 403)


def test_resolution_minutes_and_ai_decision(client: TestClient, kc: FakeKeycloak, writes_db: Engine) -> None:
    sign_in(client, kc, **MANAGER)
    client_id = str(uuid4())
    created = post(client, RESOLUTIONS, {**RESOLUTION, "clientId": client_id}, 201).json()
    assert created["recordedByStaffProfileId"] == HELEN and created["outcome"] == "passed"
    assert post(client, RESOLUTIONS, {**RESOLUTION, "clientId": client_id}, 200).json()["id"] == created["id"]
    post(client, RESOLUTIONS, {**RESOLUTION, "clientId": str(uuid4())}, 409)
    fresh = {**RESOLUTION, "clientId": str(uuid4()), "number": "RES/2026-03"}
    post(client, RESOLUTIONS, {**fresh, "agendaOrder": 3}, 422, field="agendaOrder")
    post(client, RESOLUTIONS, {**fresh, "meetingId": "m90-meet-2"}, 409)
    post(client, RESOLUTIONS, {**fresh, "meetingId": "m90-meet-ls"}, 404)
    post(client, RESOLUTIONS, {**fresh, "votesFor": 1}, 422, field="outcome")
    post(client, RESOLUTIONS, {**fresh, "outcome": "rejected"}, 422, field="outcome")
    post(client, RESOLUTIONS, {**fresh, "number": "res-1"}, 422, field="number")
    post(client, RESOLUTIONS, {**fresh, "abstentions": -1}, 422, field="abstentions")
    assert post(client, RESOLUTIONS, {**fresh, "outcome": "deferred"}, 201).json()["number"] == "RES/2026-03"

    decision = "governance-minutes-ai-summaries/m90-sum-1/decision"
    post(client, decision, {"decision": "edited", "editedSummary": None}, 422, field="editedSummary")
    post(client, decision, {"decision": "accepted", "editedSummary": "x"}, 422, field="editedSummary")
    accepted = post(client, decision, {"decision": "accepted", "editedSummary": None}, 200).json()
    assert accepted["decision"] == "accepted" and accepted["decidedByStaffProfileId"] == HELEN
    assert accepted["summary"] == "Budget approved." and accepted["aiGenerated"] is True
    post(client, decision, {"decision": "rejected", "editedSummary": None}, 409)
    minutes = client.get(API + "governance-minutes/m90-min-2").json()
    assert minutes["status"] == "draft"  # accepting a summary never approves the minutes (A-4)
    edited = post(
        client,
        "governance-minutes-ai-summaries/m90-sum-2/decision",
        {"decision": "edited", "editedSummary": " Final summary "},
        200,
    ).json()
    assert edited["decision"] == "edited" and edited["summary"] == "Final summary"
    post(client, "governance-minutes-ai-summaries/m90-sum-ls/decision", {"bad": 1}, 404)

    approved = post(client, "governance-minutes/m90-min-2/approve", None, 200).json()
    assert approved["status"] == "approved" and approved["approvedByStaffProfileId"] == HELEN
    assert approved["approvedAt"] is not None
    post(client, "governance-minutes/m90-min-2/approve", None, 409)
    post(client, "governance-minutes/m90-min-ls/approve", None, 404)
    assert audits(writes_db, "m90-min-2") == ["m90.governanceMinutes.approved"]
    assert audits(writes_db, "m90-sum-2") == ["m90.governanceMinutesAiSummary.edited"]


def test_guards_staff_profile_and_module_switch(client: TestClient, kc: FakeKeycloak, writes_db: Engine) -> None:
    routes: tuple[tuple[str, object], ...] = (
        (MEETINGS, {**MEETING, "clientId": str(uuid4())}),
        (f"{MEETINGS}/m90-meet-2/hold", None),
        (f"{MEETINGS}/m90-meet-2/cancel", {"cancelReason": "x"}),
        (RESOLUTIONS, {**RESOLUTION, "clientId": str(uuid4())}),
        ("governance-minutes/m90-min-2/approve", None),
        ("governance-minutes-ai-summaries/m90-sum-1/decision", {"decision": "rejected", "editedSummary": None}),
    )
    for user in (READER, NO_ACCESS):
        sign_in(client, kc, **user)
        for path, data in routes:
            post(client, path, data, 403)
    sign_in(client, kc, **MANAGER)
    for path, data in routes:
        post(client, path, data, 400, key=None)
    for path in (f"{MEETINGS}/nope/hold", f"{MEETINGS}/m90-meet-ls/cancel", "governance-minutes/nope/approve"):
        post(client, path, {"bad": True}, 404)

    profile = text("UPDATE role_profiles SET status = :s WHERE id = :p")
    with writes_db.begin() as conn:
        conn.execute(profile, {"s": "inactive", "p": HELEN})
    try:
        for path, data in routes[3:]:
            post(client, path, data, 403)
        post(client, f"{MEETINGS}/m90-meet-2/cancel", {"cancelReason": "No staff check here (mock)"}, 200)
    finally:
        with writes_db.begin() as conn:
            conn.execute(profile, {"s": "active", "p": HELEN})

    switch = text("UPDATE entitlements SET enabled = :on WHERE tenant_id = 'ten-rv' AND module_id = 'M90'")
    with writes_db.begin() as conn:
        conn.execute(switch, {"on": False})
    try:
        res = post(client, "governance-minutes/m90-min-2/approve", None, 403)
        assert res.json()["error"]["code"] == "module_disabled"
    finally:
        with writes_db.begin() as conn:
            conn.execute(switch, {"on": True})
