"""M47 recruitment writes: transitions, 409 / 422, replay, permissions, tenant boundary and audit (NEX-464)."""

from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from tests.db.auth_fixtures import sign_in
from tests.db.m47.test_recruitment import NOTE, TEACHER, hiring  # noqa: F401 (fixture)
from tests.db.m47.test_staff_records import csrf
from tests.fake_keycloak import FakeKeycloak

API = "/api/v1/"


def _audit(engine: Engine, target: str) -> list[tuple[str, list[dict[str, object]]]]:
    with engine.connect() as conn:
        rows = conn.execute(
            text("SELECT action, changes FROM audit_events WHERE target_id = :t ORDER BY seq"), {"t": target}
        ).all()
    return [(row.action, row.changes) for row in rows]


def test_job_post_publish_close_replay(client: TestClient, kc: FakeKeycloak, hiring: Engine) -> None:  # noqa: F811
    with hiring.begin() as conn:
        conn.execute(text("UPDATE job_posts SET status = 'draft', published_at = NULL WHERE id = 'm47r-post'"))
    sign_in(client, kc)
    url = API + "job-posts/m47r-post/publish"
    missing = client.post(url, headers=csrf(client, None))
    assert missing.status_code == 400 and missing.json()["error"]["details"][0]["path"] == "Idempotency-Key"
    first = client.post(url, headers=csrf(client, "jp-1"))
    assert first.status_code == 200 and first.json()["status"] == "published" and first.json()["publishedAt"]
    assert client.post(url, headers=csrf(client, "jp-1")).json() == first.json()
    assert client.post(url, headers=csrf(client, "jp-2")).status_code == 409
    closed = client.post(API + "job-posts/m47r-post/close", headers=csrf(client, "jp-3")).json()
    assert closed["status"] == "closed" and closed["publishedAt"] == first.json()["publishedAt"]
    assert client.post(API + "job-posts/m47r-post-rv/close", headers=csrf(client, "jp-4")).status_code == 404
    assert [action for action, _ in _audit(hiring, "m47r-post")] == ["m47.jobPost.published", "m47.jobPost.closed"]
    sign_in(client, kc, **TEACHER)
    assert client.post(url, headers=csrf(client, "jp-5")).status_code == 403


def test_stage_moves_and_offers(client: TestClient, kc: FakeKeycloak, hiring: Engine) -> None:  # noqa: F811
    sign_in(client, kc)
    stage = API + "applicants/m47r-app/stage"
    for body, path in (
        ({"stage": "applied", "rejectionReason": None}, "stage"),
        ({"stage": "rejected", "rejectionReason": None}, "rejectionReason"),
        ({"stage": "offer", "rejectionReason": None, "extra": 1}, "body"),
    ):
        res = client.post(stage, json=body, headers=csrf(client, f"bad-{path}"))
        assert res.status_code == 422 and res.json()["error"]["details"][0]["path"] == path
    assert (
        client.post(stage, json={"stage": "hired", "rejectionReason": None}, headers=csrf(client, "s1")).status_code
        == 409
    )
    moved = client.post(stage, json={"stage": "offer", "rejectionReason": None}, headers=csrf(client, "s2"))
    assert moved.status_code == 200 and moved.json()["stage"] == "offer"
    hired = {"stage": "hired", "rejectionReason": None}
    assert client.post(stage, json=hired, headers=csrf(client, "s3")).status_code == 409  # no accepted offer
    offer = API + "offers/m47r-off/"
    assert client.post(offer + "withdraw", headers=csrf(client, "o0")).status_code == 409  # still draft
    sent = client.post(offer + "send", headers=csrf(client, "o1")).json()
    assert sent["status"] == "sent" and sent["sentAt"] and sent["respondedAt"] is None
    bad = client.post(offer + "response", json={"status": "withdrawn"}, headers=csrf(client, "o2"))
    assert bad.status_code == 422 and bad.json()["error"]["details"][0]["path"] == "status"
    accepted = client.post(offer + "response", json={"status": "accepted"}, headers=csrf(client, "o3")).json()
    assert accepted["status"] == "accepted" and accepted["respondedAt"]
    assert client.post(offer + "withdraw", headers=csrf(client, "o4")).status_code == 409
    assert client.post(stage, json=hired, headers=csrf(client, "s4")).json()["stage"] == "hired"
    assert (
        client.post(stage, json={"stage": "withdrawn", "rejectionReason": None}, headers=csrf(client, "s5")).status_code
        == 409
    )
    assert [a for a, _ in _audit(hiring, "m47r-off")] == ["m47.offer.sent", "m47.offer.answered"]


def test_screening_decision_keeps_stage(client: TestClient, kc: FakeKeycloak, hiring: Engine) -> None:  # noqa: F811
    sign_in(client, kc)
    url = API + "cv-screening-suggestions/m47r-cv/decision"
    assert client.post(url, json={"decision": "pending"}, headers=csrf(client, "d0")).status_code == 422
    decided = client.post(url, json={"decision": "overridden"}, headers=csrf(client, "d1")).json()
    assert decided["decision"] == "overridden" and decided["decidedByStaffProfileId"] == "rp-ls-priya-staff"
    assert client.post(url, json={"decision": "accepted"}, headers=csrf(client, "d2")).status_code == 409
    assert client.get(API + "applicants/m47r-app").json()["stage"] == "interview"
    sign_in(client, kc, **TEACHER)
    assert client.post(url, json={"decision": "accepted"}, headers=csrf(client, "d3")).status_code == 403


def test_interview_outcome_panel_and_sealed_notes(client: TestClient, kc: FakeKeycloak, hiring: Engine) -> None:  # noqa: F811
    with hiring.begin() as conn:
        conn.execute(
            text(
                "UPDATE interviews SET status = 'scheduled', scores = '[]', recommendation = NULL WHERE id = 'm47r-int'"
            )
        )
    sign_in(client, kc)
    url = API + "interviews/m47r-int/outcome"
    score = {"criterion": " Phonics ", "staffProfileId": "rp-ls-priya-staff", "score": 5}
    for n, (body, path) in enumerate(
        (
            ({"status": "scheduled", "scores": [], "recommendation": None}, "status"),
            ({"status": "cancelled", "scores": [score], "recommendation": None}, "scores"),
            ({"status": "done", "scores": [score], "recommendation": None}, "recommendation"),
            ({"status": "done", "scores": [score, score], "recommendation": "hire"}, "scores"),
            (
                {
                    "status": "done",
                    "scores": [{**score, "staffProfileId": "rp-ls-arjun-staff"}],
                    "recommendation": "hire",
                },
                "scores",
            ),
        )
    ):
        res = client.post(url, json=body, headers=csrf(client, f"i-bad-{n}"))
        assert res.status_code == 422 and res.json()["error"]["details"][0]["path"] == path, body
    done = client.post(
        url, json={"status": "done", "scores": [score], "recommendation": "hire"}, headers=csrf(client, "i1")
    )
    assert done.status_code == 200, done.text
    assert done.json()["notes"] == NOTE and done.json()["scores"][0]["criterion"] == "Phonics"
    again: dict[str, object] = {"status": "no_show", "scores": [], "recommendation": None}
    assert client.post(url, json=again, headers=csrf(client, "i2")).status_code == 409
    audit = _audit(hiring, "m47r-int")
    assert [a for a, _ in audit] == ["m47.interview.outcomeRecorded"]
    assert "notes" not in {change["field"] for change in audit[0][1]} and NOTE not in str(audit)
