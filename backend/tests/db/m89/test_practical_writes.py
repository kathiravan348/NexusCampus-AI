"""Exercise practical writes and offline replay on PostgreSQL."""

from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from threading import Barrier
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from tests.db.auth_fixtures import sign_in
from tests.db.m16.test_timetable import TEACHER
from tests.db.m59.test_booking_writes import iso, post, send
from tests.db.m89 import PRACTICAL_ENTRIES
from tests.db.m89.test_practical import PROGRESS_URL
from tests.db.m89.test_practical import practical as practical
from tests.fake_keycloak import FakeKeycloak

ENTRY = "practical-log-entries"
NOTE = "Simulator session complete"
REJECTION = "Repeat the checklist"


@pytest.fixture
def submissions(practical: tuple[Engine, str, str, str, str]) -> Iterator[tuple[Engine, str, str]]:
    engine, _, _, learner, other = practical
    with engine.begin() as conn:
        conn.execute(
            text("""
                INSERT INTO assets (id, tenant_id, institution_id, tag, name, category,
                    purchased_on, purchase_cost, currency, depreciation_method, residual_value, status)
                VALUES ('practical-ls-asset', 'ten-ls', 'ins-ls', 'NEX-478', 'Simulator', 'lab',
                    '2026-01-01', 100, 'INR', 'none', 0, 'in_use'),
                       ('practical-rv-asset', 'ten-rv', 'ins-rv', 'NEX-478', 'Simulator', 'lab',
                    '2026-01-01', 100, 'INR', 'none', 0, 'in_use')
                """)
        )
    try:
        yield engine, learner, other
    finally:
        with engine.begin() as conn:
            conn.execute(PRACTICAL_ENTRIES.delete().where(PRACTICAL_ENTRIES.c.learner_id == learner))
            conn.execute(text("DELETE FROM assets WHERE id IN ('practical-ls-asset', 'practical-rv-asset')"))


def submission(learner: str, **overrides: object) -> dict[str, object]:
    end = datetime.now(UTC).replace(microsecond=123456) - timedelta(hours=1)
    return {
        "clientId": str(uuid4()),
        "competencyId": "practical-ls-flight",
        "learnerId": learner,
        "assetId": "practical-ls-asset",
        "startedAt": iso(end - timedelta(hours=1, minutes=30)),
        "endedAt": iso(end),
        "note": f"  {NOTE}  ",
        "evidenceFileIds": ["opaque-file-id"],
        **overrides,
    }


def assert_audit(engine: Engine, row_id: str, *expected: str) -> None:
    with engine.connect() as conn:
        rows = conn.execute(
            text("SELECT action, changes FROM audit_events WHERE target_id = :id ORDER BY seq"),
            {"id": row_id},
        ).all()
    assert [action for action, _ in rows] == [f"m89.practical.{action}" for action in expected]
    assert all(set(change) == {"field", "sensitive"} for _, fields in rows for change in fields)
    assert NOTE not in str(rows) and REJECTION not in str(rows)


def test_record_and_sign_off_replay_updates_progress(
    client: TestClient, kc: FakeKeycloak, submissions: tuple[Engine, str, str]
) -> None:
    engine, learner, _ = submissions
    sign_in(client, kc, **TEACHER)
    key, sign_key = str(uuid4()), str(uuid4())
    data = submission(learner)
    created = post(client, ENTRY, data, 201, key=key).json()
    row_id = created["id"]
    path = f"{ENTRY}/{row_id}/sign-off"
    assert created == {
        **data,
        "id": row_id,
        "tenantId": "ten-ls",
        "supervisorStaffProfileId": "rp-ls-arjun-staff",
        "status": "submitted",
        "decidedAt": None,
        "rejectionNote": None,
        "createdAt": created["createdAt"],
        "updatedAt": created["createdAt"],
        "note": NOTE,
    }
    assert client.get(PROGRESS_URL, params={"learnerId": learner}).json()["items"][0]["signedOffCount"] == 0
    signed = post(client, path, None, 200, key=sign_key).json()
    assert signed["status"] == "signed_off" and signed["decidedAt"] == signed["updatedAt"]
    for route, body, original in ((ENTRY, data, key), (path, None, sign_key)):
        replay = post(client, route, body, 200, key=original)
        assert replay.headers["Idempotent-Replay"] == "true" and replay.json() == signed
        assert post(client, route, body, 200).json() == signed
    post(client, ENTRY, {**data, "note": "Changed"}, 409, key=key, field="Idempotency-Key")
    post(client, f"{ENTRY}/{row_id}/reject", {"note": REJECTION}, 409)
    [progress] = client.get(PROGRESS_URL, params={"learnerId": learner}).json()["items"]
    assert (progress["signedOffCount"], progress["signedOffHours"]) == (1, 1.5)
    assert_audit(engine, row_id, "record", "signOff")


def test_supervisor_scope_and_manager_rejection(
    client: TestClient, kc: FakeKeycloak, submissions: tuple[Engine, str, str]
) -> None:
    engine, learner, _ = submissions
    sign_in(client, kc)
    data = submission(learner)
    record_key, reject_key = str(uuid4()), str(uuid4())
    created = post(client, ENTRY, data, 201, key=record_key).json()
    row_id = created["id"]
    reject = f"{ENTRY}/{row_id}/reject"
    sign_off = f"{ENTRY}/{row_id}/sign-off"
    sign_in(client, kc, **TEACHER)
    post(client, ENTRY, data, 409)
    post(client, ENTRY, data, 409, key=record_key)
    post(client, sign_off, None, 404)
    post(client, reject, {"note": REJECTION}, 404, key=reject_key)

    teacher_data = submission(learner)
    teacher_key = str(uuid4())
    teacher_entry = post(client, ENTRY, teacher_data, 201, key=teacher_key).json()
    teacher_reject = f"{ENTRY}/{teacher_entry['id']}/reject"
    sign_in(client, kc)
    post(client, reject, {"note": REJECTION}, 200, key=reject_key)
    post(client, ENTRY, teacher_data, 409, key=teacher_key, field="Idempotency-Key")
    assert post(client, ENTRY, teacher_data, 200).json() == teacher_entry
    post(client, teacher_reject, {}, 422, field="note", key=reject_key)
    post(client, teacher_reject, {"note": " \ufeff "}, 422, field="note", key=reject_key)
    rejected = post(client, teacher_reject, {"note": f"  {REJECTION}  "}, 200, key=reject_key).json()
    assert rejected["status"] == "rejected" and rejected["rejectionNote"] == REJECTION
    assert rejected["decidedAt"] == rejected["updatedAt"]
    assert post(client, teacher_reject, {"note": f"  {REJECTION}  "}, 200, key=reject_key).json() == rejected
    post(client, teacher_reject, {"note": REJECTION}, 409)
    post(client, f"{ENTRY}/{teacher_entry['id']}/sign-off", None, 409)
    sign_in(client, kc, **TEACHER)
    post(client, teacher_reject, {"note": f"  {REJECTION}  "}, 409, key=reject_key, field="Idempotency-Key")
    assert_audit(engine, row_id, "record", "reject")
    assert_audit(engine, teacher_entry["id"], "record", "reject")


def test_gate_and_field_errors(client: TestClient, kc: FakeKeycloak, submissions: tuple[Engine, str, str]) -> None:
    engine, learner, other = submissions
    assert client.post("/api/v1/" + ENTRY).status_code == 401
    sign_in(client, kc, **TEACHER)
    data = submission(learner)
    assert send(client, ENTRY, data, None).status_code == 400
    post(client, ENTRY, data, 400, key="x" * 300, field="Idempotency-Key")
    for route in ("sign-off", "reject"):
        post(client, f"{ENTRY}/practical-rv-entry-1/{route}", {}, 404)
        post(client, f"{ENTRY}/absent/{route}", {}, 404)
    for field, value in (
        ("competencyId", "practical-rv-flight"),
        ("learnerId", other),
        ("assetId", "practical-rv-asset"),
        ("endedAt", data["startedAt"]),
        ("evidenceFileIds", ["same", "same"]),
        ("clientId", "not-a-uuid"),
    ):
        post(client, ENTRY, {**data, field: value}, 422, field=field)
    post(client, ENTRY, {**data, "supervisorStaffProfileId": "injected"}, 422, field="body")
    future = datetime.now(UTC) + timedelta(hours=1)
    post(
        client,
        ENTRY,
        {**data, "startedAt": iso(future), "endedAt": iso(future + timedelta(hours=1))},
        422,
        field="endedAt",
    )
    post(
        client,
        ENTRY,
        {**data, "startedAt": iso(future - timedelta(days=2))},
        422,
        field="endedAt",
    )
    with engine.begin() as conn:
        conn.execute(text("UPDATE entitlements SET enabled = false WHERE tenant_id = 'ten-ls' AND module_id = 'M89'"))
    post(client, ENTRY, data, 403)
    with engine.begin() as conn:
        conn.execute(text("UPDATE entitlements SET enabled = true WHERE tenant_id = 'ten-ls' AND module_id = 'M89'"))
        conn.execute(text("UPDATE role_profiles SET status = 'inactive' WHERE id = 'rp-ls-arjun-staff'"))
    try:
        post(client, ENTRY, data, 403)
    finally:
        with engine.begin() as conn:
            conn.execute(text("UPDATE role_profiles SET status = 'active' WHERE id = 'rp-ls-arjun-staff'"))


def test_concurrent_offline_submissions(
    client: TestClient, kc: FakeKeycloak, submissions: tuple[Engine, str, str]
) -> None:
    engine, learner, _ = submissions
    sign_in(client, kc, **TEACHER)
    data = submission(learner)
    barrier = Barrier(2, timeout=10)

    def submit() -> tuple[int, str]:
        barrier.wait()
        response = send(client, ENTRY, data, str(uuid4()))
        assert response.status_code in (200, 201), response.text
        return response.status_code, str(response.json()["id"])

    with ThreadPoolExecutor(max_workers=2) as executor:
        first, second = executor.map(lambda _: submit(), range(2))
    assert sorted((first[0], second[0])) == [200, 201] and first[1] == second[1]
    assert_audit(engine, first[1], "record")
