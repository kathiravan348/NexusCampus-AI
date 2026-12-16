"""M71 research read API: routes, filters, visibility, checks, RLS, grants (NEX-454)."""

from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, inspect, text
from sqlalchemy.exc import IntegrityError, ProgrammingError

from nexus.core.models import Base
from nexus.modules.m71 import models
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.db.m71 import TEAM, cleanup, seed
from tests.fake_keycloak import FakeKeycloak

API = "/api/v1/"
MANAGER: dict[str, Any] = {
    "organization": ["ten-nb"],
    "email": "robert.hayes@northbridge.example.edu",
    "sub": "kc-robert",
}
READER: dict[str, Any] = {"organization": ["ten-nb"], "email": "elena.ruiz@northbridge.example.edu", "sub": "kc-elena"}
NO_ACCESS: dict[str, Any] = {"organization": ["ten-nb"], "email": "patricia.gomez@family.test", "sub": "kc-patricia"}
_MODELS: tuple[Any, ...] = (models.ResearchProject, models.ResearchGrant, models.ResearchBudgetLine)


@pytest.fixture
def research(test_db: DbUrls) -> Iterator[Engine]:
    engine = create_engine(test_db.owner_url)
    with engine.begin() as conn:
        seed(conn)
        # Northbridge lives in the US cell; the test app serves the IN cell (as the M90 tests).
        conn.execute(text("UPDATE tenants SET region = 'in' WHERE id = 'ten-nb'"))
    try:
        yield engine
    finally:
        with engine.begin() as conn:
            cleanup(conn)
            conn.execute(text("UPDATE tenants SET region = 'us' WHERE id = 'ten-nb'"))
        engine.dispose()


def ids(client: TestClient, route: str, **params: str) -> list[str]:
    res = client.get(API + route, params=params)
    assert res.status_code == 200, (route, res.text)
    return [row["id"] for row in res.json()["items"] if row["id"].startswith("m71-")]


def not_found(client: TestClient, route: str, **params: str) -> None:
    res = client.get(API + route, params=params)
    assert res.status_code == 404 and res.json()["error"]["code"] == "not_found", (route, params)


@pytest.mark.usefixtures("research")
def test_manager_reads_everything_and_filters(client: TestClient, kc: FakeKeycloak) -> None:
    sign_in(client, kc, **MANAGER)
    assert ids(client, "research-projects") == ["m71-prj-active", "m71-prj-done", "m71-prj-prop", "m71-prj-wd"]
    project = client.get(API + "research-projects/m71-prj-prop").json()
    assert project["team"] == TEAM and project["learnerIds"] == ["lrn-nb-jordan"] and "clientId" not in project
    assert ids(client, "research-grants") == ["m71-gr-award", "m71-gr-draft", "m71-gr-prop", "m71-gr-sub"]
    assert ids(client, "research-grants", projectId="m71-prj-active") == ["m71-gr-draft", "m71-gr-sub"]
    grant = client.get(API + "research-grants", params={"projectId": "m71-prj-done"}).json()["items"][0]
    assert grant["awardedAmount"] == 400000 and grant["submittedAt"] == "2026-12-01T00:00:00Z"
    assert ids(client, "research-budget-lines") == ["m71-bl-1", "m71-bl-2"]
    [line] = client.get(API + "research-budget-lines", params={"grantId": "m71-gr-award"}).json()["items"]
    assert line["spentAmount"] > line["budgetAmount"] and line["category"] == "equipment"
    not_found(client, "research-projects/m71-prj-ls")
    not_found(client, "research-grants", projectId="m71-prj-ls")
    not_found(client, "research-budget-lines", grantId="m71-gr-ls")


@pytest.mark.usefixtures("research")
def test_reader_visibility_permissions_and_module_switch(client: TestClient, kc: FakeKeycloak, test_db: DbUrls) -> None:
    sign_in(client, kc, **NO_ACCESS)
    assert client.get(API + "research-projects").status_code == 403
    sign_in(client, kc, **READER)
    assert ids(client, "research-projects") == ["m71-prj-active", "m71-prj-done"]
    not_found(client, "research-projects/m71-prj-prop")
    not_found(client, "research-projects/m71-prj-wd")
    assert ids(client, "research-grants") == ["m71-gr-award", "m71-gr-sub"]
    assert ids(client, "research-grants", projectId="m71-prj-active") == ["m71-gr-sub"]
    not_found(client, "research-grants", projectId="m71-prj-prop")
    assert client.get(API + "research-budget-lines").status_code == 403
    sign_in(client, kc)  # Little Steps: M71 is not switched on
    res = client.get(API + "research-projects")
    assert res.status_code == 403 and res.json()["error"]["code"] == "module_disabled"

    owner = create_engine(test_db.owner_url)
    sign_in(client, kc, **MANAGER)
    switch = text("UPDATE entitlements SET enabled = :on WHERE tenant_id = 'ten-nb' AND module_id = 'M71'")
    with owner.begin() as conn:
        conn.execute(switch, {"on": False})
    try:
        res = client.get(API + "research-budget-lines")
        assert res.status_code == 403 and res.json()["error"]["code"] == "module_disabled"
    finally:
        with owner.begin() as conn:
            conn.execute(switch, {"on": True})
        owner.dispose()


BAD: tuple[str, ...] = (
    "UPDATE research_projects SET code = 'bad' WHERE id = 'm71-prj-active'",
    "UPDATE research_projects SET title = ' ' WHERE id = 'm71-prj-active'",
    "UPDATE research_projects SET summary = '' WHERE id = 'm71-prj-active'",
    "UPDATE research_projects SET status = 'paused' WHERE id = 'm71-prj-active'",
    "UPDATE research_projects SET end_on = '2025-12-31' WHERE id = 'm71-prj-active'",
    "UPDATE research_projects SET status = 'completed' WHERE id = 'm71-prj-active'",
    "UPDATE research_projects SET team = '[]' WHERE id = 'm71-prj-active'",
    "UPDATE research_projects SET team = team || team WHERE id = 'm71-prj-active'",
    'UPDATE research_projects SET team = \'[{"staffProfileId": "a", "role": "researcher"}]\' '
    "WHERE id = 'm71-prj-active'",
    'UPDATE research_projects SET team = \'[{"staffProfileId": "a", "role": "principal_investigator", '
    "\"x\": 1}]' WHERE id = 'm71-prj-active'",
    "UPDATE research_projects SET learner_ids = '{a,a}' WHERE id = 'm71-prj-active'",
    "UPDATE research_projects SET client_id = (SELECT client_id FROM research_projects WHERE id = 'm71-prj-done') "
    "WHERE id = 'm71-prj-active'",
    "UPDATE research_projects SET code = 'R-DONE' WHERE id = 'm71-prj-active'",
    "UPDATE research_projects SET institution_id = 'ins-ls' WHERE id = 'm71-prj-active'",
    "UPDATE research_grants SET status = 'drafting' WHERE id = 'm71-gr-sub'",
    "UPDATE research_grants SET status = 'awarded' WHERE id = 'm71-gr-sub'",
    "UPDATE research_grants SET status = 'submitted' WHERE id = 'm71-gr-award'",
    "UPDATE research_grants SET awarded_amount = 500001 WHERE id = 'm71-gr-award'",
    "UPDATE research_grants SET ends_on = starts_on WHERE id = 'm71-gr-award'",
    "UPDATE research_grants SET requested_amount = 0 WHERE id = 'm71-gr-draft'",
    "UPDATE research_grants SET currency = 'usd' WHERE id = 'm71-gr-draft'",
    "UPDATE research_grants SET provider_key = 'Bad Key' WHERE id = 'm71-gr-draft'",
    "UPDATE research_grants SET agreement_file_id = 'a/b' WHERE id = 'm71-gr-draft'",
    "UPDATE research_grants SET submitted_at = created_at - interval '1 second' WHERE id = 'm71-gr-sub'",
    "UPDATE research_grants SET project_id = 'm71-prj-ls' WHERE id = 'm71-gr-sub'",
    "UPDATE research_budget_lines SET category = 'food' WHERE id = 'm71-bl-1'",
    "UPDATE research_budget_lines SET budget_amount = -1 WHERE id = 'm71-bl-1'",
    "UPDATE research_budget_lines SET spent_amount = -1 WHERE id = 'm71-bl-1'",
    "UPDATE research_budget_lines SET label = '' WHERE id = 'm71-bl-1'",
    "UPDATE research_budget_lines SET grant_id = 'm71-gr-ls' WHERE id = 'm71-bl-1'",
)


@pytest.mark.usefixtures("research")
def test_checks_rls_grants_and_models(research: Engine, test_db: DbUrls) -> None:
    for sql in BAD:
        with pytest.raises(IntegrityError), research.begin() as conn:
            conn.execute(text(sql))

    app = create_engine(test_db.app_url)
    tables = [str(model.__tablename__) for model in _MODELS]
    with app.connect() as conn:
        conn.execute(text("SELECT set_config('app.tenant_id', 'ten-ls', false)"))
        for table in tables:
            found = conn.scalars(text(f"SELECT id FROM {table} WHERE id LIKE 'm71-%'")).all()  # noqa: S608
            assert found and all(row_id.endswith("-ls") for row_id in found), table
        conn.rollback()
    denied: tuple[str, ...] = (
        *(f"DELETE FROM {table} WHERE id LIKE 'm71-%'" for table in tables),  # noqa: S608
        "UPDATE research_budget_lines SET spent_amount = 0 WHERE id = 'm71-bl-ls'",
        "INSERT INTO research_budget_lines (id, tenant_id, grant_id, category, label, currency, budget_amount, "
        "spent_amount) VALUES ('m71-bl-x', 'ten-ls', 'm71-gr-ls', 'other', 'X', 'USD', 1, 0)",
    )
    for sql in denied:
        with pytest.raises(ProgrammingError), app.begin() as conn:
            conn.execute(text("SELECT set_config('app.tenant_id', 'ten-ls', true)"))
            conn.execute(text(sql))
    with app.begin() as conn:
        conn.execute(text("SELECT set_config('app.tenant_id', 'ten-ls', true)"))
        conn.execute(text("UPDATE research_projects SET updated_at = now() WHERE id = 'm71-prj-ls'"))
        conn.execute(text("UPDATE research_grants SET updated_at = now() WHERE id = 'm71-gr-ls'"))
    app.dispose()

    with research.connect() as conn:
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
