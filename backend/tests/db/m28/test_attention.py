"""The needs-attention list (NEX-852): only work the person may do, at the places of that right, as counts."""

import json
from typing import Any

from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from tests.db.auth_fixtures import sign_in
from tests.db.m28.test_homes import TEACHER, guardian, homes, m13_vault
from tests.fake_keycloak import FakeKeycloak

__all__ = ["homes", "m13_vault"]
URL = "/api/v1/me/attention"


def listed(client: TestClient) -> dict[str, dict[str, Any]]:
    answer = client.get(URL)
    assert answer.status_code == 200, answer.text
    body = answer.json()
    assert {entry["code"] for entry in body["entries"]} <= set(body["checked"])
    return {entry["code"]: entry for entry in body["entries"]}


def test_teacher_leader_and_family(client: TestClient, kc: FakeKeycloak, homes: Engine) -> None:
    assert client.get(URL).status_code == 401
    guardian(client, kc, homes)
    assert client.get(URL).json() | {"generatedAt": ""} == {"entries": [], "checked": [], "generatedAt": ""}

    sign_in(client, kc, **TEACHER)
    assert "registers" not in listed(client)  # the class has no campus and the right is for one campus
    with homes.begin() as conn:
        conn.execute(text("UPDATE class_groups SET campus_id = 'cmp-ls-main' WHERE id = 'm28-cg'"))
    mine = listed(client)
    assert (mine["registers"]["count"], mine["registers"]["late"]) == (2, 1)  # today and exactly 14 days ago
    assert mine["registers"]["urgency"] == "warning" and mine["registers"]["href"] == "/attendance"
    assert "overdueFees" not in client.get(URL).json()["checked"]

    sign_in(client, kc)
    body = client.get(URL).json()
    leader = listed(client)
    assert leader["learnerLeave"]["count"] >= 1 and leader["overdueFees"]["late"] >= 1
    ranks = [("critical", "warning", "info").index(entry["urgency"]) for entry in body["entries"]]
    assert ranks == sorted(ranks)
    assert "m28-a" not in json.dumps(body) and "Test reason" not in json.dumps(body)


def test_done_work_old_registers_and_switched_off_modules(client: TestClient, kc: FakeKeycloak, homes: Engine) -> None:
    sign_in(client, kc)
    before = listed(client)
    with homes.begin() as conn:
        conn.execute(text("UPDATE attendance_sessions SET date = date - 1 WHERE id = 'm28-old'"))
        conn.execute(
            text(
                "UPDATE leave_requests SET status = 'approved', decided_at = now(), "
                "decided_by_staff_profile_id = 'rp-ls-arjun-staff' WHERE id = 'm28-leave'"
            )
        )
    after = listed(client)
    assert after["registers"]["count"] == before["registers"]["count"] - 1
    left = after.get("learnerLeave", {"count": 0})["count"]
    assert left == before["learnerLeave"]["count"] - 1

    held = "SELECT enabled, source FROM entitlements WHERE tenant_id = 'ten-ls' AND module_id = 'M18'"
    switch = "UPDATE entitlements SET enabled = :e, source = :s WHERE tenant_id = 'ten-ls' AND module_id = 'M18'"
    with homes.begin() as conn:
        row = conn.execute(text(held)).one()
        conn.execute(text(switch), {"e": False, "s": "plan"})
    try:
        checked = client.get(URL).json()["checked"]
        assert "registers" in checked and not {"overdueFees", "refunds"} & set(checked)
    finally:
        with homes.begin() as conn:
            conn.execute(text(switch), {"e": row.enabled, "s": row.source})
