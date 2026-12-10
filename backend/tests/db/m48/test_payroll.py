"""M48 payroll read API: rule packs, structures, pay runs, payslip scoping, file links, tenants, schema (NEX-442)."""

from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, inspect, text
from sqlalchemy.exc import IntegrityError

from nexus.core.models import Base
from nexus.core.storage import FakeStore
from nexus.modules.m48 import models, service
from nexus.settings import Settings
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.fake_keycloak import FakeKeycloak

API = "/api/v1/"
TEACHER = {"email": "arjun.mehta@littlesteps.example.edu", "sub": "kc-arjun"}
GUARDIAN = {"email": "sunita.rao@family.test", "sub": "kc-sunita"}
PRIYA, ARJUN, HELEN = "rp-ls-priya-staff", "rp-ls-arjun-staff", "rp-rv-helen-staff"
COMPONENTS = '[{"code": "BASIC", "name": "Basic", "kind": "earning", "basis": "fixed", "taxable": true}]'
STORED = "t/ten-ls/m48/obj_01JABCDEFGHJKMNPQRSTVWXYZ0"
LINES = '[{"componentCode": "BASIC", "kind": "earning", "amount": 5000000}, {"componentCode": "PF", "kind": "deduction", "amount": 600000}]'  # noqa: E501


def _seed(conn: Any) -> None:
    def run(sql: str, rows: list[dict[str, Any]]) -> None:
        conn.execute(text(sql), rows)

    run(
        "INSERT INTO payroll_rule_packs (id, country_code, version, effective_from, effective_to, source, demo, "
        "components) VALUES ('m48-rp', 'IN', 900, '2026-04-01', NULL, 'Demo rules', true, CAST(:c AS jsonb))",
        [{"c": COMPONENTS}],
    )
    employments = [
        {"id": "m48-emp-p", "t": "ten-ls", "staff": PRIYA, "num": "M48-P"},
        {"id": "m48-emp-a", "t": "ten-ls", "staff": ARJUN, "num": "M48-A"},
        {"id": "m48-emp-rv", "t": "ten-rv", "staff": HELEN, "num": "M48-RV"},
    ]
    run(
        "INSERT INTO staff_employments (id, tenant_id, staff_profile_id, position_id, employee_number, "
        "employment_type, start_date, end_date, probation_ends_on, status, left_reason, line_manager_staff_profile_id, "
        "bank_account_last4, tax_id_last4) VALUES (:id, :t, :staff, NULL, :num, 'permanent', '2026-01-05', NULL, "
        "NULL, 'active', NULL, NULL, NULL, NULL)",
        employments,
    )
    run(
        "INSERT INTO salary_structures (id, tenant_id, staff_employment_id, rule_pack_id, currency, effective_from, "
        "lines) VALUES ('m48-ss', 'ten-ls', 'm48-emp-a', 'm48-rp', 'INR', '2026-04-01', "
        '\'[{"componentCode": "BASIC", "amount": 5000000}, {"componentCode": "HRA", "percent": 40.5}]\')',
        [{}],
    )
    runs: list[dict[str, Any]] = [
        {"id": "m48-run", "t": "ten-ls", "ins": "ins-ls", "status": "approved", "by": PRIYA},
        {"id": "m48-run-2", "t": "ten-ls", "ins": "ins-ls", "status": "calculated", "by": None},
        {"id": "m48-run-rv", "t": "ten-rv", "ins": "ins-rv", "status": "calculated", "by": None},
    ]
    run(
        "INSERT INTO pay_runs (id, tenant_id, institution_id, period_start, period_end, pay_date, currency, status, "
        "staff_count, gross_total, deduction_total, net_total, approved_by_staff_profile_id, approved_at) VALUES "
        "(:id, :t, :ins, '2026-11-01', '2026-11-30', '2026-11-30', 'INR', :status, 2, 10000000, 1200000, 8800000, "
        ":by, CASE WHEN CAST(:by AS varchar) IS NULL THEN NULL ELSE now() END)",
        runs,
    )
    slips: list[dict[str, Any]] = [
        {"id": "m48-ps-p", "t": "ten-ls", "run": "m48-run", "emp": "m48-emp-p", "pub": True, "file": None},
        {"id": "m48-ps-a", "t": "ten-ls", "run": "m48-run", "emp": "m48-emp-a", "pub": True, "file": "m48-ps-a.pdf"},
        {"id": "m48-ps-a2", "t": "ten-ls", "run": "m48-run-2", "emp": "m48-emp-a", "pub": False, "file": None},
        {"id": "m48-ps-rv", "t": "ten-rv", "run": "m48-run-rv", "emp": "m48-emp-rv", "pub": False, "file": None},
    ]
    run(
        "INSERT INTO payslips (id, tenant_id, pay_run_id, staff_employment_id, currency, lines, gross, deductions, "
        "net, paid_days, loss_of_pay_days, bank_account_last4, file, storage_key, published_at) VALUES (:id, :t, :run, "
        ":emp, 'INR', CAST(:lines AS jsonb), 5000000, 600000, 4400000, 29.5, 0.5, '4321', :file, :key, "
        "CASE WHEN :pub THEN now() ELSE NULL END)",
        [{**slip, "lines": LINES, "key": STORED if slip["file"] else None} for slip in slips],
    )


@pytest.fixture
def payroll(test_db: DbUrls) -> Iterator[Engine]:
    engine = create_engine(test_db.owner_url)
    with engine.begin() as conn:
        _seed(conn)
    try:
        yield engine
    finally:
        with engine.begin() as conn:
            for table in ("payslips", "pay_runs", "salary_structures", "staff_employments", "payroll_rule_packs"):
                conn.execute(text(f"DELETE FROM {table} WHERE id LIKE 'm48-%'"))  # noqa: S608
        engine.dispose()


@pytest.fixture
def store(monkeypatch: pytest.MonkeyPatch) -> FakeStore:
    fake = FakeStore(Settings())
    monkeypatch.setattr(service, "object_store", lambda _: fake)
    return fake


@pytest.mark.usefixtures("payroll", "store")
def test_payroll_reader_sees_everything(client: TestClient, kc: FakeKeycloak) -> None:
    sign_in(client, kc)
    packs = client.get(API + "payroll-rule-packs").json()["items"]
    assert [p["id"] for p in packs if p["id"].startswith("m48-")] == ["m48-rp"]
    lines = client.get(API + "salary-structures", params={"staffEmploymentId": "m48-emp-a"}).json()["items"][0]
    assert lines["lines"] == [{"componentCode": "BASIC", "amount": 5000000}, {"componentCode": "HRA", "percent": 40.5}]
    assert [r["id"] for r in client.get(API + "pay-runs").json()["items"]] == ["m48-run", "m48-run-2"]
    run = client.get(API + "pay-runs/m48-run").json()
    assert (run["netTotal"], run["approvedByStaffProfileId"]) == (8800000, PRIYA)
    slips = client.get(API + "payslips", params={"payRunId": "m48-run", "staffProfileId": ARJUN}).json()["items"]
    assert [s["id"] for s in slips] == ["m48-ps-a"] and slips[0]["paidDays"] == 29.5
    assert client.get(API + "payslips/m48-ps-a2").json()["publishedAt"] is None
    link = client.get(API + "payslips/m48-ps-a/file")
    assert link.status_code == 200, link.text
    assert link.json()["url"], link.text and link.json()["expiresAt"].endswith("Z")
    for route, params in (
        ("pay-runs/m48-run-rv", None),
        ("payslips/m48-ps-rv", None),
        ("payslips/m48-ps-p/file", None),  # no file stored
        ("payslips", {"payRunId": "m48-run-rv"}),
        ("payslips", {"staffProfileId": HELEN}),
        ("salary-structures", {"staffEmploymentId": "m48-emp-rv"}),
    ):
        res = client.get(API + route, params=params)
        assert res.status_code == 404 and res.json()["error"]["code"] == "not_found", route


@pytest.mark.usefixtures("payroll", "store")
def test_staff_see_only_their_published_payslips(client: TestClient, kc: FakeKeycloak) -> None:
    sign_in(client, kc, **TEACHER)
    assert [s["id"] for s in client.get(API + "payslips").json()["items"]] == ["m48-ps-a"]
    assert client.get(API + "payslips/m48-ps-a/file").status_code == 200
    for route, params in (
        ("payslips/m48-ps-a2", None),  # own but not published
        ("payslips/m48-ps-p", None),
        ("payslips/m48-ps-p/file", None),
        ("payslips", {"staffProfileId": PRIYA}),
    ):
        assert client.get(API + route, params=params).status_code == 404, route
    assert client.get(API + "pay-runs").status_code == 403
    sign_in(client, kc, **GUARDIAN)
    assert client.get(API + "payslips").status_code == 403


def test_module_switch_denies_reads(client: TestClient, kc: FakeKeycloak, test_db: DbUrls) -> None:
    sign_in(client, kc)
    engine = create_engine(test_db.owner_url)
    switch = text("UPDATE entitlements SET enabled = :on WHERE tenant_id = 'ten-ls' AND module_id = 'M48'")
    with engine.begin() as conn:
        conn.execute(switch, {"on": False})
    try:
        res = client.get(API + "payslips")
        assert res.status_code == 403 and res.json()["error"]["code"] == "module_disabled"
    finally:
        with engine.begin() as conn:
            conn.execute(switch, {"on": True})
        engine.dispose()


@pytest.mark.usefixtures("payroll")
def test_rls_refs_and_checks(test_db: DbUrls, payroll: Engine) -> None:
    app = create_engine(test_db.app_url)
    with app.connect() as conn:
        conn.execute(text("SELECT set_config('app.tenant_id', 'ten-rv', false)"))
        for table in ("salary_structures", "pay_runs", "payslips"):
            ids = conn.execute(text(f"SELECT id FROM {table} WHERE id LIKE 'm48-%'")).scalars().all()  # noqa: S608
            assert all(row_id.endswith("-rv") for row_id in ids), table
        assert conn.scalar(text("SELECT count(*) FROM payroll_rule_packs WHERE id = 'm48-rp'")) == 1  # global
        conn.rollback()
    app.dispose()
    bad = (
        "INSERT INTO payslips (id, tenant_id, pay_run_id, staff_employment_id, currency, lines, gross, deductions, "
        "net, paid_days, loss_of_pay_days) VALUES ('m48-x', 'ten-rv', 'm48-run', 'm48-emp-rv', 'INR', "
        "'[{}]', 1, 0, 1, 1, 0)",  # tenant A's pay run
        "UPDATE payslips SET net = 1 WHERE id = 'm48-ps-a'",
        "UPDATE payslips SET bank_account_last4 = '12a4' WHERE id = 'm48-ps-a'",
        "UPDATE payslips SET storage_key = 't/ten-rv/m48/obj_01JABCDEFGHJKMNPQRSTVWXYZ0' WHERE id = 'm48-ps-a'",
        "UPDATE pay_runs SET net_total = 1 WHERE id = 'm48-run'",
        "UPDATE pay_runs SET period_end = '2026-12-01' WHERE id = 'm48-run'",
        "UPDATE pay_runs SET status = 'draft' WHERE id = 'm48-run'",  # approver kept
    )
    for sql in bad:
        with pytest.raises(IntegrityError), payroll.begin() as conn:
            conn.execute(text(sql))


def test_models_match_and_force_rls(test_db: DbUrls) -> None:
    engine = create_engine(test_db.owner_url)
    with engine.connect() as conn:
        inspector = inspect(conn)
        for model in (models.PayrollRulePack, models.SalaryStructure, models.PayRun, models.Payslip):
            name = str(model.__tablename__)
            columns = {c["name"]: c["nullable"] for c in inspector.get_columns(name)}
            assert columns == {c.name: c.nullable for c in Base.metadata.tables[name].columns}
            rls = conn.execute(
                text("SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE oid = to_regclass(:n)"),
                {"n": name},
            ).one()
            assert tuple(rls) == ((False, False) if name == "payroll_rule_packs" else (True, True)), name
    engine.dispose()
