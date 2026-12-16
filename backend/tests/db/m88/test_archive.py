"""M88 archive records and WORM versions read API, permissions, trigger, RLS, checks, schema (NEX-483)."""

from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, inspect, text
from sqlalchemy.exc import IntegrityError, ProgrammingError

from nexus.core.models import Base
from nexus.modules.m88 import models
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.db.m88 import HELEN, PRIYA, SHA_1, SHA_2, cleanup_archive, seed_archive
from tests.fake_keycloak import FakeKeycloak

API = "/api/v1/"
TEACHER = {"email": "arjun.mehta@littlesteps.example.edu", "sub": "kc-arjun"}
SHA_NEW = "e" * 64


@pytest.fixture
def archive(test_db: DbUrls) -> Iterator[Engine]:
    engine = create_engine(test_db.owner_url)
    with engine.begin() as conn:
        seed_archive(conn)
    try:
        yield engine
    finally:
        with engine.begin() as conn:
            cleanup_archive(conn)
        engine.dispose()


@pytest.mark.usefixtures("archive")
def test_archive_reads_and_filters(client: TestClient, kc: FakeKeycloak) -> None:
    sign_in(client, kc)
    records = client.get(API + "archive-records").json()["items"]
    mine = [r for r in records if r["id"].startswith("m88-arc-")]
    assert [r["id"] for r in mine] == ["m88-arc-rec-1", "m88-arc-rec-2"]
    assert mine[0]["subject"] == {"entity": "learner", "id": "lrn-ls-1"}
    assert mine[0]["sourceModule"] == "M22" and mine[0]["currentVersion"] == 2
    assert mine[0]["retentionState"] == "archived" and mine[0]["retainUntil"] == "2033-03-31"
    assert mine[0]["legalHold"] is True and mine[0]["legalHoldNote"] == "Board inquiry hold"
    assert mine[1]["subject"] is None and mine[1]["retentionState"] == "crypto_shredded"

    single = client.get(API + "archive-records/m88-arc-rec-1").json()
    assert single["id"] == "m88-arc-rec-1" and single["kind"] == "transcript"

    versions = client.get(API + "archive-record-versions").json()["items"]
    my_vers = [v for v in versions if v["id"].startswith("m88-arc-")]
    assert [v["id"] for v in my_vers] == ["m88-arc-ver-1", "m88-arc-ver-2", "m88-arc-ver-3"]

    by_rec = client.get(API + "archive-record-versions", params={"recordId": "m88-arc-rec-1"}).json()["items"]
    assert [v["id"] for v in by_rec] == ["m88-arc-ver-1", "m88-arc-ver-2"]
    assert by_rec[0]["fileId"] == "file-m88-arc-1-v1" and by_rec[0]["sha256"] == SHA_1
    assert by_rec[0]["supersedesVersion"] is None and by_rec[0]["recordedByStaffProfileId"] == PRIYA
    assert by_rec[1]["reason"] == "correction" and by_rec[1]["supersedesVersion"] == 1
    assert by_rec[1]["correctionNote"] == "Corrected attendance count" and by_rec[1]["sha256"] == SHA_2

    for route, params in (
        ("archive-records/m88-arc-rec-rv", None),
        ("archive-records/m88-arc-rec-missing", None),
        ("archive-record-versions", {"recordId": "m88-arc-rec-rv"}),
        ("archive-record-versions", {"recordId": "m88-arc-rec-missing"}),
    ):
        res = client.get(API + route, params=params)
        assert res.status_code == 404 and res.json()["error"]["code"] == "not_found", (route, params)


@pytest.mark.usefixtures("archive")
def test_permissions_and_module_switch(client: TestClient, kc: FakeKeycloak, test_db: DbUrls) -> None:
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

    def set_perm(code: str, present: bool) -> bool:
        with engine.begin() as conn:
            had = bool(
                conn.scalar(
                    text(
                        "SELECT 1 FROM role_permissions WHERE tenant_id = 'ten-ls' "
                        "AND role_id = :r AND permission_code = :c"
                    ),
                    {"r": role_id, "c": code},
                )
            )
            if present and not had:
                conn.execute(
                    text(
                        "INSERT INTO role_permissions (tenant_id, role_id, permission_code) VALUES ('ten-ls', :r, :c)"
                    ),
                    {"r": role_id, "c": code},
                )
            elif not present and had:
                conn.execute(
                    text(
                        "DELETE FROM role_permissions WHERE tenant_id = 'ten-ls' "
                        "AND role_id = :r AND permission_code = :c"
                    ),
                    {"r": role_id, "c": code},
                )
            return had

    routes = ("archive-records", "archive-records/m88-arc-rec-1", "archive-record-versions")
    had_return = set_perm("m88.return.manage", True)
    try:
        sign_in(client, kc, **TEACHER)
        for route in routes:
            assert client.get(API + route).status_code == 403, route
    finally:
        if not had_return:
            set_perm("m88.return.manage", False)

    had_read = set_perm("m88.archive.read", True)
    try:
        sign_in(client, kc, **TEACHER)
        for route in routes:
            assert client.get(API + route).status_code == 200, route
    finally:
        if not had_read:
            set_perm("m88.archive.read", False)

    sign_in(client, kc)
    switch = text("UPDATE entitlements SET enabled = :on WHERE tenant_id = 'ten-ls' AND module_id = 'M88'")
    with engine.begin() as conn:
        conn.execute(switch, {"on": False})
    try:
        res = client.get(API + "archive-records")
        assert res.status_code == 403 and res.json()["error"]["code"] == "module_disabled"
    finally:
        with engine.begin() as conn:
            conn.execute(switch, {"on": True})
        engine.dispose()


def _ver_insert(overrides: dict[str, Any]) -> tuple[str, dict[str, Any]]:
    row: dict[str, Any] = {
        "id": "m88-arc-bad-ver",
        "t": "ten-ls",
        "rec": "m88-arc-rec-1",
        "ver": 3,
        "fid": "file-m88-arc-bad",
        "sha": SHA_NEW,
        "size": 1024,
        "mt": "application/pdf",
        "reason": "reissue",
        "note": "Reissued copy",
        "sup": 2,
        "by": PRIYA,
    }
    row.update(overrides)
    sql = (
        "INSERT INTO archive_record_versions (id, tenant_id, record_id, version, file_id, sha256, size_bytes, "
        "media_type, reason, correction_note, supersedes_version, recorded_by_staff_profile_id) VALUES "
        "(:id, :t, :rec, :ver, :fid, :sha, :size, :mt, :reason, :note, :sup, :by)"
    )
    return sql, row


@pytest.mark.usefixtures("archive")
def test_worm_trigger_rls_grants_and_checks(test_db: DbUrls, archive: Engine) -> None:
    # Owner role cannot UPDATE, DELETE or TRUNCATE archive_record_versions (WORM trigger).
    for sql in (
        "UPDATE archive_record_versions SET size_bytes = 2048 WHERE id = 'm88-arc-ver-1'",
        "DELETE FROM archive_record_versions WHERE id = 'm88-arc-ver-1'",
        "TRUNCATE archive_record_versions",
    ):
        with pytest.raises(ProgrammingError), archive.begin() as conn:
            conn.execute(text(sql))

    # RLS isolation and nexus_app column-level grants.
    app = create_engine(test_db.app_url)
    with app.connect() as conn:
        conn.execute(text("SELECT set_config('app.tenant_id', 'ten-rv', false)"))
        for table in ("archive_records", "archive_record_versions"):
            ids = conn.execute(text(f"SELECT id FROM {table} WHERE id LIKE 'm88-arc-%'")).scalars().all()  # noqa: S608
            assert ids and all(row_id.endswith("-rv") for row_id in ids), table
        conn.rollback()

    # nexus_app may UPDATE only (legal_hold, legal_hold_note, updated_at) on archive_records.
    with app.begin() as conn:
        conn.execute(text("SELECT set_config('app.tenant_id', 'ten-rv', true)"))
        conn.execute(
            text(
                "UPDATE archive_records SET legal_hold = true, legal_hold_note = 'Audit review', "
                "updated_at = now() WHERE id = 'm88-arc-rec-rv'"
            )
        )
        conn.execute(
            text(
                "UPDATE archive_records SET legal_hold = false, legal_hold_note = NULL, "
                "updated_at = now() WHERE id = 'm88-arc-rec-rv'"
            )
        )

    for sql in (
        "INSERT INTO archive_records (id, tenant_id, institution_id, kind, title, source_module, current_version, "
        "retention_state, legal_hold) VALUES "
        "('m88-arc-x', 'ten-rv', 'ins-rv', 'other', 'X', 'M88', 1, 'active', false)",
        "UPDATE archive_records SET title = 'Changed' WHERE id = 'm88-arc-rec-rv'",
        "UPDATE archive_records SET kind = 'other' WHERE id = 'm88-arc-rec-rv'",
        "UPDATE archive_records SET retention_state = 'archived' WHERE id = 'm88-arc-rec-rv'",
        "UPDATE archive_records SET retain_until = '2035-01-01' WHERE id = 'm88-arc-rec-rv'",
        "UPDATE archive_records SET current_version = 2 WHERE id = 'm88-arc-rec-rv'",
        "DELETE FROM archive_records WHERE id = 'm88-arc-rec-rv'",
        "INSERT INTO archive_record_versions (id, tenant_id, record_id, version, file_id, sha256, size_bytes, "
        "media_type, reason, recorded_by_staff_profile_id) VALUES ('m88-arc-vx', 'ten-rv', 'm88-arc-rec-rv', 2, "
        "'f-x', 'eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee', 10, 'application/pdf', "
        "'reissue', 'rp-rv-helen-staff')",
        "UPDATE archive_record_versions SET size_bytes = 99 WHERE id = 'm88-arc-ver-rv'",
        "DELETE FROM archive_record_versions WHERE id = 'm88-arc-ver-rv'",
    ):
        with pytest.raises(ProgrammingError), app.begin() as conn:
            conn.execute(text("SELECT set_config('app.tenant_id', 'ten-rv', true)"))
            conn.execute(text(sql))
    app.dispose()

    bad_records = (
        "UPDATE archive_records SET kind = 'unknown' WHERE id = 'm88-arc-rec-1'",
        "UPDATE archive_records SET title = '  ' WHERE id = 'm88-arc-rec-1'",
        "UPDATE archive_records SET subject_id = NULL WHERE id = 'm88-arc-rec-1'",
        "UPDATE archive_records SET subject_entity = 'bad' WHERE id = 'm88-arc-rec-1'",
        "UPDATE archive_records SET subject_id = '' WHERE id = 'm88-arc-rec-1'",
        "UPDATE archive_records SET source_module = 'X99' WHERE id = 'm88-arc-rec-1'",
        "UPDATE archive_records SET current_version = 0 WHERE id = 'm88-arc-rec-1'",
        "UPDATE archive_records SET retention_state = 'deleted' WHERE id = 'm88-arc-rec-1'",
        "UPDATE archive_records SET legal_hold_note = NULL WHERE id = 'm88-arc-rec-1'",
        "UPDATE archive_records SET legal_hold_note = ' ' WHERE id = 'm88-arc-rec-1'",
        "UPDATE archive_records SET legal_hold = false WHERE id = 'm88-arc-rec-1'",
        "UPDATE archive_records SET legal_hold = true, legal_hold_note = 'Hold' WHERE id = 'm88-arc-rec-2'",
        "UPDATE archive_records SET updated_at = created_at - interval '1 second' WHERE id = 'm88-arc-rec-1'",
        "INSERT INTO archive_records (id, tenant_id, institution_id, kind, title, source_module, current_version, "
        "retention_state, legal_hold) VALUES "
        "('m88-arc-bad-fk', 'ten-rv', 'ins-ls', 'other', 'X', 'M88', 1, 'active', false)",
    )
    for sql in bad_records:
        with pytest.raises(IntegrityError), archive.begin() as conn:
            conn.execute(text(sql))

    bad_versions: tuple[dict[str, Any], ...] = (
        {"ver": 1, "reason": "initial", "note": None, "sup": None},  # duplicate (tenant_id, record_id, version)
        {"ver": 0, "sup": None},
        {"fid": "https://bad/url"},
        {"fid": "bad file"},
        {"sha": "A" * 64},
        {"sha": "abc"},
        {"size": 0},
        {"size": 1_073_741_825},
        {"mt": " "},
        {"reason": "other"},
        {"note": "  "},
        {"ver": 3, "reason": "initial", "note": None, "sup": 2},
        {"rec": "m88-arc-rec-2", "ver": 1, "reason": "correction", "note": "Fix", "sup": None},
        {"ver": 3, "reason": "correction", "note": None, "sup": 2},
        {"ver": 3, "sup": None},
        {"ver": 3, "sup": 1},
        {"rec": "m88-arc-rec-2", "ver": 1, "reason": "initial", "note": None, "sup": 1},
        {"rec": "m88-arc-rec-rv"},  # cross-tenant record FK
        {"by": HELEN},  # cross-tenant staff FK
    )
    for overrides in bad_versions:
        sql, params = _ver_insert(overrides)
        with pytest.raises(IntegrityError), archive.begin() as conn:
            conn.execute(text(sql), params)


def test_models_match_and_force_rls(test_db: DbUrls) -> None:
    engine = create_engine(test_db.owner_url)
    with engine.connect() as conn:
        inspector = inspect(conn)
        for model in (models.ArchiveRecord, models.ArchiveRecordVersion):
            name = str(model.__tablename__)
            columns = {c["name"]: c["nullable"] for c in inspector.get_columns(name)}
            assert columns == {c.name: c.nullable for c in Base.metadata.tables[name].columns}, name
            rls = conn.execute(
                text("SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE oid = to_regclass(:n)"),
                {"n": name},
            ).one()
            assert tuple(rls) == (True, True), name
    engine.dispose()
