"""M65 team and fixture writes."""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from sqlalchemy.exc import DBAPIError, IntegrityError

from tests.db.m52 import key, manager, post
from tests.db.m60 import API, TENANT_A, tenant_ids
from tests.db.m64 import activities_db as activities_db
from tests.db.m65 import sports_db as sports_db
from tests.db.m65 import team_input
from tests.fake_keycloak import FakeKeycloak


def test_writes(client: TestClient, kc: FakeKeycloak, sports_db: Engine) -> None:
    manager(client, kc)
    with sports_db.begin() as conn:
        ids = tenant_ids(conn, TENANT_A)
    body = team_input(ids["staff1"])
    assert client.post(API + "sport-teams", json=body).status_code == 422
    post(client, "sport-teams", team_input(ids["learner_rp"]), 404)
    headers = key()
    response = client.post(API + "sport-teams", json=body, headers=headers)
    assert response.status_code == 201, response.text
    team = response.json()
    assert client.post(API + "sport-teams", json=body, headers=headers).json() == team
    path = f"sport-teams/{team['id']}"
    assert client.patch(API + path, json={"name": "Football"}, headers=key()).status_code == 200
    post(client, path + "/squad", {"squad": [{"learnerId": ids["learner"], "position": None, "captain": True}]}, 200)
    fixture = post(
        client,
        "sport-fixtures",
        {
            "teamId": team["id"],
            "opponentKind": "school",
            "opponentName": "Other school",
            "houseId": None,
            "startsAt": "2026-12-20T10:00:00Z",
            "venue": "Field",
            "homeAway": "home",
            "eventId": None,
        },
        201,
    )
    path = f"sport-fixtures/{fixture['id']}"
    contribution = {"learnerId": ids["learner"], "kind": "goal", "value": 1, "minute": 10}
    post(client, path + "/contributions", contribution, 409)
    result = post(client, path + "/result", {"ourScore": 2, "theirScore": 1}, 200)
    assert result["outcome"] == "win"
    post(client, path + "/result", {"ourScore": 2, "theirScore": 1}, 409)
    assert client.patch(API + path, json={"venue": "Other field"}, headers=key()).status_code == 409
    post(client, path + "/contributions", contribution, 201)
    for change in (
        "sport = ' '",
        "name = repeat('a', 201)",
        "age_group = repeat('a', 21)",
        "gender = 'invalid'",
    ):
        with pytest.raises(IntegrityError), sports_db.begin() as conn:
            conn.execute(text(f"UPDATE sport_teams SET {change} WHERE id = :id"), {"id": team["id"]})  # noqa: S608
    for sql in (
        "UPDATE sport_team_coaches SET position = 4",
        "UPDATE sport_team_squad SET position = 60",
        "UPDATE sport_team_squad SET squad_position = ' '",
    ):
        with pytest.raises(IntegrityError), sports_db.begin() as conn:
            conn.execute(text(sql))
    for sql in (
        "UPDATE match_contributions SET value = 2",
        "DELETE FROM match_contributions",
        "TRUNCATE match_contributions",
    ):
        with pytest.raises(DBAPIError), sports_db.begin() as conn:
            conn.execute(text(sql))
    for change in (
        "status = 'scheduled'",
        "outcome = 'loss'",
        "opponent_kind = 'house'",
        "our_score = 1000",
        "their_score = -1",
        "venue = repeat('a', 101)",
        "opponent_name = ' '",
        "opponent_kind = 'invalid'",
        "home_away = 'invalid'",
        "updated_at = created_at - interval '1 second'",
    ):
        with pytest.raises(IntegrityError), sports_db.begin() as conn:
            conn.execute(text(f"UPDATE sport_fixtures SET {change} WHERE id = :id"), {"id": fixture["id"]})  # noqa: S608
    assert client.get(API + "sport-fixtures?status=played").json()["items"] == [result]
    assert client.get(API + f"match-contributions?fixtureId={fixture['id']}").json()["total"] == 1
    assert client.patch(API + f"sport-teams/{team['id']}", json={"active": False}, headers=key()).status_code == 200
    post(
        client,
        "sport-fixtures",
        {
            "teamId": team["id"],
            "opponentKind": "club",
            "opponentName": "Other club",
            "houseId": None,
            "startsAt": "2026-12-20T10:00:00Z",
            "venue": "Field",
            "homeAway": "neutral",
            "eventId": None,
        },
        409,
    )
