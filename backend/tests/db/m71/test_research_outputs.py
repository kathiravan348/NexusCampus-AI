"""M71 research publications and ethics approvals read API: visibility, author order, checks, RLS (NEX-488)."""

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
from tests.db.m71 import AUTHORS, cleanup, cleanup_outputs, seed, seed_outputs
from tests.fake_keycloak import FakeKeycloak

API = "/api/v1/"
MANAGER: dict[str, Any] = {
    "organization": ["ten-nb"],
    "email": "robert.hayes@northbridge.example.edu",
    "sub": "kc-robert",
}
READER: dict[str, Any] = {"organization": ["ten-nb"], "email": "elena.ruiz@northbridge.example.edu", "sub": "kc-elena"}
_MODELS: tuple[Any, ...] = (models.ResearchPublication, models.ResearchEthicsApproval)


@pytest.fixture
def outputs(test_db: DbUrls) -> Iterator[Engine]:
    engine = create_engine(test_db.owner_url)
    with engine.begin() as conn:
        seed(conn)
        seed_outputs(conn)
        # Northbridge lives in the US cell; the test app serves the IN cell (as the M90 tests).
        conn.execute(text("UPDATE tenants SET region = 'in' WHERE id = 'ten-nb'"))
    try:
        yield engine
    finally:
        with engine.begin() as conn:
            cleanup_outputs(conn)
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


@pytest.mark.usefixtures("outputs")
def test_publication_and_ethics_visibility(client: TestClient, kc: FakeKeycloak, test_db: DbUrls) -> None:
    sign_in(client, kc, **MANAGER)
    everything = ["m71-pub-draft", "m71-pub-free", "m71-pub-prop", "m71-pub-pub"]
    assert ids(client, "research-publications") == everything
    assert ids(client, "research-publications", projectId="m71-prj-active") == ["m71-pub-draft", "m71-pub-pub"]
    pub = client.get(API + "research-publications", params={"projectId": "m71-prj-active"}).json()["items"][1]
    assert pub["authors"] == AUTHORS and pub["publishedOn"] == "2026-10-01" and pub["doi"] == "10.1234/abc"
    assert ids(client, "research-ethics-approvals") == ["m71-eth-cond", "m71-eth-draft"]
    assert ids(client, "research-ethics-approvals", projectId="m71-prj-prop") == ["m71-eth-draft"]
    cond = client.get(API + "research-ethics-approvals", params={"projectId": "m71-prj-active"}).json()["items"][0]
    assert cond["conditions"] == "Annual report" and cond["decidedByStaffProfileId"] == "rp-nb-robert-staff"
    not_found(client, "research-publications", projectId="m71-prj-ls")
    not_found(client, "research-ethics-approvals", projectId="m71-prj-ls")

    sign_in(client, kc, **READER)
    assert ids(client, "research-publications") == ["m71-pub-free", "m71-pub-pub"]
    not_found(client, "research-publications", projectId="m71-prj-prop")
    assert client.get(API + "research-ethics-approvals").status_code == 403

    owner = create_engine(test_db.owner_url)
    grant = text(
        "INSERT INTO role_permissions (tenant_id, role_id, permission_code) "
        "VALUES ('ten-nb', 'role-nb-teacher', 'm71.ethics.decide')"
    )
    revoke = text(
        "DELETE FROM role_permissions WHERE tenant_id = 'ten-nb' AND role_id = 'role-nb-teacher' "
        "AND permission_code = 'm71.ethics.decide'"
    )
    with owner.begin() as conn:
        conn.execute(grant)
    try:
        sign_in(client, kc, **READER)
        assert ids(client, "research-ethics-approvals", projectId="m71-prj-prop") == ["m71-eth-draft"]
    finally:
        with owner.begin() as conn:
            conn.execute(revoke)
        owner.dispose()


BAD: tuple[str, ...] = (
    "UPDATE research_publications SET kind = 'blog' WHERE id = 'm71-pub-pub'",
    "UPDATE research_publications SET title = ' ' WHERE id = 'm71-pub-pub'",
    "UPDATE research_publications SET venue = '' WHERE id = 'm71-pub-pub'",
    "UPDATE research_publications SET status = 'accepted' WHERE id = 'm71-pub-pub'",
    "UPDATE research_publications SET published_on = '2026-10-01' WHERE id = 'm71-pub-free'",
    "UPDATE research_publications SET doi = '11.1234/x' WHERE id = 'm71-pub-pub'",
    "UPDATE research_publications SET file_id = 'a b' WHERE id = 'm71-pub-pub'",
    "UPDATE research_publications SET authors = '[]' WHERE id = 'm71-pub-pub'",
    "UPDATE research_publications SET authors = jsonb_set(authors, '{0,order}', '3') WHERE id = 'm71-pub-pub'",
    "UPDATE research_publications SET authors = jsonb_set(authors, '{0,order}', '1') WHERE id = 'm71-pub-pub'",
    "UPDATE research_publications SET authors = jsonb_set(authors, '{0,learnerId}', '\"lrn-x\"') "
    "WHERE id = 'm71-pub-pub'",
    "UPDATE research_publications SET authors = jsonb_set(authors, '{0,externalName}', '\" \"') "
    "WHERE id = 'm71-pub-pub'",
    'UPDATE research_publications SET authors = authors - \'x\' || \'[{"order": 3, "staffProfileId": '
    '"rp-nb-robert-staff", "learnerId": null, "externalName": null}]\' WHERE id = \'m71-pub-pub\'',
    "UPDATE research_publications SET project_id = 'm71-prj-ls' WHERE id = 'm71-pub-pub'",
    "UPDATE research_ethics_approvals SET status = 'approved' WHERE id = 'm71-eth-cond'",
    "UPDATE research_ethics_approvals SET status = 'draft' WHERE id = 'm71-eth-cond'",
    "UPDATE research_ethics_approvals SET status = 'submitted' WHERE id = 'm71-eth-draft'",
    "UPDATE research_ethics_approvals SET involves_human_participants = false WHERE id = 'm71-eth-cond'",
    "UPDATE research_ethics_approvals SET valid_until = valid_from WHERE id = 'm71-eth-cond'",
    "UPDATE research_ethics_approvals SET decided_at = submitted_at - interval '1 second' WHERE id = 'm71-eth-cond'",
    "UPDATE research_ethics_approvals SET risk_level = 'extreme' WHERE id = 'm71-eth-cond'",
    "UPDATE research_ethics_approvals SET decision_file_id = 'x:y' WHERE id = 'm71-eth-cond'",
    "UPDATE research_ethics_approvals SET decided_by_staff_profile_id = 'rp-ls-priya-staff' WHERE id = 'm71-eth-cond'",
)


@pytest.mark.usefixtures("outputs")
def test_checks_rls_grants_and_models(outputs: Engine, test_db: DbUrls) -> None:
    for sql in BAD:
        with pytest.raises(IntegrityError), outputs.begin() as conn:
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
        "UPDATE research_publications SET open_access = true WHERE id = 'm71-pub-ls'",
        "INSERT INTO research_ethics_approvals (id, tenant_id, project_id, committee_name, risk_level, "
        "involves_human_participants, involves_minors, status) VALUES ('m71-eth-x', 'ten-ls', 'm71-prj-ls', 'C', "
        "'low', false, false, 'draft')",
    )
    for sql in denied:
        with pytest.raises(ProgrammingError), app.begin() as conn:
            conn.execute(text("SELECT set_config('app.tenant_id', 'ten-ls', true)"))
            conn.execute(text(sql))
    with app.begin() as conn:
        conn.execute(text("SELECT set_config('app.tenant_id', 'ten-ls', true)"))
        conn.execute(text("UPDATE research_ethics_approvals SET updated_at = now() WHERE id = 'm71-eth-ls'"))
    app.dispose()

    with outputs.connect() as conn:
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
