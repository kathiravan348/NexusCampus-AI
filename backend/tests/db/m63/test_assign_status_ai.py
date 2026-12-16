"""M63 management and AI decisions on real PostgreSQL."""

from datetime import datetime
from hashlib import sha256

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from tests.db.auth_fixtures import sign_in
from tests.db.m63 import BODY, SUBJECT
from tests.db.m63.test_raise_comment import ARJUN, OWN, REQUESTS, _headers
from tests.db.m63.test_raise_comment import desk as desk
from tests.fake_keycloak import FakeKeycloak

SUGGESTIONS = "/api/v1/service-desk-ai-suggestions"
DECISION = f"{SUGGESTIONS}/m63-ls-suggestion/decision"
EDITED_DRAFT = "Edited answer requiring a human decision"
STATUS_NOTE = "A requester-visible status note"


def _assign(request_id: str) -> str:
    return f"{REQUESTS}/{request_id}/assign"


def _status(request_id: str = OWN) -> str:
    return f"{REQUESTS}/{request_id}/status"


def _recorded_response(desk: Engine, path: str, key: str) -> str | None:
    scope = ("M63", "ten-ls", "usr-ls-priya", path, key)
    hashed = sha256(repr(scope).encode()).hexdigest()
    with desk.connect() as conn:
        row = conn.execute(
            text("SELECT status_code, user_id, response #>> '{}' AS payload FROM idempotency_keys WHERE key = :key"),
            {"key": hashed},
        ).one()
        assert (row.status_code, row.user_id) == (200, "usr-ls-priya")
        payload = row.payload
        assert payload is None or isinstance(payload, str)
        return payload


def test_assign_requires_manage_and_keeps_named_people_out(client: TestClient, kc: FakeKeycloak, desk: Engine) -> None:
    assignee = {"staffProfileId": "rp-ls-arjun-staff"}
    sign_in(client, kc, **ARJUN)
    assert client.post(_assign(OWN), json=assignee, headers=_headers(client)).status_code == 403

    sign_in(client, kc)
    assert client.post(_assign(OWN), json=assignee, headers=_headers(client)).status_code == 400
    for row_id in ("m63-ls-named", "m63-rv-own"):
        assert client.post(_assign(row_id), json=assignee, headers=_headers(client, "hidden")).status_code == 404
    for name in ("per-ls-arjun", "rp-ls-arjun-staff"):
        with desk.begin() as conn:
            conn.execute(
                text("UPDATE service_requests SET named_person_ids = ARRAY[:name] WHERE id = 'm63-ls-named'"),
                {"name": name},
            )
        denied = client.post(_assign("m63-ls-named"), json=assignee, headers=_headers(client, name))
        assert denied.status_code == 422 and denied.json()["error"]["details"][0]["path"] == "staffProfileId"
    other = client.post(
        _assign(OWN), json={"staffProfileId": "rp-rv-helen-staff"}, headers=_headers(client, "other-tenant")
    )
    assert other.status_code == 422
    assigned = client.post(_assign(OWN), json=assignee, headers=_headers(client, "assign"))
    assert assigned.status_code == 200, assigned.text
    assert assigned.json()["assignedToStaffProfileId"] == assignee["staffProfileId"]
    cached = client.post(_assign(OWN), json=assignee, headers=_headers(client, "assign"))
    assert cached.status_code == 200 and cached.json() == assigned.json()
    stored = _recorded_response(desk, _assign(OWN), "assign")
    assert stored is not None and stored.startswith("v1:") and SUBJECT not in stored and BODY not in stored
    with desk.connect() as conn:
        row = conn.execute(
            text(
                "SELECT visibility, text FROM service_request_events "
                "WHERE service_request_id = :id AND kind = 'assignment'"
            ),
            {"id": OWN},
        ).one()
        assert tuple(row) == ("internal", None)


def test_status_transitions_and_resolution_dates(client: TestClient, kc: FakeKeycloak, desk: Engine) -> None:
    sign_in(client, kc)
    rejected = client.post(_status(), json={"toStatus": "closed", "note": None}, headers=_headers(client, "bad"))
    assert rejected.status_code == 409
    resolved_at = None
    for n, status in enumerate(("waiting", "in_progress", "waiting", "resolved", "in_progress", "resolved", "closed")):
        response = client.post(
            _status(), json={"toStatus": status, "note": STATUS_NOTE}, headers=_headers(client, f"status-{n}")
        )
        assert response.status_code == 200, response.text
        row = response.json()
        assert row["status"] == status
        if status == "resolved":
            resolved_at = row["resolvedAt"]
            assert isinstance(resolved_at, str) and datetime.fromisoformat(resolved_at).tzinfo is not None
        elif status == "closed":
            assert row["resolvedAt"] == resolved_at
        else:
            assert row["resolvedAt"] is None
    assert (
        client.post(
            _status(), json={"toStatus": "in_progress", "note": None}, headers=_headers(client, "closed-status")
        ).status_code
        == 409
    )
    assert (
        client.post(
            _assign(OWN), json={"staffProfileId": "rp-ls-arjun-staff"}, headers=_headers(client, "closed-assign")
        ).status_code
        == 409
    )
    with desk.connect() as conn:
        notes = conn.execute(
            text(
                "SELECT visibility, text FROM service_request_events "
                "WHERE service_request_id = :id AND kind = 'status_change'"
            ),
            {"id": OWN},
        ).all()
        assert len(notes) == 7
        assert all(
            row.visibility == "requester" and row.text.startswith("v1:") and STATUS_NOTE not in row.text
            for row in notes
        )
    listed = client.get("/api/v1/service-request-events", params={"serviceRequestId": OWN})
    assert STATUS_NOTE in {event["text"] for event in listed.json()["items"]}
    stored = _recorded_response(desk, _status(), "status-0")
    assert stored is not None and stored.startswith("v1:") and SUBJECT not in stored and BODY not in stored


@pytest.mark.usefixtures("desk")
def test_requester_can_only_withdraw_an_owned_request(client: TestClient, kc: FakeKeycloak) -> None:
    sign_in(client, kc, **ARJUN)
    wrong = client.post(_status(), json={"toStatus": "waiting", "note": None}, headers=_headers(client, "not-manage"))
    assert wrong.status_code == 403
    hidden = client.post(
        _status("m63-ls-another"), json={"toStatus": "withdrawn", "note": None}, headers=_headers(client, "hidden")
    )
    assert hidden.status_code == 404
    withdrawn = client.post(
        _status(), json={"toStatus": "withdrawn", "note": None}, headers=_headers(client, "withdraw")
    )
    assert withdrawn.status_code == 200 and withdrawn.json()["status"] == "withdrawn"
    forbidden_replay = client.post(
        _status(), json={"toStatus": "waiting", "note": None}, headers=_headers(client, "withdraw")
    )
    assert forbidden_replay.status_code == 403


def test_ai_decision_seals_and_only_replays_for_the_decider(client: TestClient, kc: FakeKeycloak, desk: Engine) -> None:
    sign_in(client, kc)
    for suggestion in ("m63-ls-named", "m63-rv-suggestion"):
        hidden = client.post(f"{SUGGESTIONS}/{suggestion}/decision", json={}, headers=_headers(client, "invisible"))
        assert hidden.status_code == 404
    invalid = client.post(
        DECISION, json={"decision": "edited", "editedText": None}, headers=_headers(client, "invalid-edit")
    )
    assert invalid.status_code == 422 and invalid.json()["error"]["details"][0]["path"] == "editedText"
    data = {"decision": "edited", "editedText": EDITED_DRAFT}
    decided = client.post(DECISION, json=data, headers=_headers(client, "decide"))
    assert decided.status_code == 200, decided.text
    assert decided.json()["draftText"] == EDITED_DRAFT
    assert decided.json()["decidedByStaffProfileId"] == "rp-ls-priya-staff"
    again = client.post(DECISION, json=data, headers=_headers(client, "decide"))
    assert again.status_code == 200 and again.json() == decided.json()
    assert again.headers["Idempotent-Replay"] == "true"
    assert _recorded_response(desk, DECISION, "decide") is None
    changed = client.post(
        DECISION, json={"decision": "rejected", "editedText": None}, headers=_headers(client, "decide")
    )
    assert changed.status_code == 409
    assert changed.json()["error"]["details"][0]["path"] == "Idempotency-Key"
    assert client.post(DECISION, json=data, headers=_headers(client, "new-decision")).status_code == 409
    with desk.begin() as conn:
        stored = conn.scalar(text("SELECT draft_text FROM service_desk_ai_suggestions WHERE id = 'm63-ls-suggestion'"))
        assert stored.startswith("v1:") and EDITED_DRAFT not in stored
        assert conn.scalar(text("SELECT status FROM service_requests WHERE id = :id"), {"id": OWN}) == "open"
        conn.execute(
            text(
                "INSERT INTO role_assignments (id, tenant_id, user_id, role_id, scope_kind, scope_target_id, "
                "effective_from, effective_to, granted_by) VALUES ('ra-m63-alt-manager', 'ten-ls', 'usr-ls-arjun', "
                "'role-ls-admin', 'institution', 'ins-ls', '2026-01-01', NULL, 'usr-ls-priya')"
            )
        )
    try:
        sign_in(client, kc, **ARJUN)
        refused = client.post(DECISION, json=data, headers=_headers(client, "decide"))
        assert refused.status_code == 409 and EDITED_DRAFT not in refused.text
    finally:
        with desk.begin() as conn:
            conn.execute(text("DELETE FROM role_assignments WHERE id = 'ra-m63-alt-manager'"))


def test_management_routes_require_module_and_active_decider(
    client: TestClient, kc: FakeKeycloak, desk: Engine
) -> None:
    sign_in(client, kc)
    switch = text("UPDATE entitlements SET enabled = :enabled WHERE tenant_id = 'ten-ls' AND module_id = 'M63'")
    with desk.begin() as conn:
        conn.execute(switch, {"enabled": False})
    try:
        for url in (_assign(OWN), _status(), DECISION):
            response = client.post(url, json={}, headers=_headers(client))
            assert response.status_code == 403 and response.json()["error"]["code"] == "module_disabled"
    finally:
        with desk.begin() as conn:
            conn.execute(switch, {"enabled": True})
    coverage = text("UPDATE role_profiles SET effective_to = :until WHERE id = 'rp-ls-priya-staff'")
    with desk.begin() as conn:
        previous = conn.scalar(text("SELECT effective_to FROM role_profiles WHERE id = 'rp-ls-priya-staff'"))
        conn.execute(coverage, {"until": datetime(2026, 1, 2).date()})
    try:
        assert client.post(DECISION, json={}, headers=_headers(client)).status_code == 403
    finally:
        with desk.begin() as conn:
            conn.execute(coverage, {"until": previous})
