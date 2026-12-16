"""M90 policy reads: visibility, own acknowledgements, checks, RLS, grants, models (NEX-485)."""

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
from tests.db.m90 import cleanup_policies, seed_policies
from tests.db.m90.test_governance import API, MANAGER, NO_ACCESS, READER
from tests.db.m90.test_governance import governance as governance
from tests.fake_keycloak import FakeKeycloak

LEARNER: dict[str, Any] = {
    "organization": ["ten-rv"],
    "email": "oliver.bennett@riverside.example.edu",
    "sub": "kc-oliver",
}
_MODELS: tuple[Any, ...] = (models.Policy, models.PolicyVersion, models.PolicyAcknowledgement)


@pytest.fixture
def policies(governance: Engine) -> Iterator[Engine]:
    with governance.begin() as conn:
        seed_policies(conn)
    try:
        yield governance
    finally:
        with governance.begin() as conn:
            cleanup_policies(conn)


def ids(client: TestClient, route: str, **params: str) -> list[str]:
    res = client.get(API + route, params=params)
    assert res.status_code == 200, (route, res.text)
    return [row["id"] for row in res.json()["items"] if row["id"].startswith("m90-")]


@pytest.mark.usefixtures("policies")
def test_policy_visibility_by_role(client: TestClient, kc: FakeKeycloak) -> None:
    sign_in(client, kc, **MANAGER)
    assert ids(client, "policies") == [f"m90-pol-{n}" for n in range(1, 6)]
    assert "m90-pv-1b" in ids(client, "policy-versions") and "m90-pv-2a" in ids(client, "policy-versions")
    assert ids(client, "policy-acknowledgements") == ["m90-pa-1", "m90-pa-2"]
    ack = client.get(API + "policy-acknowledgements", params={"policyVersionId": "m90-pv-1a"}).json()["items"][0]
    assert ack["subject"] == {"kind": "staff", "id": "rp-rv-helen-staff"} and "clientId" in ack
    version = client.get(API + "policy-versions", params={"policyId": "m90-pol-1"}).json()["items"][0]
    assert version["audiences"] == ["all_staff", "guardians"] and version["acknowledgeWithinDays"] == 14

    sign_in(client, kc, **READER)
    assert ids(client, "policies") == ["m90-pol-1", "m90-pol-3", "m90-pol-4", "m90-pol-5"]
    assert ids(client, "policy-versions", policyId="m90-pol-1") == ["m90-pv-1a"]
    assert ids(client, "policy-acknowledgements") == ["m90-pa-2"]
    for route, params in (
        ("policies/m90-pol-2", None),
        ("policies/m90-pol-ls", None),
        ("policy-versions", {"policyId": "m90-pol-2"}),
        ("policy-acknowledgements", {"policyVersionId": "m90-pv-1b"}),
        ("policy-acknowledgements", {"policyVersionId": "m90-pv-ls"}),
    ):
        res = client.get(API + route, params=params)
        assert res.status_code == 404 and res.json()["error"]["code"] == "not_found", (route, params)

    sign_in(client, kc, **LEARNER)
    assert ids(client, "policy-acknowledgements") == []
    sign_in(client, kc, **NO_ACCESS)  # guardian: policy read only
    assert ids(client, "policies") == ["m90-pol-1", "m90-pol-3", "m90-pol-4", "m90-pol-5"]
    assert ids(client, "policy-acknowledgements") == []
    assert client.get(API + "governance-bodies").status_code == 403


BAD: tuple[str, ...] = (
    "UPDATE policies SET code = 'bad code' WHERE id = 'm90-pol-1'",
    "UPDATE policies SET category = 'misc' WHERE id = 'm90-pol-1'",
    "UPDATE policies SET review_every_months = 61 WHERE id = 'm90-pol-1'",
    "UPDATE policies SET owner_staff_profile_id = 'rp-ls-priya-staff' WHERE id = 'm90-pol-1'",
    "UPDATE policy_versions SET status = 'approved' WHERE id = 'm90-pv-1b'",
    "UPDATE policy_versions SET status = 'draft' WHERE id = 'm90-pv-1a'",
    "UPDATE policy_versions SET next_review_on = effective_from WHERE id = 'm90-pv-1a'",
    "UPDATE policy_versions SET audiences = '{all_staff,all_staff}' WHERE id = 'm90-pv-1a'",
    "UPDATE policy_versions SET audiences = '{parents}' WHERE id = 'm90-pv-1a'",
    "UPDATE policy_versions SET audiences = '{}' WHERE id = 'm90-pv-1a'",
    "UPDATE policy_versions SET acknowledge_within_days = 91 WHERE id = 'm90-pv-1a'",
    "UPDATE policy_versions SET acknowledge_within_days = NULL WHERE id = 'm90-pv-1a'",
    "UPDATE policy_versions SET version = 1 WHERE id = 'm90-pv-1b'",
    "UPDATE policy_versions SET file_id = 'a/b' WHERE id = 'm90-pv-1a'",
    "UPDATE policy_versions SET approving_body_id = 'm90-body-ls' WHERE id = 'm90-pv-1a'",
    "INSERT INTO policy_versions (id, tenant_id, policy_id, version, file_id, change_summary, status, "
    "approved_by_staff_profile_id, approved_at, effective_from, next_review_on, acknowledgement_required, audiences) "
    "VALUES ('m90-pv-x', 'ten-rv', 'm90-pol-1', 3, 'f', 'x', 'approved', 'rp-rv-helen-staff', now(), "
    "'2026-02-01', '2027-02-01', false, '{}')",
    "UPDATE policy_acknowledgements SET learner_id = 'm90-lrn-oliver' WHERE id = 'm90-pa-1'",
    "UPDATE policy_acknowledgements SET subject_kind = 'learner' WHERE id = 'm90-pa-1'",
    "UPDATE policy_acknowledgements SET role_profile_id = 'rp-rv-helen-staff' WHERE id = 'm90-pa-2'",
    "UPDATE policy_acknowledgements SET created_at = acknowledged_at - interval '1 second' WHERE id = 'm90-pa-1'",
    "UPDATE policy_acknowledgements SET role_profile_id = 'rp-ls-priya-staff' WHERE id = 'm90-pa-1'",
)


@pytest.mark.usefixtures("policies")
def test_checks_rls_grants_and_models(policies: Engine, test_db: DbUrls) -> None:
    for sql in BAD:
        with pytest.raises(IntegrityError), policies.begin() as conn:
            conn.execute(text(sql))
    tables = [str(model.__tablename__) for model in _MODELS]
    app = create_engine(test_db.app_url)
    with app.connect() as conn:
        conn.execute(text("SELECT set_config('app.tenant_id', 'ten-ls', false)"))
        for table in tables:
            found = conn.scalars(text(f"SELECT id FROM {table} WHERE id LIKE 'm90-%'")).all()  # noqa: S608
            assert found and all(row_id.endswith("-ls") for row_id in found), table
        conn.rollback()
    denied: tuple[str, ...] = (
        *(f"DELETE FROM {table} WHERE id LIKE 'm90-%'" for table in tables),  # noqa: S608
        "UPDATE policies SET active = false WHERE id = 'm90-pol-ls'",
        "UPDATE policy_acknowledgements SET acknowledged_at = now() WHERE id = 'm90-pa-ls'",
        "INSERT INTO policies (id, tenant_id, code, title, category, owner_staff_profile_id, review_every_months, "
        "active) VALUES ('m90-pol-x', 'ten-ls', 'X-01', 'X', 'hr', 'rp-ls-priya-staff', 12, true)",
    )
    for sql in denied:
        with pytest.raises(ProgrammingError), app.begin() as conn:
            conn.execute(text("SELECT set_config('app.tenant_id', 'ten-ls', true)"))
            conn.execute(text(sql))
    with app.begin() as conn:
        conn.execute(text("SELECT set_config('app.tenant_id', 'ten-ls', true)"))
        conn.execute(text("UPDATE policy_versions SET updated_at = now() WHERE id = 'm90-pv-ls'"))
    app.dispose()

    with policies.connect() as conn:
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
