from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text

from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.db.m16.test_timetable import API, TEACHER, csrf
from tests.fake_keycloak import FakeKeycloak


def test_setup(client: TestClient, kc: FakeKeycloak, test_db: DbUrls) -> None:
    sign_in(client, kc)
    room: dict[str, object] = {
        "name": "Example room",
        "code": "NX802",
        "kind": "lab",
        "capacity": 32,
        "institutionId": "ins-ls",
        "campusId": None,
    }
    period: dict[str, object] = {"code": "A", "label": "First", "start": "08:00", "end": "08:45", "isBreak": False}
    bells: dict[str, object] = {"name": "Example schedule", "institutionId": "ins-ls", "periods": [period]}
    db = create_engine(test_db.owner_url)
    try:
        for path, data in [("rooms", room), ("bell-schedules", bells)]:
            url = API + path
            response = client.post(url, headers=csrf(client), json=data)
            assert response.status_code == 201, response.text
            assert client.post(url, headers=csrf(client), json=data).status_code == 409
            assert client.post(url, headers=csrf(client), json={**data, "institutionId": "ins-rv"}).status_code == 404
        changes: list[dict[str, object]] = [{"capacity": 0}, {"active": False}, {"campusId": "other"}]
        for change in changes:
            assert client.post(API + "rooms", headers=csrf(client), json={**room, **change}).status_code in (400, 422)
        for other in [{"code": "B"}, {"start": "09:00", "end": "09:15"}]:
            invalid = {**bells, "periods": [period, {**period, **other}]}
            assert client.post(API + "bell-schedules", headers=csrf(client), json=invalid).status_code in (400, 422)
        sign_in(client, kc, **TEACHER)
        assert client.post(API + "rooms", headers=csrf(client), json=room).status_code == 403
    finally:
        with db.begin() as conn:
            conn.execute(text("DELETE FROM rooms WHERE institution_id='ins-ls' AND code='NX802'"))
            conn.execute(text("DELETE FROM bell_schedules WHERE institution_id='ins-ls' AND name='Example schedule'"))
        db.dispose()
