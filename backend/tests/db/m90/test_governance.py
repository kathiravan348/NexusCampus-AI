"""M90 governance read API: routes, filters, minutes visibility, JSONB order, checks, RLS, grants (NEX-453)."""

from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, inspect, text
from sqlalchemy.exc import IntegrityError, ProgrammingError

from nexus.core.models import Base
from nexus.modules.m90 import models
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.db.m90 import AGENDA, HELEN, cleanup, seed
from tests.fake_keycloak import FakeKeycloak

API = "/api/v1/"
MANAGER: dict[str, Any] = {"organization": ["ten-rv"], "email": "helen.carter@riverside.example.edu", "sub": "kc-helen"}
READER: dict[str, Any] = {"organization": ["ten-rv"], "email": "tom.walsh@riverside.example.edu", "sub": "kc-tom"}
NO_ACCESS: dict[str, Any] = {"organization": ["ten-rv"], "email": "grace.bennett@family.test", "sub": "kc-grace"}


@pytest.fixture
def governance(test_db: DbUrls) -> Iterator[Engine]:
    engine = create_engine(test_db.owner_url)
    with engine.begin() as conn:
        seed(conn)
        # Riverside lives in the EU cell; the test app serves the IN cell (as the M87 tests).
        conn.execute(text("UPDATE tenants SET region = 'in' WHERE id = 'ten-rv'"))
    try:
        yield engine
    finally:
        with engine.begin() as conn:
            cleanup(conn)
            conn.execute(text("UPDATE tenants SET region = 'eu' WHERE id = 'ten-rv'"))
        engine.dispose()


def ids(client: TestClient, route: str, **params: str) -> list[str]:
    res = client.get(API + route, params=params)
    assert res.status_code == 200, (route, res.text)
    return [row["id"] for row in res.json()["items"] if row["id"].startswith("m90-")]


@pytest.mark.usefixtures("governance")
def test_manager_reads_filters_and_jsonb_order(client: TestClient, kc: FakeKeycloak) -> None:
    sign_in(client, kc, **MANAGER)
    assert ids(client, "governance-bodies") == ["m90-body-board", "m90-body-sub"]
    board = client.get(API + "governance-bodies").json()["items"]
    board = next(row for row in board if row["id"] == "m90-body-board")
    assert board["members"][0] == {"staffProfileId": HELEN, "role": "chair"} and board["institutionId"] is None
    assert ids(client, "governance-meetings") == ["m90-meet-1", "m90-meet-2"]
    assert ids(client, "governance-meetings", bodyId="m90-body-sub") == ["m90-meet-2"]
    meeting = client.get(API + "governance-meetings/m90-meet-1").json()
    assert meeting["agenda"] == AGENDA and "clientId" not in meeting
    assert ids(client, "governance-resolutions", meetingId="m90-meet-1") == ["m90-res-1"]
    assert ids(client, "governance-minutes") == ["m90-min-1", "m90-min-2"]
    assert ids(client, "governance-minutes", meetingId="m90-meet-2") == []
    assert client.get(API + "governance-minutes/m90-min-2").json()["status"] == "draft"
    summaries = client.get(API + "governance-minutes-ai-summaries", params={"minutesId": "m90-min-2"}).json()
    [summary] = summaries["items"]
    assert summary["aiGenerated"] is True and summary["actionItems"][0]["dueOn"] == "2027-01-15"
    for route, params in (
        ("governance-meetings", {"bodyId": "m90-body-ls"}),
        ("governance-meetings/m90-meet-ls", None),
        ("governance-resolutions", {"meetingId": "m90-meet-ls"}),
        ("governance-minutes", {"meetingId": "m90-meet-missing"}),
        ("governance-minutes/m90-min-ls", None),
        ("governance-minutes-ai-summaries", {"minutesId": "m90-min-ls"}),
    ):
        res = client.get(API + route, params=params)
        assert res.status_code == 404 and res.json()["error"]["code"] == "not_found", (route, params)


@pytest.mark.usefixtures("governance")
def test_reader_visibility_permissions_and_module_switch(client: TestClient, kc: FakeKeycloak, test_db: DbUrls) -> None:
    sign_in(client, kc, **NO_ACCESS)
    assert client.get(API + "governance-bodies").status_code == 403
    sign_in(client, kc, **READER)
    assert ids(client, "governance-minutes") == ["m90-min-1"]
    assert client.get(API + "governance-minutes/m90-min-2").status_code == 404
    assert client.get(API + "governance-minutes/m90-min-1").status_code == 200
    assert client.get(API + "governance-minutes-ai-summaries").status_code == 403
    assert ids(client, "governance-resolutions") == ["m90-res-1"]
    sign_in(client, kc)  # Little Steps: M90 is not switched on
    res = client.get(API + "governance-bodies")
    assert res.status_code == 403 and res.json()["error"]["code"] == "module_disabled"

    owner = create_engine(test_db.owner_url)
    sign_in(client, kc, **MANAGER)
    switch = text("UPDATE entitlements SET enabled = :on WHERE tenant_id = 'ten-rv' AND module_id = 'M90'")
    with owner.begin() as conn:
        conn.execute(switch, {"on": False})
    try:
        res = client.get(API + "governance-bodies")
        assert res.status_code == 403 and res.json()["error"]["code"] == "module_disabled"
    finally:
        with owner.begin() as conn:
            conn.execute(switch, {"on": True})
        owner.dispose()


BAD: tuple[str, ...] = (
    "UPDATE governance_bodies SET kind = 'senate' WHERE id = 'm90-body-board'",
    "UPDATE governance_bodies SET name = ' ' WHERE id = 'm90-body-board'",
    "UPDATE governance_bodies SET parent_body_id = 'm90-body-sub' WHERE id = 'm90-body-board'",
    "UPDATE governance_bodies SET parent_body_id = NULL WHERE id = 'm90-body-sub'",
    "UPDATE governance_bodies SET members = '[]' WHERE id = 'm90-body-board'",
    "UPDATE governance_bodies SET members = members || members WHERE id = 'm90-body-board'",
    'UPDATE governance_bodies SET members = \'[{"staffProfileId": "a", "role": "member"}]\', quorum = 1 '
    "WHERE id = 'm90-body-board'",
    'UPDATE governance_bodies SET members = \'[{"staffProfileId": "a", "role": "chair", "x": 1}]\', '
    "quorum = 1 WHERE id = 'm90-body-board'",
    "UPDATE governance_bodies SET quorum = 3 WHERE id = 'm90-body-board'",
    "UPDATE governance_bodies SET quorum = 0 WHERE id = 'm90-body-board'",
    "UPDATE governance_bodies SET institution_id = 'ins-ls' WHERE id = 'm90-body-board'",
    "UPDATE governance_meetings SET ends_at = starts_at WHERE id = 'm90-meet-1'",
    "UPDATE governance_meetings SET ends_at = starts_at + interval '12 hours 1 second' WHERE id = 'm90-meet-1'",
    "UPDATE governance_meetings SET agenda = '[]' WHERE id = 'm90-meet-1'",
    "UPDATE governance_meetings SET agenda = jsonb_set(agenda, '{0,order}', '2') WHERE id = 'm90-meet-1'",
    "UPDATE governance_meetings SET agenda = jsonb_set(agenda, '{0,title}', '\" \"') WHERE id = 'm90-meet-1'",
    "UPDATE governance_meetings SET agenda = jsonb_set(agenda, '{0,paperFileIds}', '[\"f\", \"f\"]') "
    "WHERE id = 'm90-meet-1'",
    "UPDATE governance_meetings SET status = 'cancelled' WHERE id = 'm90-meet-1'",
    "UPDATE governance_meetings SET cancel_reason = 'x' WHERE id = 'm90-meet-1'",
    "UPDATE governance_meetings SET pack_file_id = 'https://x' WHERE id = 'm90-meet-1'",
    "UPDATE governance_meetings SET location = '' WHERE id = 'm90-meet-1'",
    "UPDATE governance_resolutions SET number = 'bad' WHERE id = 'm90-res-1'",
    "UPDATE governance_resolutions SET outcome = 'passed', votes_for = 1, votes_against = 1 WHERE id = 'm90-res-1'",
    "UPDATE governance_resolutions SET outcome = 'rejected', votes_for = 2, votes_against = 1 WHERE id = 'm90-res-1'",
    "UPDATE governance_resolutions SET abstentions = -1 WHERE id = 'm90-res-1'",
    "UPDATE governance_resolutions SET recorded_by_staff_profile_id = 'rp-ls-priya-staff' WHERE id = 'm90-res-1'",
    "UPDATE governance_minutes SET status = 'draft' WHERE id = 'm90-min-1'",
    "UPDATE governance_minutes SET approved_at = NULL WHERE id = 'm90-min-1'",
    "UPDATE governance_minutes SET version = 1 WHERE id = 'm90-min-2'",
    "UPDATE governance_minutes SET file_id = 'a b' WHERE id = 'm90-min-1'",
    "UPDATE governance_minutes SET approved_at = created_at - interval '1 second' WHERE id = 'm90-min-1'",
    "UPDATE governance_minutes_ai_summaries SET ai_generated = false WHERE id = 'm90-sum-1'",
    "UPDATE governance_minutes_ai_summaries SET decision = 'accepted' WHERE id = 'm90-sum-1'",
    "UPDATE governance_minutes_ai_summaries SET action_items = '[{\"text\": \"x\"}]' WHERE id = 'm90-sum-1'",
    "UPDATE governance_minutes_ai_summaries SET action_items = jsonb_set(action_items, '{0,dueOn}', '\"15-01-2027\"') "
    "WHERE id = 'm90-sum-1'",
    "UPDATE governance_minutes_ai_summaries SET minutes_id = 'm90-min-ls' WHERE id = 'm90-sum-1'",
)


@pytest.mark.usefixtures("governance")
def test_checks_rls_grants_and_models(governance: Engine, test_db: DbUrls) -> None:
    for sql in BAD:
        with pytest.raises(IntegrityError), governance.begin() as conn:
            conn.execute(text(sql))

    app = create_engine(test_db.app_url)
    tables = [str(model.__tablename__) for model in _MODELS]
    with app.connect() as conn:
        conn.execute(text("SELECT set_config('app.tenant_id', 'ten-ls', false)"))
        for table in tables:
            found = conn.scalars(text(f"SELECT id FROM {table} WHERE id LIKE 'm90-%'")).all()  # noqa: S608
            assert found and all(row_id.endswith("-ls") for row_id in found), table
        conn.rollback()
    denied: tuple[str, ...] = (
        *(f"DELETE FROM {table} WHERE id LIKE 'm90-%'" for table in tables),  # noqa: S608
        "UPDATE governance_bodies SET quorum = 1 WHERE id = 'm90-body-ls'",
        "UPDATE governance_resolutions SET abstentions = 1 WHERE id = 'm90-res-ls'",
        "INSERT INTO governance_minutes (id, tenant_id, meeting_id, version, file_id, status) "
        "VALUES ('m90-min-x', 'ten-ls', 'm90-meet-ls', 9, 'f-x', 'draft')",
    )
    for sql in denied:
        with pytest.raises(ProgrammingError), app.begin() as conn:
            conn.execute(text("SELECT set_config('app.tenant_id', 'ten-ls', true)"))
            conn.execute(text(sql))
    with app.begin() as conn:
        conn.execute(text("SELECT set_config('app.tenant_id', 'ten-ls', true)"))
        conn.execute(text("UPDATE governance_meetings SET updated_at = now() WHERE id = 'm90-meet-ls'"))
        conn.execute(text("UPDATE governance_minutes SET updated_at = now() WHERE id = 'm90-min-ls'"))
        conn.execute(text("UPDATE governance_minutes_ai_summaries SET summary = 'S' WHERE id = 'm90-sum-ls'"))
    app.dispose()

    with governance.connect() as conn:
        inspector = inspect(conn)
        for model in _MODELS:
            name = str(model.__tablename__)
            columns = {c["name"]: c["nullable"] for c in inspector.get_columns(name)}
            assert columns == {c.name: c.nullable for c in Base.metadata.tables[name].columns}, name
            rls = conn.execute(
                text("SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE oid = to_regclass(:n)"),
                {"n": name},
            ).one()
            assert tuple(rls) == (True, True), name


_MODELS: tuple[Any, ...] = (
    models.GovernanceBody,
    models.GovernanceMeeting,
    models.GovernanceResolution,
    models.GovernanceMinutes,
    models.GovernanceMinutesAiSummary,
)
