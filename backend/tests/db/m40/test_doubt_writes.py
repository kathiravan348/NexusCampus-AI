"""D107 write order, persistent replay, and private audit coverage."""

from datetime import UTC, datetime

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from sqlalchemy.exc import IntegrityError

from nexus.modules.m40 import service
from tests.db.m40 import ANSWER_TEXT, DOUBT_TEXT, TENANT, Data, run, tenant_context
from tests.db.m40 import app_db as app_db
from tests.db.m40 import data as data
from tests.db.m40 import owner as owner
from tests.db.m40 import staff as staff


def csrf(staff: TestClient, key: str | None = None) -> dict[str, str]:
    headers = {"X-CSRF-Token": staff.cookies["nexus_csrf"]}
    if key is not None:
        headers["Idempotency-Key"] = key
    return headers


def test_m40_write_order(staff: TestClient, data: Data, owner: Engine, monkeypatch: pytest.MonkeyPatch) -> None:
    # The profile is active on 4 Dec in India, while the UTC date is still 3 Dec.
    now = datetime(2026, 12, 3, 20, tzinfo=UTC)
    monkeypatch.setattr(service, "_now", lambda: now)
    path = data.path("doubts/{doubt}/answers")
    anonymous = TestClient(staff.app, base_url=str(staff.base_url))
    assert anonymous.post(path).status_code == 401

    def entitlement(enabled: bool) -> None:
        with owner.begin() as db:
            tenant_context(db, TENANT)
            run(
                db,
                "UPDATE entitlements SET enabled = :enabled WHERE tenant_id = :tenant AND module_id = 'M40'",
                tenant=TENANT,
                enabled=enabled,
            )

    with owner.begin() as db:
        tenant_context(db, TENANT)
        run(
            db,
            "UPDATE role_profiles SET effective_from = '2026-12-04', effective_to = '2026-12-04' WHERE id = :id",
            id=data.id("staff"),
        )
        run(db, "DELETE FROM role_permissions WHERE role_id = :role", role=data.id("role"))
    entitlement(False)
    try:
        disabled = staff.post(data.path("doubts/missing/answers"), content=b"{", headers=csrf(staff))
        assert (disabled.status_code, disabled.json()["error"]["code"]) == (403, "module_disabled")
    finally:
        entitlement(True)
    assert staff.get(data.path("doubts")).status_code == 403
    assert staff.post(path, content=b"{", headers=csrf(staff)).status_code == 403

    def grant(permission: str) -> None:
        with owner.begin() as db:
            tenant_context(db, TENANT)
            run(
                db,
                """
                INSERT INTO role_permissions (role_id, permission_code, tenant_id) VALUES (:role, :permission, :tenant)
                """,
                role=data.id("role"),
                permission=permission,
                tenant=TENANT,
            )

    grant("m40.series.read")
    assert staff.get(data.path("doubts")).status_code == 200
    assert staff.post(path, content=b"{", headers=csrf(staff)).status_code == 403
    grant("m40.doubt.answer")
    now = datetime(2026, 12, 3, 18, tzinfo=UTC)
    assert staff.post(path, content=b"{", headers=csrf(staff)).status_code == 403
    now = datetime(2026, 12, 3, 20, tzinfo=UTC)

    for foreign in (
        f"doubts/{data.id('foreign-doubt')}/answers",
        f"doubts/{data.id('foreign-doubt')}/close",
        "doubts/{doubt}/answers/missing/verify",
        f"doubts/{data.id('doubt-two')}/answers/{{ai}}/verify",
        "weak-topic-plans/missing/share",
    ):
        assert staff.post(data.path(foreign), content=b"{", headers=csrf(staff)).status_code == 404
    for route in (
        "doubts/{doubt}/answers",
        "doubts/{doubt}/close",
        "doubts/{doubt}/answers/{ai}/verify",
        "weak-topic-plans/{plan}/share",
    ):
        assert staff.post(data.path(route), content=b"{", headers=csrf(staff)).status_code == 400
    for body, field in (
        (b"{", "body"),
        (b'{"text": 5}', "text"),
        (b'{"text": "  "}', "text"),
        (b'{"text": "works", "privateExtra": true}', "body"),
    ):
        response = staff.post(path, content=body, headers=csrf(staff, "bad-body"))
        assert response.status_code == 422
        assert response.json()["error"]["details"] == [{"path": field, "message": "Invalid test prep field"}]
    saved = staff.post(path, json={"text": ANSWER_TEXT}, headers=csrf(staff, "good-body"))
    assert saved.status_code == 201, saved.text
    assert saved.json()["answeredByStaffProfileId"] == data.id("staff")


def test_m40_mutations_replay_and_audit(
    staff: TestClient, data: Data, owner: Engine, caplog: pytest.LogCaptureFixture
) -> None:
    answer_path = data.path("doubts/{doubt}/answers")
    created = staff.post(answer_path, json={"text": f" {ANSWER_TEXT} "}, headers=csrf(staff, "new-answer"))
    assert created.status_code == 201, created.text
    staff_answer = created.json()
    assert staff_answer["text"] == ANSWER_TEXT
    assert staff_answer["kind"] == "staff"
    assert staff_answer["aiGenerated"] is False
    assert staff_answer["tier"] is None and staff_answer["sources"] == []
    assert staff_answer["answeredByStaffProfileId"] == data.id("staff")
    assert staff_answer["verifiedByStaffProfileId"] is None
    doubts = staff.get(data.path("doubts"), params={"learnerId": data.id("learner")}).json()
    assert doubts["items"][0]["status"] == "answered"
    staff_verify = f"doubts/{{doubt}}/answers/{staff_answer['id']}/verify"
    assert staff.post(data.path(staff_verify), headers=csrf(staff, "verify-staff")).status_code == 409
    for key, route, expected in (
        (
            "verify",
            "doubts/{doubt}/answers/{ai}/verify",
            {"verifiedByStaffProfileId": data.id("staff"), "text": ANSWER_TEXT},
        ),
        ("close", "doubts/{doubt}/close", {"status": "closed", "text": DOUBT_TEXT}),
        ("share", "weak-topic-plans/{plan}/share", {"status": "shared", "sharedByStaffProfileId": data.id("staff")}),
    ):
        path = data.path(route)
        headers = csrf(staff, key)
        changed = staff.post(path, headers=headers)
        assert changed.status_code == 200, changed.text
        assert changed.json().items() >= expected.items()
        replay = staff.post(path, headers=headers)
        assert replay.status_code == 200 and replay.json() == changed.json()
        assert staff.post(path, headers=csrf(staff, f"new-{key}")).status_code == 409

    assert staff.post(answer_path, content=b"{", headers=csrf(staff, "other")).status_code == 422
    assert staff.post(answer_path, json={"text": ANSWER_TEXT}, headers=csrf(staff, "other")).status_code == 409

    with owner.begin() as db:
        tenant_context(db, TENANT)
        stored = db.scalar(text("SELECT text FROM doubt_answers WHERE id = :id"), {"id": staff_answer["id"]})
        assert stored is not None and stored.startswith("v1:") and ANSWER_TEXT not in stored
        events = db.execute(
            text("""
                SELECT action, target_id, changes FROM audit_events WHERE actor_id = :user AND module_id = 'M40'
                ORDER BY seq
            """),
            {"user": data.id("user")},
        ).all()
    assert events == [
        ("m40.doubt.answered", data.id("doubt"), []),
        ("m40.answer.verified", data.id("ai"), []),
        ("m40.doubt.closed", data.id("doubt"), []),
        ("m40.plan.shared", data.id("plan"), []),
    ]
    assert all(value not in caplog.text for value in (DOUBT_TEXT, ANSWER_TEXT))


def test_m40_replay_is_path_scoped_and_precedes_validation(staff: TestClient, data: Data, owner: Engine) -> None:
    path = data.path("doubts/{doubt}/answers")
    other_doubt_id = data.id("doubt-two")
    other_path = data.path(f"doubts/{other_doubt_id}/answers")
    headers = csrf(staff, "same-key")
    body = {"text": ANSWER_TEXT}
    created = staff.post(path, json=body, headers=headers)
    assert created.status_code == 201

    cached = staff.post(path, json=body, headers=headers)
    assert cached.status_code == 201 and cached.json() == created.json()
    assert staff.post(path, content=b"{", headers=headers).status_code == 409
    assert staff.post(other_path, json=body, headers=headers).status_code == 409

    def expire_guard_entry() -> None:
        # Removing the guard entry simulates the end of its 24-hour window.
        with owner.begin() as db:
            tenant_context(db, TENANT)
            run(
                db,
                "DELETE FROM idempotency_keys WHERE tenant_id = :tenant AND user_id = :user",
                tenant=TENANT,
                user=data.id("user"),
            )

    expire_guard_entry()
    stored = staff.post(path, content=b"{", headers=headers)
    assert stored.status_code == 200 and stored.json() == created.json()

    expire_guard_entry()
    other_doubt = staff.post(other_path, json=body, headers=headers)
    assert other_doubt.status_code == 201
    assert other_doubt.json()["id"] != created.json()["id"]

    with owner.begin() as db:
        tenant_context(db, TENANT)
        answered = db.scalars(
            text("""
                SELECT target_id FROM audit_events
                WHERE actor_id = :user AND action = 'm40.doubt.answered' ORDER BY seq
            """),
            {"user": data.id("user")},
        ).all()
    assert answered == [data.id("doubt"), other_doubt_id]


def test_m40_database_rejects_invalid_share(app_db: Engine, data: Data) -> None:
    with app_db.begin() as db:
        tenant_context(db, TENANT)
        with pytest.raises(IntegrityError) as rejected, db.begin_nested():
            run(db, "UPDATE weak_topic_plans SET status = 'shared' WHERE id = :id", id=data.id("plan"))
        assert getattr(rejected.value.orig, "sqlstate", None) == "23514"
        assert db.scalar(text("SELECT status FROM weak_topic_plans WHERE id = :id"), {"id": data.id("plan")}) == "draft"
