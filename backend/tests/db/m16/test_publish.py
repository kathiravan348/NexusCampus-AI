from fastapi.testclient import TestClient
from sqlalchemy import Engine

from tests.db.auth_fixtures import sign_in
from tests.db.m16.test_timetable import API, INPUT, TEACHER, csrf, ids
from tests.db.m16.test_timetable import timetable as timetable
from tests.fake_keycloak import FakeKeycloak


def test_publish(client: TestClient, kc: FakeKeycloak, timetable: Engine) -> None:
    sign_in(client, kc)
    path = API + "timetable-publication/m16-cg"
    url = API + "timetable-slots"
    created = client.post(url, json=INPUT, headers=csrf(client))
    assert created.status_code == 201, created.text
    identity = created.json()["id"]
    data = {"ids": [identity]}
    assert client.get(path).json() == data
    sign_in(client, kc, **TEACHER)
    assert identity not in ids(client.get(url))
    assert client.post(path, json=data, headers=csrf(client)).status_code == 403
    sign_in(client, kc)
    assert client.post(path, json={"ids": ["missing"]}, headers=csrf(client)).status_code == 409
    assert client.post(path, json=data, headers=csrf(client)).status_code == 200
    assert client.post(path, json=data, headers=csrf(client)).status_code == 409
    sign_in(client, kc, **TEACHER)
    assert identity in ids(client.get(url))
    sign_in(client, kc)
    result = client.post(API + "timetable-print", json={"kind": "room", "id": "m16-room"}, headers=csrf(client))
    assert result.status_code == 200
    assert identity in [row["id"] for row in result.json()]
