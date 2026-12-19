"""M64 reads and database protection."""

from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, inspect, text
from sqlalchemy.exc import DBAPIError

from tests.db.conftest import DbUrls, create_test_database, downgrade, drop_test_database, migrate
from tests.db.m52 import manager
from tests.db.m60 import API
from tests.db.m64 import activities_db as activities_db
from tests.fake_keycloak import FakeKeycloak


def test_reads(client: TestClient, kc: FakeKeycloak, activities_db: Engine) -> None:
    manager(client, kc)
    for path, count in (
        ("campus-events?kind=open_day", 0),
        ("clubs?active=true", 0),
        ("club-memberships?clubId=unknown", 0),
        ("event-registrations?status=registered", 0),
        ("houses?active=true", 1),
        ("house-points?houseId=activity-ten-nb", 0),
        ("event-plan-drafts?decision=pending", 1),
    ):
        response = client.get(API + path)
        assert response.status_code == 200, response.text
        assert response.json()["total"] == count
    for path in (
        "campus-events?from=2026-02-30",
        "campus-events?kind=invalid",
        "clubs?active=maybe",
        "club-memberships?learnerId=",
        "event-registrations?status=invalid",
        "houses?active=unknown",
        "house-points?eventId=",
        "event-plan-drafts?decision=no",
    ):
        assert client.get(API + path).status_code == 422
    with activities_db.begin() as conn:
        conn.execute(text("UPDATE entitlements SET enabled = false WHERE tenant_id = 'ten-nb' AND module_id = 'M64'"))
    try:
        response = client.get(API + "campus-events")
        assert response.status_code == 403
        assert response.json()["error"]["code"] == "module_disabled"
    finally:
        with activities_db.begin() as conn:
            conn.execute(
                text("UPDATE entitlements SET enabled = true WHERE tenant_id = 'ten-nb' AND module_id = 'M64'")
            )


def test_grants(test_db: DbUrls, activities_db: Engine) -> None:
    engine = create_engine(test_db.app_url)
    try:
        for sql in (
            "UPDATE house_points SET points = 1",
            "DELETE FROM house_points",
            "TRUNCATE house_points",
            "DELETE FROM houses",
            "DELETE FROM campus_events",
            "DELETE FROM clubs",
            "DELETE FROM club_memberships",
            "DELETE FROM event_registrations",
            "DELETE FROM event_plan_drafts",
            "INSERT INTO event_plan_drafts SELECT * FROM event_plan_drafts",
        ):
            with pytest.raises(DBAPIError), engine.begin() as conn:
                conn.execute(text("SELECT set_config('app.tenant_id', 'ten-nb', true)"))
                conn.execute(text(sql))
        with engine.begin() as conn:
            conn.execute(text("SELECT set_config('app.tenant_id', 'ten-nb', true)"))
            assert conn.scalar(text("SELECT count(*) FROM houses")) == 1
    finally:
        engine.dispose()


def test_migration_round_trip(postgres: None) -> None:
    name = f"nexus_test_{uuid4().hex[:8]}"
    owner_url, password = create_test_database(name)
    try:
        migrate(owner_url, password)
        engine = create_engine(owner_url)
        try:
            assert "house_points" in inspect(engine).get_table_names()
            downgrade(owner_url, password, "0108_hostel")
            assert "house_points" not in inspect(engine).get_table_names()
            migrate(owner_url, password)
            assert "house_points" in inspect(engine).get_table_names()
        finally:
            engine.dispose()
    finally:
        drop_test_database(name)
