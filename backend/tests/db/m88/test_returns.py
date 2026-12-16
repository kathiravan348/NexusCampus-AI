"""M88 statutory returns read API: global packs, runs, issues, permissions, RLS, checks, schema (NEX-452)."""

from collections.abc import Iterator
from typing import Any
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, inspect, text
from sqlalchemy.exc import IntegrityError, ProgrammingError

from nexus.core.models import Base
from nexus.modules.m88 import models
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.fake_keycloak import FakeKeycloak

API = "/api/v1/"
TEACHER = {"email": "arjun.mehta@littlesteps.example.edu", "sub": "kc-arjun"}
PRIYA, HELEN = "rp-ls-priya-staff", "rp-rv-helen-staff"
FIELDS = '[{"key": "centre_code", "label": "Centre code", "required": true, "sourceModule": "M01"}]'


def _seed(conn: Any) -> None:
    def run(sql: str, rows: list[dict[str, Any]]) -> None:
        conn.execute(text(sql), rows)

    run(
        "INSERT INTO statutory_return_packs (id, code, country_code, name, authority, version, effective_from, "
        "effective_to, institution_types, fields, source, demo) VALUES (:id, :code, :cc, :name, :auth, :ver, "
        "'2026-04-01', :to_date, :types, CAST(:fields AS jsonb), 'Demo spec', true)",
        [
            {
                "id": "m88-pack-1",
                "code": "IN-TEST-EY-2026",
                "cc": "IN",
                "name": "Early Years Return (Demo)",
                "auth": "Ministry Demo",
                "ver": 1,
                "to_date": "2027-03-31",
                "types": ["ey"],
                "fields": FIELDS,
            },
            {
                "id": "m88-pack-2",
                "code": "GB-TEST-K12-2026",
                "cc": "GB",
                "name": "School Census (Demo)",
                "auth": "Department Demo",
                "ver": 2,
                "to_date": None,
                "types": ["k12", "grp"],
                "fields": FIELDS,
            },
        ],
    )
    run(
        "INSERT INTO statutory_return_runs (id, tenant_id, institution_id, pack_id, client_id, period_label, status, "
        "prepared_by_staff_profile_id, error_count, warning_count, output_file_id, submitted_by_staff_profile_id, "
        "submitted_at, authority_reference, rejection_note) VALUES "
        "(:id, :t, :ins, :pack, :cid, :period, :status, :prep, :errs, :warns, :file_id, :sub_by, "
        "CASE WHEN CAST(:sub_by AS varchar) IS NULL THEN NULL ELSE now() END, :ref, :rej)",
        [
            {
                "id": "m88-run-draft",
                "t": "ten-ls",
                "ins": "ins-ls",
                "pack": "m88-pack-1",
                "cid": str(uuid4()),
                "period": "2026-27",
                "status": "needs_fixes",
                "prep": PRIYA,
                "errs": 1,
                "warns": 1,
                "file_id": None,
                "sub_by": None,
                "ref": None,
                "rej": None,
            },
            {
                "id": "m88-run-sub",
                "t": "ten-ls",
                "ins": "ins-ls",
                "pack": "m88-pack-2",
                "cid": str(uuid4()),
                "period": "2026-Q4",
                "status": "submitted",
                "prep": PRIYA,
                "errs": 0,
                "warns": 0,
                "file_id": "m88-out-sub",
                "sub_by": PRIYA,
                "ref": "AUTH-2026-01",
                "rej": None,
            },
            {
                "id": "m88-run-rv",
                "t": "ten-rv",
                "ins": "ins-rv",
                "pack": "m88-pack-2",
                "cid": str(uuid4()),
                "period": "2026-27",
                "status": "ready",
                "prep": HELEN,
                "errs": 0,
                "warns": 0,
                "file_id": "m88-out-rv",
                "sub_by": None,
                "ref": None,
                "rej": None,
            },
        ],
    )
    run(
        "INSERT INTO statutory_return_issues (id, tenant_id, run_id, severity, kind, field_key, record_entity, "
        "record_id, message, resolved_by_staff_profile_id, resolved_at) VALUES "
        "(:id, :t, :run, :sev, :kind, 'centre_code', :ent, :rid, :msg, :res_by, "
        "CASE WHEN CAST(:res_by AS varchar) IS NULL THEN NULL ELSE now() END)",
        [
            {
                "id": "m88-iss-1",
                "t": "ten-ls",
                "run": "m88-run-draft",
                "sev": "error",
                "kind": "missing",
                "ent": "institution",
                "rid": "ins-ls",
                "msg": "Field centre_code missing on institution ins-ls",
                "res_by": None,
            },
            {
                "id": "m88-iss-2",
                "t": "ten-ls",
                "run": "m88-run-sub",
                "sev": "warning",
                "kind": "inconsistent",
                "ent": None,
                "rid": None,
                "msg": "Field centre_code warning resolved",
                "res_by": PRIYA,
            },
            {
                "id": "m88-iss-rv",
                "t": "ten-rv",
                "run": "m88-run-rv",
                "sev": "warning",
                "kind": "invalid",
                "ent": "institution",
                "rid": "ins-rv",
                "msg": "Field centre_code warning on institution ins-rv",
                "res_by": None,
            },
        ],
    )


@pytest.fixture
def returns(test_db: DbUrls) -> Iterator[Engine]:
    engine = create_engine(test_db.owner_url)
    with engine.begin() as conn:
        _seed(conn)
    try:
        yield engine
    finally:
        with engine.begin() as conn:
            for table in ("statutory_return_issues", "statutory_return_runs", "statutory_return_packs"):
                conn.execute(text(f"DELETE FROM {table} WHERE id LIKE 'm88-%'"))  # noqa: S608
        engine.dispose()


@pytest.mark.usefixtures("returns")
def test_return_manager_reads_and_filters(client: TestClient, kc: FakeKeycloak) -> None:
    sign_in(client, kc)
    packs = client.get(API + "statutory-return-packs").json()["items"]
    mine = [p for p in packs if p["id"].startswith("m88-")]
    assert [p["id"] for p in mine] == ["m88-pack-1", "m88-pack-2"]
    assert mine[0]["institutionTypes"] == ["ey"]
    assert mine[0]["fields"] == [
        {"key": "centre_code", "label": "Centre code", "required": True, "sourceModule": "M01"}
    ]

    runs = client.get(API + "statutory-return-runs").json()["items"]
    assert [r["id"] for r in runs if r["id"].startswith("m88-")] == ["m88-run-draft", "m88-run-sub"]
    filtered = client.get(API + "statutory-return-runs", params={"packId": "m88-pack-1"}).json()["items"]
    assert [r["id"] for r in filtered] == ["m88-run-draft"]

    single = client.get(API + "statutory-return-runs/m88-run-sub").json()
    assert single["outputFileId"] == "m88-out-sub" and single["authorityReference"] == "AUTH-2026-01"
    assert "clientId" not in single

    issues = client.get(API + "statutory-return-issues").json()["items"]
    assert [i["id"] for i in issues if i["id"].startswith("m88-")] == ["m88-iss-1", "m88-iss-2"]
    by_run = client.get(API + "statutory-return-issues", params={"runId": "m88-run-draft"}).json()["items"]
    assert [i["id"] for i in by_run] == ["m88-iss-1"]
    assert by_run[0]["recordRef"] == {"entity": "institution", "id": "ins-ls"}
    by_sub = client.get(API + "statutory-return-issues", params={"runId": "m88-run-sub"}).json()["items"]
    assert by_sub[0]["recordRef"] is None and by_sub[0]["resolvedByStaffProfileId"] == PRIYA

    for route, params in (
        ("statutory-return-runs", {"packId": "m88-pack-missing"}),
        ("statutory-return-runs/m88-run-rv", None),
        ("statutory-return-runs/m88-run-missing", None),
        ("statutory-return-issues", {"runId": "m88-run-rv"}),
        ("statutory-return-issues", {"runId": "m88-run-missing"}),
    ):
        res = client.get(API + route, params=params)
        assert res.status_code == 404 and res.json()["error"]["code"] == "not_found", (route, params)


@pytest.mark.usefixtures("returns")
def test_archive_read_alone_is_forbidden_and_module_switch_blocks(
    client: TestClient, kc: FakeKeycloak, test_db: DbUrls
) -> None:
    engine = create_engine(test_db.owner_url)
    with engine.begin() as conn:
        role_id = conn.scalar(
            text(
                "SELECT ra.role_id FROM role_assignments ra "
                "JOIN users u ON u.id = ra.user_id "
                "WHERE u.email = 'arjun.mehta@littlesteps.example.edu' AND ra.tenant_id = 'ten-ls' LIMIT 1"
            )
        )
        assert role_id is not None
        had_archive = bool(
            conn.scalar(
                text(
                    "SELECT 1 FROM role_permissions WHERE tenant_id = 'ten-ls' "
                    "AND role_id = :r AND permission_code = 'm88.archive.read'"
                ),
                {"r": role_id},
            )
        )
        if not had_archive:
            conn.execute(
                text(
                    "INSERT INTO role_permissions (tenant_id, role_id, permission_code) "
                    "VALUES ('ten-ls', :r, 'm88.archive.read')"
                ),
                {"r": role_id},
            )
    try:
        sign_in(client, kc, **TEACHER)
        for route in (
            "statutory-return-packs",
            "statutory-return-runs",
            "statutory-return-runs/m88-run-draft",
            "statutory-return-issues",
        ):
            assert client.get(API + route).status_code == 403, route
    finally:
        if not had_archive:
            with engine.begin() as conn:
                conn.execute(
                    text(
                        "DELETE FROM role_permissions WHERE tenant_id = 'ten-ls' "
                        "AND role_id = :r AND permission_code = 'm88.archive.read'"
                    ),
                    {"r": role_id},
                )

    sign_in(client, kc)
    switch = text("UPDATE entitlements SET enabled = :on WHERE tenant_id = 'ten-ls' AND module_id = 'M88'")
    with engine.begin() as conn:
        conn.execute(switch, {"on": False})
    try:
        res = client.get(API + "statutory-return-packs")
        assert res.status_code == 403 and res.json()["error"]["code"] == "module_disabled"
    finally:
        with engine.begin() as conn:
            conn.execute(switch, {"on": True})
        engine.dispose()


@pytest.mark.usefixtures("returns")
def test_rls_grants_and_checks(test_db: DbUrls, returns: Engine) -> None:
    app = create_engine(test_db.app_url)
    with app.connect() as conn:
        conn.execute(text("SELECT set_config('app.tenant_id', 'ten-rv', false)"))
        assert conn.scalar(text("SELECT count(*) FROM statutory_return_packs WHERE id LIKE 'm88-%'")) == 2
        for table in ("statutory_return_runs", "statutory_return_issues"):
            ids = conn.execute(text(f"SELECT id FROM {table} WHERE id LIKE 'm88-%'")).scalars().all()  # noqa: S608
            assert ids and all(row_id.endswith("-rv") for row_id in ids), table
        conn.rollback()

    for sql in (
        "INSERT INTO statutory_return_packs (id, code, country_code, name, authority, version, effective_from, "
        "institution_types, fields, source, demo) VALUES ('m88-x', 'XX-01', 'IN', 'X', 'A', 1, '2026-04-01', "
        "ARRAY['ey'], '[]'::jsonb, 'S', true)",
        "UPDATE statutory_return_packs SET demo = false WHERE id = 'm88-pack-1'",
        "DELETE FROM statutory_return_packs WHERE id = 'm88-pack-1'",
        "DELETE FROM statutory_return_runs WHERE id = 'm88-run-rv'",
        "DELETE FROM statutory_return_issues WHERE id = 'm88-iss-rv'",
    ):
        with pytest.raises(ProgrammingError), app.begin() as conn:
            conn.execute(text("SELECT set_config('app.tenant_id', 'ten-rv', true)"))
            conn.execute(text(sql))
    app.dispose()

    bad = (
        # Packs: unique (code, version) and CHECKs
        "INSERT INTO statutory_return_packs (id, code, country_code, name, authority, version, effective_from, "
        "institution_types, fields, source, demo) VALUES ('m88-dup', 'IN-TEST-EY-2026', 'IN', 'N', 'A', 1, "
        "'2026-04-01', ARRAY['ey'], "
        '\'[{"key": "centre_code", "label": "Centre code", "required": true, "sourceModule": "M01"}]\'::jsonb, '
        "'S', true)",
        "UPDATE statutory_return_packs SET code = 'bad_code' WHERE id = 'm88-pack-1'",
        "UPDATE statutory_return_packs SET country_code = 'in' WHERE id = 'm88-pack-1'",
        "UPDATE statutory_return_packs SET name = ' ' WHERE id = 'm88-pack-1'",
        "UPDATE statutory_return_packs SET authority = ' leading' WHERE id = 'm88-pack-1'",
        "UPDATE statutory_return_packs SET version = 0 WHERE id = 'm88-pack-1'",
        "UPDATE statutory_return_packs SET effective_to = '2026-04-01' WHERE id = 'm88-pack-1'",
        "UPDATE statutory_return_packs SET institution_types = ARRAY[]::text[] WHERE id = 'm88-pack-1'",
        "UPDATE statutory_return_packs SET institution_types = ARRAY['ey', 'ey'] WHERE id = 'm88-pack-1'",
        "UPDATE statutory_return_packs SET institution_types = ARRAY['bad'] WHERE id = 'm88-pack-1'",
        "UPDATE statutory_return_packs SET fields = '[]'::jsonb WHERE id = 'm88-pack-1'",
        "UPDATE statutory_return_packs SET fields = "
        '\'[{"key": "a_1", "label": "A", "required": true, "sourceModule": "M01"}, '
        '{"key": "a_1", "label": "B", "required": false, "sourceModule": "M01"}]\'::jsonb '
        "WHERE id = 'm88-pack-1'",
        "UPDATE statutory_return_packs SET fields = "
        '\'[{"key": "BAD", "label": "A", "required": true, "sourceModule": "M01"}]\'::jsonb '
        "WHERE id = 'm88-pack-1'",
        "UPDATE statutory_return_packs SET source = '' WHERE id = 'm88-pack-1'",
        # Runs: CHECKs & cross-tenant FK
        "UPDATE statutory_return_runs SET period_label = '  ' WHERE id = 'm88-run-draft'",
        "UPDATE statutory_return_runs SET status = 'unknown' WHERE id = 'm88-run-draft'",
        "UPDATE statutory_return_runs SET error_count = -1 WHERE id = 'm88-run-draft'",
        "UPDATE statutory_return_runs SET status = 'ready', output_file_id = 'f-1' WHERE id = 'm88-run-draft'",
        "UPDATE statutory_return_runs SET output_file_id = 'f-1' WHERE id = 'm88-run-draft'",
        "UPDATE statutory_return_runs SET output_file_id = NULL WHERE id = 'm88-run-rv'",
        "UPDATE statutory_return_runs SET output_file_id = 'https://bad' WHERE id = 'm88-run-rv'",
        "UPDATE statutory_return_runs SET submitted_by_staff_profile_id = NULL WHERE id = 'm88-run-sub'",
        "UPDATE statutory_return_runs SET submitted_at = NULL WHERE id = 'm88-run-sub'",
        "UPDATE statutory_return_runs SET submitted_at = created_at - interval '1 second' WHERE id = 'm88-run-sub'",
        "UPDATE statutory_return_runs SET authority_reference = 'REF' WHERE id = 'm88-run-rv'",
        "UPDATE statutory_return_runs SET authority_reference = ' ' WHERE id = 'm88-run-sub'",
        "UPDATE statutory_return_runs SET status = 'rejected' WHERE id = 'm88-run-sub'",
        "UPDATE statutory_return_runs SET rejection_note = 'note' WHERE id = 'm88-run-sub'",
        "UPDATE statutory_return_runs SET updated_at = created_at - interval '1 second' WHERE id = 'm88-run-draft'",
        "INSERT INTO statutory_return_runs (id, tenant_id, institution_id, pack_id, client_id, period_label, status, "
        "prepared_by_staff_profile_id, error_count, warning_count) VALUES ('m88-bad-fk', 'ten-rv', 'ins-ls', "
        "'m88-pack-1', '00000000-0000-4000-8000-000000000452', '2026', 'draft', 'rp-rv-helen-staff', 0, 0)",
        # Issues: CHECKs & cross-tenant FK
        "UPDATE statutory_return_issues SET severity = 'info' WHERE id = 'm88-iss-1'",
        "UPDATE statutory_return_issues SET kind = 'other' WHERE id = 'm88-iss-1'",
        "UPDATE statutory_return_issues SET field_key = 'BadKey' WHERE id = 'm88-iss-1'",
        "UPDATE statutory_return_issues SET record_id = NULL WHERE id = 'm88-iss-1'",
        "UPDATE statutory_return_issues SET record_entity = 'bad' WHERE id = 'm88-iss-1'",
        "UPDATE statutory_return_issues SET record_id = '' WHERE id = 'm88-iss-1'",
        "UPDATE statutory_return_issues SET message = ' ' WHERE id = 'm88-iss-1'",
        "UPDATE statutory_return_issues SET resolved_at = NULL WHERE id = 'm88-iss-2'",
        "UPDATE statutory_return_issues SET resolved_at = created_at - interval '1 second' WHERE id = 'm88-iss-2'",
        "INSERT INTO statutory_return_issues (id, tenant_id, run_id, severity, kind, field_key, message) VALUES "
        "('m88-bad-iss', 'ten-rv', 'm88-run-draft', 'error', 'missing', 'centre_code', 'Cross-tenant run')",
    )
    for sql in bad:
        with pytest.raises(IntegrityError), returns.begin() as conn:
            conn.execute(text(sql))


def test_models_match_and_force_rls(test_db: DbUrls) -> None:
    engine = create_engine(test_db.owner_url)
    with engine.connect() as conn:
        inspector = inspect(conn)
        for model in (models.StatutoryReturnPack, models.StatutoryReturnRun, models.StatutoryReturnIssue):
            name = str(model.__tablename__)
            columns = {c["name"]: c["nullable"] for c in inspector.get_columns(name)}
            assert columns == {c.name: c.nullable for c in Base.metadata.tables[name].columns}, name
            rls = conn.execute(
                text("SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE oid = to_regclass(:n)"),
                {"n": name},
            ).one()
            assert tuple(rls) == ((False, False) if name == "statutory_return_packs" else (True, True)), name
    engine.dispose()
