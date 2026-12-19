"""M65 reads and protection."""

from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, inspect, text
from sqlalchemy.exc import DBAPIError

from tests.db.conftest import DbUrls, create_test_database, downgrade, drop_test_database, migrate
from tests.db.m52 import manager
from tests.db.m60 import API, TENANT_B, tenant_ids
from tests.db.m64 import activities_db as activities_db
from tests.db.m65 import sports_db as sports_db
from tests.fake_keycloak import FakeKeycloak


def test_reads(client: TestClient, kc: FakeKeycloak, sports_db: Engine) -> None:
    manager(client, kc)
    with sports_db.begin() as conn:
        ids = tenant_ids(conn, TENANT_B)
        conn.execute(
            text("""
                INSERT INTO sport_teams (id, tenant_id, sport, name, age_group, gender, active)
                VALUES ('m65-other-tenant', :tenant, 'Football', 'Visitors', NULL, 'mixed', true)
            """),
            {"tenant": TENANT_B},
        )
        conn.execute(
            text("""
                INSERT INTO sport_team_coaches (tenant_id, team_id, position, staff_profile_id)
                VALUES (:tenant, 'm65-other-tenant', 0, :staff)
            """),
            {"tenant": TENANT_B, "staff": ids["staff1"]},
        )
    for path in (
        "sport-teams?active=true",
        "sport-fixtures?teamId=unknown",
        "match-contributions?fixtureId=unknown",
        "training-sessions?from=2026-01-01",
    ):
        response = client.get(API + path)
        assert response.status_code == 200, response.text
        assert response.json()["total"] == 0
    for path in (
        "sport-teams?active=maybe",
        "sport-fixtures?status=invalid",
        "match-contributions?fixtureId=",
        "training-sessions?from=2026-02-30",
        "training-attendance",
    ):
        assert client.get(API + path).status_code == 422
    assert client.get(API + "training-attendance?sessionId=unknown").status_code == 404
    with sports_db.begin() as conn:
        conn.execute(text("UPDATE entitlements SET enabled = false WHERE tenant_id = 'ten-nb' AND module_id = 'M65'"))
    try:
        response = client.get(API + "sport-teams")
        assert response.status_code == 403
        assert response.json()["error"]["code"] == "module_disabled"
    finally:
        with sports_db.begin() as conn:
            conn.execute(
                text("UPDATE entitlements SET enabled = true WHERE tenant_id = 'ten-nb' AND module_id = 'M65'")
            )


def test_privileges(test_db: DbUrls, sports_db: Engine) -> None:
    engine = create_engine(test_db.app_url)
    try:
        for sql in (
            "UPDATE match_contributions SET value = 2",
            "DELETE FROM match_contributions",
            "TRUNCATE match_contributions",
            "UPDATE training_attendance SET status = 'present'",
            "DELETE FROM training_attendance",
            "TRUNCATE training_attendance",
            "DELETE FROM sport_teams",
            "DELETE FROM sport_fixtures",
            "DELETE FROM training_sessions",
            "DELETE FROM fitness_records",
        ):
            with pytest.raises(DBAPIError), engine.begin() as conn:
                conn.execute(text("SELECT set_config('app.tenant_id', 'ten-nb', true)"))
                conn.execute(text(sql))
    finally:
        engine.dispose()


def test_migration_round_trip(postgres: None) -> None:
    name = f"nexus_test_{uuid4().hex[:8]}"
    owner_url, password = create_test_database(name)
    try:
        migrate(owner_url, password)
        engine = create_engine(owner_url)
        try:
            assert "fitness_records" in inspect(engine).get_table_names()
            downgrade(owner_url, password, "0109_activities")
            assert "fitness_records" not in inspect(engine).get_table_names()
            migrate(owner_url, password)
            assert "fitness_records" in inspect(engine).get_table_names()
        finally:
            engine.dispose()
    finally:
        drop_test_database(name)
