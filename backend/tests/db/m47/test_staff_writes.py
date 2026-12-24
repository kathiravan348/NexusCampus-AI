"""Staff records and positions are created and changed in the app, bound to the staff profile (NEX-790)."""

from collections.abc import Iterator
from typing import Any
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, delete, text

from nexus.core.models import Base
from tests.db.auth_fixtures import sign_in
from tests.db.m47.test_staff_records import API, TEACHER, csrf
from tests.db.m47.test_staff_records import staff as staff
from tests.fake_keycloak import FakeKeycloak

PRIYA, ARJUN = "rp-ls-priya-staff", "rp-ls-arjun-staff"
POSITION: dict[str, Any] = {
    "institutionId": "ins-ls",
    "campusId": None,
    "code": "ADM-1",
    "title": "Office manager",
    "department": "Office",
    "employmentType": "permanent",
    "headcount": 1,
}
RECORD: dict[str, Any] = {
    "staffProfileId": PRIYA,
    "status": "active",
    "positionId": None,
    "employeeNumber": "LS-100",
    "employmentType": "permanent",
    "startDate": "2026-01-05",
    "endDate": None,
    "probationEndsOn": "2026-07-05",
    "lineManagerStaffProfileId": None,
}
#: The fields of an update: the same without profile and status, with the campus.
UPDATE = {k: v for k, v in RECORD.items() if k not in ("staffProfileId", "status")} | {"campusId": None}
OF_ARJUN = UPDATE | {"employeeNumber": "LS-001", "campusId": "cmp-ls-main", "positionId": "m47-pos"}


@pytest.fixture
def hr(client: TestClient, kc: FakeKeycloak, staff: Engine) -> Iterator["Hr"]:
    sign_in(client, kc)
    try:
        yield Hr(client, staff)
    finally:
        with staff.begin() as conn:
            conn.execute(text("UPDATE staff_employments SET position_id = 'm47-pos' WHERE id = 'm47-emp'"))
            for table in ("staff_employments", "positions"):
                rows = Base.metadata.tables[table]
                conn.execute(delete(rows).where(rows.c.tenant_id == "ten-ls", rows.c.id.not_like("m47-%")))
            conn.execute(text("UPDATE role_profiles SET campus_id = 'cmp-ls-main' WHERE id = :id"), {"id": ARJUN})


class Hr:
    def __init__(self, client: TestClient, engine: Engine) -> None:
        self.client, self.engine = client, engine

    def send(self, method: str, path: str, body: Any, status: int) -> Any:
        headers = csrf(self.client, str(uuid4()))
        answer = self.client.request(method, API + path, json=body, headers=headers)
        assert answer.status_code == status, answer.text
        return answer.json()

    def refuse(self, method: str, path: str, body: Any, status: int) -> str:
        return str(self.send(method, path, body, status)["error"]["details"][0]["path"])

    def position(self, position_id: str) -> dict[str, Any]:
        rows = self.client.get(API + "positions").json()["items"]
        return next(row for row in rows if row["id"] == position_id)

    def members(self) -> dict[str, dict[str, Any]]:
        rows = self.client.get(API + "staff-members").json()["items"]
        return {row["staffProfileId"]: row for row in rows}

    def audits(self, target_id: str) -> list[Any]:
        statement = text("SELECT action, changes::text AS fields FROM audit_events WHERE target_id = :id ORDER BY seq")
        with self.engine.connect() as conn:
            return list(conn.execute(statement, {"id": target_id}))


def test_a_new_record_and_its_position(hr: Hr) -> None:
    members = hr.members()
    assert set(members) == {PRIYA, ARJUN}  # nobody of another tenant
    assert members[PRIYA]["staffEmploymentId"] is None and members[ARJUN]["staffEmploymentId"] == "m47-emp"
    assert members[PRIYA]["name"] and "email" not in members[PRIYA]

    position = hr.send("POST", "positions", POSITION, 201)
    assert (position["status"], position["filledCount"], position["tenantId"]) == ("open", 0, "ten-ls")
    saved = hr.send("POST", "staff-employments", {**RECORD, "positionId": position["id"]}, 201)
    assert saved["bankAccountLast4"] is None and saved["leftReason"] is None and saved["status"] == "active"
    assert hr.position(position["id"])["filledCount"] == 1
    assert hr.members()[PRIYA]["staffEmploymentId"] == saved["id"]
    (audit,) = hr.audits(saved["id"])
    assert audit.action == "m47.staffEmployment.created" and "LS-100" not in audit.fields

    # Without the position it is free again.
    path = f"staff-employments/{saved['id']}"
    changed = hr.send("PUT", path, {**UPDATE, "employmentType": "part_time"}, 200)
    assert (changed["positionId"], changed["employmentType"]) == (None, "part_time")
    assert hr.position(position["id"])["filledCount"] == 0


def test_a_starter_holds_the_place_and_counts_once_active(hr: Hr) -> None:
    position = hr.send("POST", "positions", POSITION, 201)
    record = {**RECORD, "positionId": position["id"], "status": "onboarding"}
    saved = hr.send("POST", "staff-employments", record, 201)
    assert hr.position(position["id"])["filledCount"] == 0
    taken = OF_ARJUN | {"positionId": position["id"]}
    assert hr.refuse("PUT", "staff-employments/m47-emp", taken, 409) == "positionId"
    step = {"status": "active", "leftReason": None, "endDate": None}
    hr.send("POST", f"staff-employments/{saved['id']}/status", step, 200)
    assert hr.position(position["id"])["filledCount"] == 1


def test_leaving_ends_the_staff_profile(hr: Hr) -> None:
    step = {"status": "left", "leftReason": "resigned", "endDate": "2026-06-30"}
    hr.send("POST", "staff-employments/m47-emp/status", step, 200)
    assert hr.members()[ARJUN]["effectiveTo"] == "2026-06-30"
    assert hr.position("m47-pos")["filledCount"] == 0
    assert "m02.staffProfile.ended" in [row.action for row in hr.audits(ARJUN)]
    hr.send("PUT", "staff-employments/m47-emp", OF_ARJUN, 409)  # a closed record stays as it was
    # The person who left can no longer be a manager.
    record = {**RECORD, "lineManagerStaffProfileId": ARJUN}
    assert hr.refuse("POST", "staff-employments", record, 422) == "lineManagerStaffProfileId"


def test_moving_to_another_campus(hr: Hr) -> None:
    assert hr.send("PUT", "staff-employments/m47-emp", OF_ARJUN | {"campusId": None}, 200)["id"] == "m47-emp"
    assert hr.members()[ARJUN]["campusId"] is None
    other = OF_ARJUN | {"campusId": "cmp-rv-north"}
    assert hr.refuse("PUT", "staff-employments/m47-emp", other, 422) == "campusId"


def test_managers_never_form_a_loop(hr: Hr) -> None:
    hr.send("POST", "staff-employments", {**RECORD, "lineManagerStaffProfileId": ARJUN}, 201)
    for manager in (PRIYA, ARJUN, "rp-rv-helen-staff", "rp-ls-sunita-guardian"):
        body = OF_ARJUN | {"lineManagerStaffProfileId": manager}
        assert hr.refuse("PUT", "staff-employments/m47-emp", body, 422) == "lineManagerStaffProfileId"


def test_refused_bodies(hr: Hr) -> None:
    records: list[tuple[dict[str, Any], int, str]] = [
        ({"employeeNumber": "ls 1"}, 422, "employeeNumber"),
        ({"employeeNumber": "LS-001"}, 409, "employeeNumber"),
        ({"endDate": "2025-12-31"}, 422, "endDate"),
        ({"probationEndsOn": "2025-12-31"}, 422, "probationEndsOn"),
        ({"status": "left"}, 422, "status"),
        ({"bankAccountLast4": "1234"}, 422, "body"),
        ({"staffProfileId": ARJUN}, 409, "staffProfileId"),
        ({"staffProfileId": "rp-rv-helen-staff"}, 422, "staffProfileId"),
        ({"staffProfileId": "rp-ls-sunita-guardian"}, 422, "staffProfileId"),
        ({"positionId": "m47-pos-rv"}, 422, "positionId"),
        ({"positionId": "m47-pos-2"}, 409, "positionId"),
    ]
    for body, status, where in records:
        assert hr.refuse("POST", "staff-employments", {**RECORD, **body}, status) == where
    positions: list[tuple[dict[str, Any], int, str]] = [
        ({"code": "tch-1"}, 409, "code"),
        ({"headcount": 0}, 422, "headcount"),
        ({"institutionId": "ins-rv"}, 422, "institutionId"),
        ({"campusId": "cmp-rv-north"}, 422, "campusId"),
    ]
    for body, status, where in positions:
        assert hr.refuse("POST", "positions", {**POSITION, **body}, status) == where
    edit = {**POSITION, "code": "TCH-1"}
    assert hr.refuse("PUT", "positions/m47-pos", {**edit, "institutionId": "ins-rv"}, 422) == "institutionId"
    assert hr.send("PUT", "positions/m47-pos", {**edit, "headcount": 5}, 200)["headcount"] == 5
    hr.send("PUT", "positions/m47-pos-2", {**POSITION, "code": "TCH-2"}, 409)  # closed is final
    hr.send("PUT", "positions/m47-pos-rv", POSITION, 404)
    hr.send("PUT", "staff-employments/m47-emp-rv", UPDATE, 404)
    headers = csrf(hr.client, None)
    answer = hr.client.post(API + "staff-employments", json=RECORD, headers=headers)
    assert answer.status_code == 400 and answer.json()["error"]["details"][0]["path"] == "Idempotency-Key"


def test_headcount_never_falls_below_the_people(hr: Hr) -> None:
    hr.send("POST", "staff-employments", {**RECORD, "positionId": "m47-pos"}, 201)
    small = {**POSITION, "code": "TCH-1", "headcount": 1}
    assert hr.refuse("PUT", "positions/m47-pos", small, 409) == "headcount"


def test_only_where_the_caller_holds_the_right(hr: Hr, kc: FakeKeycloak) -> None:
    saved = hr.send("POST", "staff-employments", RECORD, 201)
    everywhere = hr.send("POST", "positions", POSITION, 201)
    with hr.engine.begin() as conn:
        mine = "SELECT id, scope_kind, scope_target_id FROM role_assignments WHERE user_id = 'usr-ls-priya'"
        before = conn.execute(text(mine)).all()
        conn.execute(
            text(
                "UPDATE role_assignments SET scope_kind = 'campus', scope_target_id = 'cmp-ls-main' "
                "WHERE user_id = 'usr-ls-priya'"
            )
        )
    try:
        assert set(hr.members()) == {ARJUN}
        hr.send("PUT", f"staff-employments/{saved['id']}", UPDATE, 404)
        step = {"status": "on_notice", "leftReason": None, "endDate": None}
        hr.send("POST", f"staff-employments/{saved['id']}/status", step, 404)
        hr.send("PUT", f"positions/{everywhere['id']}", POSITION, 404)
        hr.send("POST", f"positions/{everywhere['id']}/status", {"status": "frozen"}, 404)
        assert hr.refuse("PUT", "staff-employments/m47-emp", OF_ARJUN | {"campusId": None}, 422) == "campusId"
        assert hr.refuse("POST", "positions", POSITION, 422) == "institutionId"
        assert hr.send("POST", "positions", {**POSITION, "code": "ADM-2", "campusId": "cmp-ls-main"}, 201)
    finally:
        with hr.engine.begin() as conn:
            for row in before:
                conn.execute(
                    text("UPDATE role_assignments SET scope_kind = :k, scope_target_id = :t WHERE id = :id"),
                    {"k": row.scope_kind, "t": row.scope_target_id, "id": row.id},
                )
    sign_in(hr.client, kc, **TEACHER)
    assert hr.client.get(API + "staff-members").status_code == 403
    hr.send("POST", "positions", {}, 403)
    hr.send("POST", "staff-employments", {}, 403)
    hr.send("PUT", "staff-employments/m47-emp", {}, 403)
    hr.send("PUT", "positions/m47-pos", {}, 403)
