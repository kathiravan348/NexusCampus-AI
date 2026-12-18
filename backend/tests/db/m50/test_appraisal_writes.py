"""M50 write transitions, access, sealed storage and idempotency against PostgreSQL."""

from collections.abc import Iterator
from datetime import datetime
from typing import Any
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from httpx2 import Response
from sqlalchemy import Engine, text

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from tests.db.auth_fixtures import sign_in
from tests.db.m50 import ARJUN, HELEN, PRIYA
from tests.db.m50.test_appraisal import API, GUARDIAN, TEACHER
from tests.db.m50.test_appraisal import appraisal as appraisal
from tests.fake_keycloak import FakeKeycloak

GOAL = {
    "staffEmploymentId": "m50-emp-arjun",
    "appraisalCycleId": "m50-cycle-ls",
    "title": " Plan next term ",
    "dueOn": None,
}
PRIVATE = "Synthetic confidential feedback"
OBSERVATION = {
    "observedStaffProfileId": ARJUN,
    "observedAt": "2026-10-01T12:00:00Z",
    "classGroupId": None,
    "focus": "NEX-467 observation",
    "ratings": [{"criterion": "Preparation", "score": 3.0}],
    "comments": PRIVATE,
}
GOAL_STATUS = "staff-goals/m50-goal-arjun/status"
REVIEW = "appraisal-reviews/m50-review-arjun/"
AI = "appraisal-ai-suggestions/m50-ai-obs/decision"


@pytest.fixture
def records(appraisal: Engine) -> Iterator[Engine]:
    try:
        yield appraisal
    finally:
        with appraisal.begin() as conn:
            conn.execute(text("DELETE FROM staff_goals WHERE title = 'Plan next term'"))
            conn.execute(text("DELETE FROM staff_observations WHERE focus = 'NEX-467 observation'"))


def post(
    client: TestClient,
    route: str,
    status: int,
    body: dict[str, Any] | None = None,
    *,
    key: str | None = "",
) -> Response:
    headers = {CSRF_HEADER: client.cookies[CSRF_COOKIE]}
    if key is not None:
        headers["Idempotency-Key"] = key or str(uuid4())
    response = client.post(API + route, headers=headers, json=body)
    assert response.status_code == status, (route, response.status_code, response.text)
    return response


def test_goal_create_access_and_replay(client: TestClient, kc: FakeKeycloak, records: Engine) -> None:
    sign_in(client, kc, **TEACHER)
    post(client, "staff-goals", 400, GOAL, key=None)
    post(client, "staff-goals", 422, {**GOAL, "title": " "})
    post(client, "staff-goals", 422, {**GOAL, "dueOn": "2026-10-01T00:00:00Z"})
    post(client, "staff-goals", 404, {**GOAL, "staffEmploymentId": "m50-emp-helen"})
    post(client, "staff-goals", 403, {**GOAL, "staffEmploymentId": "m50-emp-priya"})
    post(client, "staff-goals", 404, {**GOAL, "appraisalCycleId": "m50-cycle-rv"})
    with records.begin() as conn:
        conn.execute(text("UPDATE appraisal_cycles SET status = 'closed' WHERE id = 'm50-cycle-ls'"))
    post(client, "staff-goals", 409, GOAL)
    key = str(uuid4())
    created = post(client, "staff-goals", 201, {**GOAL, "appraisalCycleId": None}, key=key).json()
    assert created["title"] == "Plan next term" and created["status"] == "draft"
    replay = post(client, "staff-goals", 201, {**GOAL, "appraisalCycleId": None}, key=key)
    assert replay.headers["Idempotent-Replay"] == "true" and replay.json() == created
    with records.begin() as conn:
        count = conn.scalar(text("SELECT count(*) FROM staff_goals WHERE title = 'Plan next term'"))
        assert count == 1


def test_goal_transition_table(client: TestClient, kc: FakeKeycloak, records: Engine) -> None:
    sign_in(client, kc, **TEACHER)
    post(client, GOAL_STATUS, 403)
    post(client, "staff-goals/m50-goal-priya/status", 404)
    sign_in(client, kc)
    post(client, "staff-goals/m50-goal-helen/status", 404)
    post(client, GOAL_STATUS, 422, {"status": "invalid"})
    outcomes = {
        "draft": {"agreed", "dropped"},
        "agreed": {"achieved", "partly_achieved", "not_achieved", "dropped"},
        "achieved": set(),
        "partly_achieved": set(),
        "not_achieved": set(),
        "dropped": set(),
    }
    for current, allowed in outcomes.items():
        for target in outcomes:
            with records.begin() as conn:
                conn.execute(
                    text("UPDATE staff_goals SET status = :status WHERE id = 'm50-goal-arjun'"),
                    {"status": current},
                )
            response = post(client, GOAL_STATUS, 200 if target in allowed else 409, {"status": target})
            if target in allowed:
                assert response.json()["status"] == target


def test_observations_and_person_bound_replay(client: TestClient, kc: FakeKeycloak, records: Engine) -> None:
    sign_in(client, kc, **TEACHER)
    post(client, "staff-observations", 403, {})
    post(client, "staff-observations/m50-obs-draft/acknowledge", 404)
    sign_in(client, kc)
    post(client, "staff-observations", 422, {**OBSERVATION, "observedStaffProfileId": PRIYA})
    post(client, "staff-observations", 404, {**OBSERVATION, "observedStaffProfileId": HELEN})
    post(client, "staff-observations", 404, {**OBSERVATION, "observedStaffProfileId": "rp-ls-sunita-guardian"})
    post(client, "staff-observations", 404, {**OBSERVATION, "classGroupId": "missing"})
    duplicate = [{"criterion": "Preparation ", "score": 2}, {"criterion": "Preparation", "score": 3}]
    assert post(client, "staff-observations", 422, {**OBSERVATION, "ratings": duplicate}).json()["error"][
        "details"
    ] == [{"path": "ratings", "message": "Invalid appraisal field"}]
    post(client, "staff-observations", 422, {**OBSERVATION, "observedAt": "2026-10-01T12:00:00+00:00"})
    post(client, "staff-observations/m50-obs-authored/share", 403)
    post(client, "staff-observations/missing/share", 404)
    key = str(uuid4())
    created = post(client, "staff-observations", 201, OBSERVATION, key=key).json()
    assert created["status"] == "draft" and created["comments"] == PRIVATE
    assert post(client, "staff-observations", 201, OBSERVATION, key=key).json() == created
    route = "staff-observations/" + created["id"]
    post(client, route + "/acknowledge", 403)

    share_key = str(uuid4())
    assert post(client, route + "/share", 200, key=share_key).json()["status"] == "shared"
    post(client, route + "/share", 409)
    sign_in(client, kc, **TEACHER)
    post(client, route + "/share", 409, key=share_key)
    acknowledged = post(client, route + "/acknowledge", 200).json()
    assert acknowledged["status"] == "acknowledged"
    assert acknowledged["acknowledgedAt"] >= acknowledged["sharedAt"]
    post(client, route + "/acknowledge", 409)
    sign_in(client, kc)
    replay = post(client, route + "/share", 200, key=share_key)
    assert replay.headers["Idempotent-Replay"] == "true" and replay.json() == acknowledged
    with records.begin() as conn:
        stored = conn.scalar(text("SELECT comments FROM staff_observations WHERE id = :id"), created)
        assert isinstance(stored, str) and stored.startswith("v1:") and PRIVATE not in stored
        actions = conn.execute(
            text("SELECT action, changes FROM audit_events WHERE target_id = :id ORDER BY seq"), created
        ).all()
    assert [row.action for row in actions] == [
        "m50.staffObservation.recorded",
        "m50.staffObservation.shared",
        "m50.staffObservation.acknowledged",
    ]
    assert PRIVATE not in str(actions) and "Preparation" not in str(actions)


def test_review_chain_and_sealed_audit(client: TestClient, kc: FakeKeycloak, records: Engine) -> None:
    sign_in(client, kc)
    post(client, REVIEW + "self-review", 403)
    post(client, REVIEW + "sign-off", 403)
    post(client, REVIEW + "manager-review", 409)
    post(client, "appraisal-reviews/m50-review-helen/sign-off", 404)
    with records.begin() as conn:
        baseline = conn.scalar(text("SELECT max(seq) FROM audit_events WHERE tenant_id = 'ten-ls'"))
        conn.execute(
            text(
                "UPDATE appraisal_reviews SET status = 'not_started', overall_rating = NULL, completed_at = NULL, "
                "updated_at = now() + interval '1 day' WHERE id = 'm50-review-arjun'"
            )
        )
        conn.execute(text("UPDATE appraisal_cycles SET status = 'planned' WHERE id = 'm50-cycle-ls'"))
    sign_in(client, kc, **TEACHER)
    post(client, "appraisal-reviews/m50-review-priya/self-review", 404)
    post(client, "appraisal-reviews/m50-review-priya/manager-review", 404)
    post(client, "appraisal-reviews/m50-review-priya/sign-off", 404)
    post(client, REVIEW + "manager-review", 403)
    post(client, REVIEW + "self-review", 409)
    post(client, REVIEW + "sign-off", 409)
    with records.begin() as conn:
        conn.execute(text("UPDATE appraisal_cycles SET status = 'open' WHERE id = 'm50-cycle-ls'"))
    error = post(client, REVIEW + "self-review", 422, {"comments": " ", "private": PRIVATE})
    assert PRIVATE not in error.text
    body = {"comments": PRIVATE}
    key = str(uuid4())
    self_review = post(client, REVIEW + "self-review", 200, body, key=key).json()
    assert self_review["selfComments"] == PRIVATE and self_review["status"] == "manager_review"
    post(client, REVIEW + "self-review", 409, body)
    sign_in(client, kc)
    with records.begin() as conn:
        conn.execute(
            text("UPDATE appraisal_reviews SET reviewer_staff_profile_id = :id WHERE id = 'm50-review-arjun'"),
            {"id": ARJUN},
        )
    post(client, REVIEW + "manager-review", 403)
    with records.begin() as conn:
        conn.execute(
            text("UPDATE appraisal_reviews SET reviewer_staff_profile_id = :id WHERE id = 'm50-review-arjun'"),
            {"id": PRIYA},
        )
    post(client, REVIEW + "manager-review", 422, {**body, "overallRating": "5"})
    completed = post(client, REVIEW + "manager-review", 200, {**body, "overallRating": 5}).json()
    assert completed["status"] == "completed" and completed["managerComments"] == PRIVATE
    assert completed["overallRating"] == 5 and completed["completedAt"] >= self_review["updatedAt"]
    sign_in(client, kc, **TEACHER)
    signed = post(client, REVIEW + "sign-off", 200).json()
    assert signed["status"] == "signed_off" and signed["signedOffAt"] >= signed["completedAt"]
    post(client, REVIEW + "sign-off", 409)
    assert post(client, REVIEW + "self-review", 200, body, key=key).json() == signed
    with records.begin() as conn:
        stored = conn.execute(
            text("SELECT self_comments, manager_comments FROM appraisal_reviews WHERE id = 'm50-review-arjun'")
        ).one()
        events = conn.execute(
            text("SELECT changes FROM audit_events WHERE target_id = 'm50-review-arjun' AND seq > :seq"),
            {"seq": baseline},
        ).all()
    assert all(value.startswith("v1:") and PRIVATE not in value for value in stored)
    assert len(events) == 3 and PRIVATE not in str(events)


def test_ai_decision_and_common_guards(client: TestClient, kc: FakeKeycloak, records: Engine) -> None:
    sign_in(client, kc, **GUARDIAN)
    post(client, AI, 403, key=None)
    sign_in(client, kc, **TEACHER)
    post(client, AI, 404)
    sign_in(client, kc)
    post(client, "appraisal-ai-suggestions/missing/decision", 404)
    post(client, AI, 422, {"decision": "edited"})
    switch = text("UPDATE entitlements SET enabled = :enabled WHERE tenant_id = 'ten-ls' AND module_id = 'M50'")
    with records.begin() as conn:
        conn.execute(switch, {"enabled": False})
    try:
        response = post(client, AI, 403, key=None)
        assert response.json()["error"]["code"] == "module_disabled"
    finally:
        with records.begin() as conn:
            conn.execute(switch, {"enabled": True})
    profile = text("UPDATE role_profiles SET status = :status WHERE id = :id")
    with records.begin() as conn:
        conn.execute(profile, {"status": "inactive", "id": PRIYA})
    try:
        post(client, AI, 403, key=None)
    finally:
        with records.begin() as conn:
            conn.execute(profile, {"status": "active", "id": PRIYA})
    body = {"decision": "accepted"}
    key = str(uuid4())
    response = post(client, AI, 200, body, key=key)
    decided = response.json()
    assert decided["decision"] == "accepted" and decided["decidedByStaffProfileId"] == PRIYA
    decided_at = datetime.fromisoformat(decided["decidedAt"])
    assert decided_at >= datetime.fromisoformat(decided["createdAt"])
    assert decided["text"] == "Suggested next steps."
    replay = post(client, AI, 200, body, key=key)
    assert replay.headers["Idempotent-Replay"] == "true" and replay.json() == decided
    post(client, AI, 409, body)
