"""M48 filings, bank files and anomaly flags: reads, the flag decision, sealing, tenants and schema (NEX-443)."""

import asyncio
from collections.abc import Iterator
from typing import Any, cast

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, inspect, text
from sqlalchemy.exc import IntegrityError

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.models import Base
from nexus.core.vault import Vault
from nexus.modules.m48 import output_models
from nexus.modules.m48.outputs import seal_note
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.db.m47.test_staff_records import csrf
from tests.db.m48.test_payroll import GUARDIAN, PRIYA, TEACHER, payroll  # noqa: F401 (fixture)
from tests.fake_keycloak import FakeKeycloak

API = "/api/v1/"
NOTE = "Arrears for October explain the jump."
TABLES = ("payroll_anomaly_flags", "bank_payment_files", "statutory_filings")
REASONS = '[{"field": "gross", "detail": "Gross is 42% above the 3-month average."}]'
SHA = "a" * 64


def _seed(conn: Any, sealed: str) -> None:
    filings: list[dict[str, Any]] = [
        {"id": "m48o-sf", "t": "ten-ls", "ins": "ins-ls", "runs": ["m48-run"], "status": "submitted", "by": PRIYA},
        {"id": "m48o-sf-rv", "t": "ten-rv", "ins": "ins-rv", "runs": ["m48-run-rv"], "status": "draft", "by": None},
    ]
    conn.execute(
        text(
            "INSERT INTO statutory_filings (id, tenant_id, institution_id, country_code, kind, rule_pack_id, "
            "period_start, period_end, pay_run_ids, status, file, submitted_by_staff_profile_id, submitted_at, "
            "external_reference, rejection_note) VALUES (:id, :t, :ins, 'IN', 'monthly_withholding', 'm48-rp', "
            "'2026-11-01', '2026-11-30', :runs, :status, :file, "
            ":by, CASE WHEN CAST(:by AS varchar) IS NULL THEN NULL ELSE now() END, "
            ":ref, NULL)"
        ),
        [{**row, "file": row["by"] and "m48o-f1", "ref": row["by"] and "ACK-1"} for row in filings],
    )
    files: list[dict[str, Any]] = [
        {"id": "m48o-bf", "t": "ten-ls", "run": "m48-run", "status": "generated", "by": None},
        {"id": "m48o-bf-2", "t": "ten-ls", "run": "m48-run-2", "status": "downloaded", "by": PRIYA},
        {"id": "m48o-bf-rv", "t": "ten-rv", "run": "m48-run-rv", "status": "generated", "by": None},
    ]
    conn.execute(
        text(
            "INSERT INTO bank_payment_files (id, tenant_id, pay_run_id, provider_key, format, currency, line_count, "
            "total_amount, sha256, file, status, downloaded_by_staff_profile_id, downloaded_at) VALUES (:id, :t, "
            ":run, 'demo_bank', 'csv', 'INR', 2, 8800000, :sha, 'm48o-bank', :status, :by, "
            "CASE WHEN CAST(:by AS varchar) IS NULL THEN NULL ELSE now() END)"
        ),
        [{**row, "sha": SHA} for row in files],
    )
    flags: list[dict[str, Any]] = [
        {"id": "m48o-af", "t": "ten-ls", "run": "m48-run", "slip": "m48-ps-a", "res": "open", "note": None},
        {"id": "m48o-af-2", "t": "ten-ls", "run": "m48-run-2", "slip": None, "res": "open", "note": None},
        {"id": "m48o-af-done", "t": "ten-ls", "run": "m48-run", "slip": None, "res": "dismissed", "note": sealed},
        {"id": "m48o-af-rv", "t": "ten-rv", "run": "m48-run-rv", "slip": None, "res": "open", "note": None},
    ]
    conn.execute(
        text(
            "INSERT INTO payroll_anomaly_flags (id, tenant_id, pay_run_id, payslip_id, ai_generated, kind, severity, "
            "reasons, resolution, resolved_by_staff_profile_id, resolved_at, resolution_note) VALUES (:id, :t, :run, "
            ":slip, true, 'pay_jump', 'critical', CAST(:reasons AS jsonb), :res, "
            ":by, CASE WHEN CAST(:by AS varchar) IS NULL THEN NULL ELSE now() END, "
            ":note)"
        ),
        [{**row, "reasons": REASONS, "by": None if row["res"] == "open" else PRIYA} for row in flags],
    )


@pytest.fixture
def outputs(client: TestClient, payroll: Engine) -> Iterator[Engine]:  # noqa: F811
    vault = cast(Vault, cast(FastAPI, client.app).state.vault)
    sealed = asyncio.run(seal_note(FieldCipher(vault), "ten-ls", NOTE))
    with payroll.begin() as conn:
        _seed(conn, sealed)
    try:
        yield payroll
    finally:
        with payroll.begin() as conn:
            conn.execute(text("DELETE FROM role_assignments WHERE id = 'ra-m48o-filer'"))
            conn.execute(text("DELETE FROM role_permissions WHERE role_id = 'role-m48o-filer'"))
            conn.execute(text("DELETE FROM roles WHERE id = 'role-m48o-filer'"))
            for table in TABLES:
                conn.execute(text(f"DELETE FROM {table} WHERE id LIKE 'm48o-%'"))  # noqa: S608


def _ids(client: TestClient, route: str, **params: str) -> list[str]:
    res = client.get(API + route, params=params)
    assert res.status_code == 200, (route, res.text)
    return [row["id"] for row in res.json()["items"] if row["id"].startswith("m48o-")]


@pytest.mark.usefixtures("outputs")
def test_reads_filters_and_sealed_notes(client: TestClient, kc: FakeKeycloak) -> None:
    sign_in(client, kc)
    filing = [f for f in client.get(API + "statutory-filings").json()["items"] if f["id"].startswith("m48o-")]
    assert [(f["id"], f["payRunIds"], f["externalReference"]) for f in filing] == [("m48o-sf", ["m48-run"], "ACK-1")]
    assert _ids(client, "bank-payment-files") == ["m48o-bf", "m48o-bf-2"]
    assert _ids(client, "bank-payment-files", payRunId="m48-run-2") == ["m48o-bf-2"]
    flags = {
        f["id"]: f for f in client.get(API + "payroll-anomaly-flags", params={"payRunId": "m48-run"}).json()["items"]
    }
    assert set(flags) == {"m48o-af", "m48o-af-done"}
    assert flags["m48o-af"]["aiGenerated"] is True and flags["m48o-af"]["reasons"][0]["field"] == "gross"
    assert (flags["m48o-af-done"]["resolutionNote"], flags["m48o-af"]["resolutionNote"]) == (NOTE, None)
    for route in ("bank-payment-files", "payroll-anomaly-flags"):
        for run in ("m48-run-rv", "missing"):
            res = client.get(API + route, params={"payRunId": run})
            assert res.status_code == 404 and res.json()["error"]["code"] == "not_found", (route, run)


def test_flag_decision_rules(client: TestClient, kc: FakeKeycloak, outputs: Engine) -> None:
    decision = API + "payroll-anomaly-flags/m48o-af/decision"
    confirm = {"resolution": "confirmed_issue", "note": None}
    sign_in(client, kc, **TEACHER)
    assert client.post(decision, json=confirm, headers=csrf(client, "m48o-d0")).status_code == 403
    sign_in(client, kc)
    missing = client.post(API + "payroll-anomaly-flags/missing/decision", json=confirm, headers=csrf(client, "m48o-d1"))
    assert missing.status_code == 404
    other = client.post(
        API + "payroll-anomaly-flags/m48o-af-rv/decision", json=confirm, headers=csrf(client, "m48o-d2")
    )
    assert other.status_code == 404
    assert client.post(decision, json=confirm, headers=csrf(client, None)).status_code == 400
    for number, (body, path) in enumerate(
        (
            ({"resolution": "dismissed", "note": None}, "note"),
            ({"resolution": "dismissed", "note": "   "}, "note"),
            ({"resolution": "open", "note": None}, "resolution"),
            ({**confirm, "extra": 1}, "body"),
        )
    ):
        res = client.post(decision, json=body, headers=csrf(client, f"m48o-d3-{number}"))
        assert res.status_code == 422 and res.json()["error"]["details"][0]["path"] == path, res.text
        assert res.json()["error"]["details"][0]["message"] == "Invalid payroll field"
    done = client.post(decision, json=confirm, headers=csrf(client, "m48o-d4"))
    assert done.status_code == 200, done.text
    assert (done.json()["resolution"], done.json()["resolvedByStaffProfileId"]) == ("confirmed_issue", PRIYA)
    replay = client.post(decision, json=confirm, headers=csrf(client, "m48o-d4"))
    assert replay.status_code == 200 and replay.json() == done.json()
    again = client.post(decision, json={"resolution": "dismissed", "note": "x"}, headers=csrf(client, "m48o-d5"))
    assert again.status_code == 409
    dismiss = {"resolution": "dismissed", "note": f" {NOTE} "}
    dismissed = client.post(
        API + "payroll-anomaly-flags/m48o-af-2/decision", json=dismiss, headers=csrf(client, "m48o-d6")
    )
    assert dismissed.status_code == 200 and dismissed.json()["resolutionNote"] == NOTE, dismissed.text
    with outputs.connect() as conn:
        stored = conn.scalar(text("SELECT resolution_note FROM payroll_anomaly_flags WHERE id = 'm48o-af-2'"))
        status = conn.scalar(text("SELECT status FROM pay_runs WHERE id = 'm48-run-2'"))
        audit = conn.execute(
            text("SELECT action, changes FROM audit_events WHERE target_id IN ('m48o-af', 'm48o-af-2') ORDER BY seq")
        ).all()
    assert stored is not None and stored.startswith("v1:") and NOTE not in stored
    assert status == "calculated"  # a decision never moves the pay run
    assert [row.action for row in audit] == ["m48.payrollAnomalyFlag.decided"] * 2
    assert NOTE not in str([row.changes for row in audit]) and "resolutionNote" in str(audit[1].changes)


def test_filing_permission_and_people_without_payroll(client: TestClient, kc: FakeKeycloak, outputs: Engine) -> None:
    sign_in(client, kc, **TEACHER)
    assert client.get(API + "statutory-filings").status_code == 403
    with outputs.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO roles (id, tenant_id, name, system, allowed_scope_kinds) "
                "VALUES ('role-m48o-filer', 'ten-ls', 'role-m48o-filer', false, ARRAY['own']::varchar[])"
            )
        )
        conn.execute(
            text(
                "INSERT INTO role_permissions (role_id, permission_code, tenant_id) VALUES "
                "('role-m48o-filer', 'm48.filing.manage', 'ten-ls')"
            )
        )
        user = conn.scalar(text("SELECT id FROM users WHERE email = :e"), {"e": TEACHER["email"]})
        conn.execute(
            text(
                "INSERT INTO role_assignments (id, tenant_id, user_id, role_id, scope_kind, scope_target_id, "
                "effective_from, effective_to, granted_by) VALUES ('ra-m48o-filer', 'ten-ls', :u, "
                "'role-m48o-filer', 'own', NULL, '2026-01-01', NULL, 'usr-ls-priya')"
            ),
            {"u": user},
        )
    sign_in(client, kc, **TEACHER)
    assert _ids(client, "statutory-filings") == ["m48o-sf"]
    assert client.get(API + "bank-payment-files").status_code == 403
    assert client.get(API + "payroll-anomaly-flags").status_code == 403
    sign_in(client, kc, **GUARDIAN)
    for route in ("statutory-filings", "bank-payment-files", "payroll-anomaly-flags"):
        assert client.get(API + route).status_code == 403, route
    res = client.post(
        API + "payroll-anomaly-flags/m48o-af/decision",
        json={"resolution": "confirmed_issue", "note": None},
        headers=csrf(client, "m48o-g1"),
    )
    assert res.status_code == 403


def test_module_switch_denies_outputs(client: TestClient, kc: FakeKeycloak, test_db: DbUrls) -> None:
    sign_in(client, kc)
    engine = create_engine(test_db.owner_url)
    switch = text("UPDATE entitlements SET enabled = :on WHERE tenant_id = 'ten-ls' AND module_id = 'M48'")
    with engine.begin() as conn:
        conn.execute(switch, {"on": False})
    try:
        res = client.get(API + "statutory-filings")
        assert res.status_code == 403 and res.json()["error"]["code"] == "module_disabled"
        res = client.post(
            API + "payroll-anomaly-flags/m48o-af/decision",
            json={"resolution": "confirmed_issue", "note": None},
            headers=csrf(client, "m48o-m1"),
        )
        assert res.status_code == 403 and res.json()["error"]["code"] == "module_disabled"
    finally:
        with engine.begin() as conn:
            conn.execute(switch, {"on": True})
        engine.dispose()


def test_rls_refs_and_checks(test_db: DbUrls, outputs: Engine) -> None:
    app = create_engine(test_db.app_url)
    with app.connect() as conn:
        conn.execute(text("SELECT set_config('app.tenant_id', 'ten-rv', false)"))
        for table in TABLES:
            ids = conn.execute(text(f"SELECT id FROM {table} WHERE id LIKE 'm48o-%'")).scalars().all()  # noqa: S608
            assert ids and all(row_id.endswith("-rv") for row_id in ids), table
        conn.rollback()
    app.dispose()
    flag = (
        "INSERT INTO payroll_anomaly_flags (id, tenant_id, pay_run_id, payslip_id, ai_generated, kind, severity, "
        "reasons, resolution, resolved_by_staff_profile_id, resolved_at, resolution_note) VALUES ('m48o-x', "
    )
    bad = (
        flag + "'ten-rv', 'm48-run', NULL, true, 'other', 'info', '[{}]', 'open', NULL, NULL, NULL)",  # A's run
        flag + "'ten-rv', 'm48-run-rv', 'm48-ps-a', true, 'other', 'info', '[{}]', 'open', NULL, NULL, NULL)",
        flag + "'ten-ls', 'm48-run', NULL, false, 'other', 'info', '[{}]', 'open', NULL, NULL, NULL)",
        flag + "'ten-ls', 'm48-run', NULL, true, 'other', 'info', '[]', 'open', NULL, NULL, NULL)",
        "UPDATE payroll_anomaly_flags SET resolution_note = NULL WHERE id = 'm48o-af-done'",  # dismissed needs a note
        "UPDATE payroll_anomaly_flags SET resolution_note = 'plain text' WHERE id = 'm48o-af-done'",
        "UPDATE payroll_anomaly_flags SET resolution = 'confirmed_issue' WHERE id = 'm48o-af'",  # no resolver
        "UPDATE payroll_anomaly_flags SET resolved_at = created_at - interval '1 day' WHERE id = 'm48o-af-done'",
        "UPDATE statutory_filings SET submitted_by_staff_profile_id = NULL WHERE id = 'm48o-sf'",
        "UPDATE statutory_filings SET status = 'draft', submitted_by_staff_profile_id = NULL, submitted_at = NULL, "
        "external_reference = NULL WHERE id = 'm48o-sf'",  # a draft has no file
        "UPDATE statutory_filings SET rejection_note = 'Late' WHERE id = 'm48o-sf'",
        "UPDATE statutory_filings SET pay_run_ids = ARRAY['m48-run', 'm48-run']::varchar[] WHERE id = 'm48o-sf'",
        "UPDATE statutory_filings SET pay_run_ids = ARRAY[]::varchar[] WHERE id = 'm48o-sf'",
        "UPDATE statutory_filings SET period_end = '2026-10-01' WHERE id = 'm48o-sf'",
        "UPDATE statutory_filings SET institution_id = 'ins-rv' WHERE id = 'm48o-sf'",
        "UPDATE bank_payment_files SET line_count = 0 WHERE id = 'm48o-bf'",
        "UPDATE bank_payment_files SET sha256 = 'ABC' WHERE id = 'm48o-bf'",
        "UPDATE bank_payment_files SET status = 'downloaded' WHERE id = 'm48o-bf'",  # no downloader
        "UPDATE bank_payment_files SET total_amount = 0 WHERE id = 'm48o-bf'",
    )
    for sql in bad:
        with pytest.raises(IntegrityError), outputs.begin() as conn:
            conn.execute(text(sql))


def test_models_match_and_force_rls(test_db: DbUrls) -> None:
    engine = create_engine(test_db.owner_url)
    with engine.connect() as conn:
        inspector = inspect(conn)
        for model in (output_models.StatutoryFiling, output_models.BankPaymentFile, output_models.PayrollAnomalyFlag):
            name = str(model.__tablename__)
            columns = {c["name"]: c["nullable"] for c in inspector.get_columns(name)}
            assert columns == {c.name: c.nullable for c in Base.metadata.tables[name].columns}
            rls = conn.execute(
                text("SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE oid = to_regclass(:n)"),
                {"n": name},
            ).one()
            assert tuple(rls) == (True, True), name
    engine.dispose()
