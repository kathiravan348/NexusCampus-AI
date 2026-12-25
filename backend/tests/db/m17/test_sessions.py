from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from tests.db.auth_fixtures import sign_in
from tests.db.m17.test_attendance import API, MARK, TEACHER, csrf, guardian
from tests.db.m17.test_attendance import attendance as attendance
from tests.db.m17.test_attendance import m13_vault as m13_vault
from tests.fake_keycloak import FakeKeycloak


def test_session_lifecycle(client: TestClient, kc: FakeKeycloak, attendance: Engine) -> None:
    sign_in(client, kc)
    url = API + "attendance-sessions"
    data = {"classGroupId": "m17-cg", "date": "2026-06-02", "timetableSlotId": None}
    assert client.post(url, json={**data, "timetableSlotId": "missing"}, headers=csrf(client)).status_code == 400
    result = client.post(url, json=data, headers=csrf(client))
    assert result.status_code == 201, result.text
    path = url + "/" + result.json()["id"]
    assert client.post(url, json=data, headers=csrf(client)).status_code == 409
    assert client.post(path + "/lock", headers=csrf(client)).status_code == 409
    for learner in ("m17-a", "m17-b"):
        assert client.post(path + "/submit", headers=csrf(client)).status_code == 409
        assert (
            client.post(path + "/marks", json={**MARK, "learnerId": learner}, headers=csrf(client)).status_code == 201
        )
    submitted = client.post(path + "/submit", headers=csrf(client)).json()
    assert submitted["status"] == "submitted" and submitted["submittedAt"]
    assert client.post(path + "/lock", headers=csrf(client)).json()["status"] == "locked"
    assert client.post(path + "/marks", json=MARK, headers=csrf(client)).status_code == 409
    guardian(client, kc, attendance)
    assert client.post(url, json=data, headers=csrf(client)).status_code == 403


def test_writes_stop_at_the_place_of_the_role(client: TestClient, kc: FakeKeycloak, attendance: Engine) -> None:
    select = "SELECT id, scope_kind, scope_target_id FROM role_assignments WHERE user_id = 'usr-ls-arjun'"
    with attendance.begin() as conn:
        before = conn.execute(text(select)).all()
        conn.execute(
            text(
                "UPDATE role_assignments SET scope_kind = 'campus', scope_target_id = 'elsewhere' "
                "WHERE user_id = 'usr-ls-arjun'"
            )
        )
    try:
        assert before
        sign_in(client, kc, **TEACHER)
        url = API + "attendance-sessions"
        data = {"classGroupId": "m17-cg", "date": "2026-06-02", "timetableSlotId": None}
        assert client.post(url, json=data, headers=csrf(client)).status_code == 404
        for action in ("submit", "lock", "marks"):
            assert client.post(f"{url}/m17-s1/{action}", json=MARK, headers=csrf(client)).status_code == 403
    finally:
        with attendance.begin() as conn:
            for row in before:
                conn.execute(
                    text("UPDATE role_assignments SET scope_kind = :k, scope_target_id = :t WHERE id = :id"),
                    {"k": row.scope_kind, "t": row.scope_target_id, "id": row.id},
                )
