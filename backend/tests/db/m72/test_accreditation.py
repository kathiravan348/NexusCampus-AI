"""M72 accreditation read API: global and tenant frameworks, visibility, checks, RLS, grants (NEX-455)."""

from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, inspect, text
from sqlalchemy.exc import IntegrityError, ProgrammingError

from nexus.core.models import Base
from nexus.modules.m72 import models
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.db.m72 import AI_SECTIONS, cleanup, seed
from tests.fake_keycloak import FakeKeycloak

API = "/api/v1/"
MANAGER: dict[str, Any] = {
    "organization": ["ten-nb"],
    "email": "robert.hayes@northbridge.example.edu",
    "sub": "kc-robert",
}
READER: dict[str, Any] = {"organization": ["ten-nb"], "email": "elena.ruiz@northbridge.example.edu", "sub": "kc-elena"}
NO_ACCESS: dict[str, Any] = {"organization": ["ten-nb"], "email": "patricia.gomez@family.test", "sub": "kc-patricia"}
_MODELS: tuple[Any, ...] = (
    models.AccreditationFramework,
    models.AccreditationCriterion,
    models.AccreditationEvidenceLink,
    models.AccreditationSelfStudyReport,
)


@pytest.fixture
def accreditation(test_db: DbUrls) -> Iterator[Engine]:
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
    return [row["id"] for row in res.json()["items"] if row["id"].startswith("m72-")]


def not_found(client: TestClient, route: str, **params: str) -> None:
    res = client.get(API + route, params=params)
    assert res.status_code == 404 and res.json()["error"]["code"] == "not_found", (route, params)


@pytest.mark.usefixtures("accreditation")
def test_manager_reads_global_and_own_rows(client: TestClient, kc: FakeKeycloak) -> None:
    sign_in(client, kc, **MANAGER)
    assert ids(client, "accreditation-frameworks") == ["m72-fw-draft", "m72-fw-global", "m72-fw-k12", "m72-fw-nb"]
    framework = client.get(API + "accreditation-frameworks").json()["items"]
    assert next(row for row in framework if row["id"] == "m72-fw-global")["tenantId"] is None
    assert ids(client, "accreditation-criteria", frameworkId="m72-fw-global") == ["m72-cr-1", "m72-cr-2", "m72-cr-1a"]
    [child] = [
        row
        for row in client.get(API + "accreditation-criteria", params={"frameworkId": "m72-fw-global"}).json()["items"]
        if row["parentId"]
    ]
    assert child["id"] == "m72-cr-1a" and child["weight"] is None
    assert ids(client, "accreditation-criteria", frameworkId="m72-fw-draft") == ["m72-cr-d"]
    assert ids(client, "accreditation-evidence-links", criterionId="m72-cr-1") == ["m72-ael-acc", "m72-ael-prop"]
    link = client.get(API + "accreditation-evidence-links", params={"criterionId": "m72-cr-1"}).json()["items"]
    assert link[0]["sourceRef"] == {"entity": "research_project", "id": "m71-src"} and link[1]["sourceRef"] is None
    assert ids(client, "accreditation-self-study-reports") == ["m72-rep-appr", "m72-rep-draft"]
    [report] = client.get(API + "accreditation-self-study-reports", params={"frameworkId": "m72-fw-global"}).json()[
        "items"
    ]
    assert report["sections"] == AI_SECTIONS
    not_found(client, "accreditation-criteria", frameworkId="m72-fw-ls")
    not_found(client, "accreditation-evidence-links", criterionId="m72-cr-ls")
    not_found(client, "accreditation-self-study-reports", frameworkId="m72-fw-ls")


@pytest.mark.usefixtures("accreditation")
def test_reader_visibility_and_module_switch(client: TestClient, kc: FakeKeycloak, test_db: DbUrls) -> None:
    sign_in(client, kc, **NO_ACCESS)
    assert client.get(API + "accreditation-frameworks").status_code == 403
    sign_in(client, kc, **READER)
    assert ids(client, "accreditation-frameworks") == ["m72-fw-global", "m72-fw-k12", "m72-fw-nb"]
    not_found(client, "accreditation-criteria", frameworkId="m72-fw-draft")
    assert "m72-cr-d" not in ids(client, "accreditation-criteria")
    assert ids(client, "accreditation-evidence-links") == ["m72-ael-acc"]
    assert ids(client, "accreditation-self-study-reports") == ["m72-rep-appr"]
    sign_in(client, kc)  # Little Steps: M72 is not switched on
    res = client.get(API + "accreditation-frameworks")
    assert res.status_code == 403 and res.json()["error"]["code"] == "module_disabled"

    owner = create_engine(test_db.owner_url)
    sign_in(client, kc, **MANAGER)
    switch = text("UPDATE entitlements SET enabled = :on WHERE tenant_id = 'ten-nb' AND module_id = 'M72'")
    with owner.begin() as conn:
        conn.execute(switch, {"on": False})
    try:
        res = client.get(API + "accreditation-frameworks")
        assert res.status_code == 403 and res.json()["error"]["code"] == "module_disabled"
    finally:
        with owner.begin() as conn:
            conn.execute(switch, {"on": True})
        owner.dispose()


BAD: tuple[str, ...] = (
    "UPDATE accreditation_frameworks SET code = 'bad' WHERE id = 'm72-fw-nb'",
    "UPDATE accreditation_frameworks SET institution_types = '{}' WHERE id = 'm72-fw-nb'",
    "UPDATE accreditation_frameworks SET institution_types = '{he,he}' WHERE id = 'm72-fw-nb'",
    "UPDATE accreditation_frameworks SET institution_types = '{uni}' WHERE id = 'm72-fw-nb'",
    "UPDATE accreditation_frameworks SET country = 'us' WHERE id = 'm72-fw-nb'",
    "UPDATE accreditation_frameworks SET status = 'paused' WHERE id = 'm72-fw-nb'",
    "UPDATE accreditation_frameworks SET version = ' ' WHERE id = 'm72-fw-nb'",
    "UPDATE accreditation_criteria SET code = '.x' WHERE id = 'm72-cr-1'",
    "UPDATE accreditation_criteria SET code = '2' WHERE id = 'm72-cr-1'",
    "UPDATE accreditation_criteria SET weight = 100.01 WHERE id = 'm72-cr-1'",
    "UPDATE accreditation_criteria SET sort_order = 10000 WHERE id = 'm72-cr-1'",
    "UPDATE accreditation_criteria SET parent_id = id WHERE id = 'm72-cr-1'",
    "UPDATE accreditation_criteria SET parent_id = 'm72-cr-nb' WHERE id = 'm72-cr-1'",
    "UPDATE accreditation_evidence_links SET source_id = NULL WHERE id = 'm72-ael-acc'",
    "UPDATE accreditation_evidence_links SET file_id = NULL WHERE id = 'm72-ael-prop'",
    "UPDATE accreditation_evidence_links SET file_id = 's3://x' WHERE id = 'm72-ael-prop'",
    "UPDATE accreditation_evidence_links SET source_module = 'X01' WHERE id = 'm72-ael-acc'",
    "UPDATE accreditation_evidence_links SET status = 'accepted' WHERE id = 'm72-ael-prop'",
    "UPDATE accreditation_evidence_links SET reviewed_at = NULL WHERE id = 'm72-ael-acc'",
    "UPDATE accreditation_evidence_links SET summary = '' WHERE id = 'm72-ael-acc'",
    "UPDATE accreditation_evidence_links SET institution_id = 'ins-ls' WHERE id = 'm72-ael-acc'",
    "UPDATE accreditation_self_study_reports SET sections = '[]' WHERE id = 'm72-rep-draft'",
    "UPDATE accreditation_self_study_reports SET sections = sections || sections WHERE id = 'm72-rep-draft'",
    "UPDATE accreditation_self_study_reports SET sections = jsonb_set(sections, '{0,body}', '\" \"') "
    "WHERE id = 'm72-rep-draft'",
    "UPDATE accreditation_self_study_reports SET sections = jsonb_set(sections, '{0,reviewedAt}', "
    "'\"2026-11-02\"') WHERE id = 'm72-rep-draft'",
    "UPDATE accreditation_self_study_reports SET sections = sections #- '{0,aiDrafted}' WHERE id = 'm72-rep-draft'",
    "UPDATE accreditation_self_study_reports SET status = 'approved', approved_by_staff_profile_id = "
    "'rp-nb-robert-staff', approved_at = now() WHERE id = 'm72-rep-draft'",
    "UPDATE accreditation_self_study_reports SET status = 'submitted' WHERE id = 'm72-rep-appr'",
    "UPDATE accreditation_self_study_reports SET approved_at = NULL WHERE id = 'm72-rep-appr'",
    "UPDATE accreditation_self_study_reports SET cycle_label = '' WHERE id = 'm72-rep-appr'",
)


@pytest.mark.usefixtures("accreditation")
def test_checks_rls_grants_and_models(accreditation: Engine, test_db: DbUrls) -> None:
    for sql in BAD:
        with pytest.raises(IntegrityError), accreditation.begin() as conn:
            conn.execute(text(sql))

    app = create_engine(test_db.app_url)
    with app.connect() as conn:
        conn.execute(text("SELECT set_config('app.tenant_id', 'ten-ls', false)"))
        frameworks = conn.scalars(text("SELECT id FROM accreditation_frameworks WHERE id LIKE 'm72-%' ORDER BY id"))
        assert list(frameworks) == ["m72-fw-draft", "m72-fw-global", "m72-fw-k12", "m72-fw-ls"]
        criteria = list(conn.scalars(text("SELECT id FROM accreditation_criteria WHERE id LIKE 'm72-%'")))
        assert "m72-cr-nb" not in criteria and "m72-cr-ls" in criteria and "m72-cr-1" in criteria
        for table in ("accreditation_evidence_links", "accreditation_self_study_reports"):
            found = conn.scalars(text(f"SELECT id FROM {table} WHERE id LIKE 'm72-%'")).all()  # noqa: S608
            assert found and all(row_id.endswith("-ls") for row_id in found), table
        conn.rollback()
    denied: tuple[str, ...] = (
        *(f"DELETE FROM {model.__tablename__} WHERE id LIKE 'm72-%'" for model in _MODELS),  # noqa: S608
        "UPDATE accreditation_frameworks SET demo = false WHERE id = 'm72-fw-ls'",
        "UPDATE accreditation_criteria SET sort_order = 5 WHERE id = 'm72-cr-ls'",
        "INSERT INTO accreditation_frameworks (id, tenant_id, code, name, authority, institution_types, version, "
        "status, demo) VALUES ('m72-fw-x', 'ten-ls', 'X1', 'F', 'A', '{ey}', '1', 'draft', false)",
        "INSERT INTO accreditation_self_study_reports (id, tenant_id, institution_id, framework_id, cycle_label, "
        "status, sections) VALUES ('m72-rep-x', 'ten-ls', 'ins-ls', 'm72-fw-ls', 'C', 'drafting', "
        '\'[{"criterionId": "m72-cr-ls", "body": "B", "aiDrafted": false, '
        '"reviewedByStaffProfileId": null, "reviewedAt": null}]\')',
    )
    for sql in denied:
        with pytest.raises(ProgrammingError), app.begin() as conn:
            conn.execute(text("SELECT set_config('app.tenant_id', 'ten-ls', true)"))
            conn.execute(text(sql))
    with app.begin() as conn:
        conn.execute(text("SELECT set_config('app.tenant_id', 'ten-ls', true)"))
        conn.execute(text("UPDATE accreditation_evidence_links SET updated_at = now() WHERE id = 'm72-ael-ls'"))
        conn.execute(text("UPDATE accreditation_self_study_reports SET updated_at = now() WHERE id = 'm72-rep-ls'"))
    app.dispose()

    with accreditation.connect() as conn:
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
