"""Monthly attendance papers (NEX-805): counts, privacy, place and audit."""

from typing import Any

from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from tests.db.auth_fixtures import sign_in
from tests.db.m17.test_attendance import API, NOTE, TEACHER, csrf, guardian
from tests.db.m17.test_attendance import attendance as attendance
from tests.db.m17.test_attendance import m13_vault as m13_vault
from tests.fake_keycloak import FakeKeycloak

DATA: dict[str, Any] = {
    "kind": "register",
    "output": "xlsx",
    "classGroupId": "m17-cg",
    "month": "2026-06",
    "mode": "daily",
    "learnerId": None,
    "threshold": None,
}
SESSION = (
    "INSERT INTO attendance_sessions (id, tenant_id, institution_id, mode, date, class_group_id, status, submitted_at) "
    "VALUES (:id, 'ten-ls', 'ins-ls', 'daily', :d, 'm17-cg', :s, CASE WHEN :open THEN NULL ELSE now() END)"
)
MARKED = (
    "INSERT INTO attendance_marks (id, tenant_id, session_id, learner_id, status, method, marked_at) "
    "VALUES (:id, 'ten-ls', :s, :l, :m, 'manual', CAST(:t AS timestamptz))"
)


def fill(engine: Engine) -> None:
    with engine.begin() as conn:
        conn.execute(text("UPDATE attendance_sessions SET status='locked', submitted_at=now() WHERE id='m17-s1'"))
        for name, day, status in (("p1", "2026-06-20", "submitted"), ("p2", "2026-06-21", "open")):
            conn.execute(text(SESSION), {"id": f"m17-{name}", "d": day, "s": status, "open": status == "open"})
        for at, (session, learner, status) in enumerate(
            (("m17-p1", "m17-a", "present"), ("m17-p1", "m17-a", "absent"), ("m17-p1", "m17-b", "remote"))
        ):
            values = {"id": f"m17-pm{at}", "s": session, "l": learner, "m": status, "t": f"2026-06-20T0{at}:00Z"}
            conn.execute(text(MARKED), values)


def test_register_card_and_shortage(client: TestClient, kc: FakeKeycloak, attendance: Engine) -> None:
    fill(attendance)
    sign_in(client, kc, **TEACHER)
    url = API + "attendance-papers"

    def paper(**change: Any) -> dict[str, Any]:
        res = client.post(url, json={**DATA, **change}, headers=csrf(client))
        assert res.status_code == 200, res.text
        assert res.headers["cache-control"] == "private, no-store"
        assert NOTE not in res.text and "note" not in res.text
        return dict(res.json())

    register = paper()
    assert [s["id"] for s in register["sessions"]] == ["m17-s1", "m17-p1"]
    assert register["openSessions"] == 1
    rows = {row["learnerId"]: row for row in register["rows"]}
    assert (rows["m17-a"]["statuses"], rows["m17-a"]["attended"], rows["m17-a"]["counted"]) == (
        ["present", "absent"],
        1,
        2,
    )
    assert rows["m17-b"]["statuses"] == ["present", "remote"]
    assert [r["learnerId"] for r in paper(kind="shortage", threshold=51)["rows"]] == ["m17-a"]
    assert paper(kind="shortage", threshold=50)["rows"] == []
    assert paper(kind="card", learnerId="m17-b", output="print")["rows"] == [rows["m17-b"]]
    assert paper(month="2026-01")["sessions"] == []
    with attendance.connect() as conn:
        actions = conn.execute(
            text("SELECT action, changes::text FROM audit_events WHERE action LIKE 'm17.attendancePaper.%'")
        ).all()
    assert {a for a, _ in actions} >= {"m17.attendancePaper.printed", "m17.attendancePaper.exported"}
    assert all("m17-b" not in changed and "2026" not in changed for _, changed in actions)


def test_refusals(client: TestClient, kc: FakeKeycloak, attendance: Engine) -> None:
    sign_in(client, kc, **TEACHER)
    url = API + "attendance-papers"
    for change, status in (
        ({"threshold": 75}, 400),
        ({"kind": "card"}, 400),
        ({"month": "2026-13"}, 400),
        ({"mode": "event"}, 400),
        ({"classGroupId": "nope"}, 404),
        ({"kind": "card", "learnerId": "nobody"}, 404),
    ):
        assert client.post(url, json={**DATA, **change}, headers=csrf(client)).status_code == status, change
    with attendance.begin() as conn:
        before = conn.execute(
            text("SELECT id, scope_kind, scope_target_id FROM role_assignments WHERE user_id = 'usr-ls-arjun'")
        ).all()
        conn.execute(
            text(
                "UPDATE role_assignments SET scope_kind = 'campus', scope_target_id = 'elsewhere' "
                "WHERE user_id = 'usr-ls-arjun'"
            )
        )
    try:
        assert client.post(url, json=DATA, headers=csrf(client)).status_code == 404
    finally:
        with attendance.begin() as conn:
            for row in before:
                conn.execute(
                    text("UPDATE role_assignments SET scope_kind = :k, scope_target_id = :t WHERE id = :id"),
                    {"k": row.scope_kind, "t": row.scope_target_id, "id": row.id},
                )
    guardian(client, kc, attendance)
    assert client.post(url, json=DATA, headers=csrf(client)).status_code == 403
