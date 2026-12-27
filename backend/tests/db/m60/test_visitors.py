"""Real PostgreSQL tests for M60 reads, RLS, sealing, append-only triggers and CHECK constraints (NEX-607)."""

from __future__ import annotations

import asyncio
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from typing import Any, cast
from uuid import uuid4

import pytest
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, text
from sqlalchemy.exc import IntegrityError, ProgrammingError

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.models import Base
from nexus.core.vault import Vault
from nexus.modules.m60 import models
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.db.m60 import (
    API,
    DENIED_REASON_PLAIN,
    MANAGER,
    RESTRICTION_NOTE_PLAIN,
    TEACHER,
    TENANT_A,
    TENANT_B,
    cleanup_m60,
    grant_role_permission,
    revoke_role_permission,
    seal_samples,
    seed_rows,
    tenant_ids,
)
from tests.fake_keycloak import FakeKeycloak

_MODELS: tuple[Any, ...] = (models.VisitorPass, models.GateLogEntry, models.GateRestriction)


def _vault(client: TestClient) -> Vault:
    return cast(Vault, cast(FastAPI, client.app).state.vault)


@pytest.fixture
def visitors_db(test_db: DbUrls, client: TestClient) -> Iterator[dict[str, Any]]:
    cipher = FieldCipher(_vault(client))
    engine = create_engine(test_db.owner_url)
    with engine.begin() as conn:
        conn.execute(text("UPDATE tenants SET region = 'in' WHERE id = 'ten-nb'"))
        ids_a = tenant_ids(conn, TENANT_A)
        ids_b = tenant_ids(conn, TENANT_B)
        sealed_a = asyncio.run(seal_samples(cipher, TENANT_A))
        sealed_b = asyncio.run(seal_samples(cipher, TENANT_B))
        rows_a = seed_rows(conn, TENANT_A, "m60-a", ids_a, sealed_a)
        rows_b = seed_rows(conn, TENANT_B, "m60-b", ids_b, sealed_b)
        grant_role_permission(conn, TENANT_A, "role-nb-admin", "m60.visitor.read")
        grant_role_permission(conn, TENANT_A, "role-nb-admin", "m60.visitor.manage")
        grant_role_permission(conn, TENANT_A, "role-nb-admin", "m60.gate.record")
        grant_role_permission(conn, TENANT_A, "role-nb-admin", "m60.pickup.verify")
    try:
        yield {
            "engine": engine,
            "urls": test_db,
            "ids_a": ids_a,
            "ids_b": ids_b,
            "rows_a": rows_a,
            "rows_b": rows_b,
            "sealed_a": sealed_a,
        }
    finally:
        with engine.begin() as conn:
            cleanup_m60(conn)
            for perm in ("m60.visitor.read", "m60.visitor.manage", "m60.gate.record", "m60.pickup.verify"):
                revoke_role_permission(conn, TENANT_A, "role-nb-admin", perm)
            conn.execute(text("UPDATE tenants SET region = 'us' WHERE id = 'ten-nb'"))
        engine.dispose()


def test_models_match_migrated_schema(test_db: DbUrls) -> None:
    table_names = {model.__tablename__ for model in _MODELS}
    engine = create_engine(test_db.owner_url)
    try:
        with engine.connect() as conn:
            diff = compare_metadata(
                MigrationContext.configure(
                    conn,
                    opts={
                        "include_object": lambda obj, name, type_, reflected, compare_to: (
                            type_ != "table" or name in table_names
                        )
                    },
                ),
                Base.metadata,
            )
    finally:
        engine.dispose()
    assert diff == []


def test_reads_filters_order_and_decryption(client: TestClient, kc: FakeKeycloak, visitors_db: dict[str, Any]) -> None:
    rows_a = visitors_db["rows_a"]
    rows_b = visitors_db["rows_b"]
    ids_a = visitors_db["ids_a"]
    ids_b = visitors_db["ids_b"]
    engine: Engine = visitors_db["engine"]

    # Stored columns hold ciphertext, never plaintext.
    with engine.connect() as conn:
        raw_reason = conn.scalar(
            text("SELECT denied_reason FROM visitor_passes WHERE id = :id"), {"id": rows_a["pass_denied"]}
        )
        raw_note = conn.scalar(
            text("SELECT note FROM gate_restrictions WHERE id = :id"), {"id": rows_a["restr_active"]}
        )
        assert raw_reason and raw_reason.startswith("v1:") and DENIED_REASON_PLAIN not in raw_reason
        assert raw_note and raw_note.startswith("v1:") and RESTRICTION_NOTE_PLAIN not in raw_note

    sign_in(client, kc, **MANAGER)

    # Visitor passes
    res = client.get(f"{API}visitor-passes")
    assert res.status_code == 200, res.text
    pass_ids = [item["id"] for item in res.json()["items"]]
    assert pass_ids == [rows_a["pass_pre"], rows_a["pass_denied"]]  # newest first
    named = client.get(f"{API}visitor-passes", params={"ids": f"{rows_a['pass_pre']},{rows_b['pass_pre']}"})
    assert [i["id"] for i in named.json()["items"]] == [rows_a["pass_pre"]]  # never another institution's
    assert client.get(f"{API}visitor-passes", params={"ids": "a,,b"}).status_code == 400
    assert rows_b["pass_pre"] not in pass_ids

    denied = client.get(f"{API}visitor-passes/{rows_a['pass_denied']}")
    assert denied.status_code == 200
    assert denied.json()["deniedReason"] == DENIED_REASON_PLAIN

    by_status = client.get(f"{API}visitor-passes", params={"status": "pre_registered"})
    assert [i["id"] for i in by_status.json()["items"]] == [rows_a["pass_pre"]]

    by_campus = client.get(f"{API}visitor-passes", params={"campusId": ids_a["campus"]})
    assert by_campus.status_code == 200 and by_campus.json()["total"] == 2

    # Unknown or other-tenant filter/id -> 404
    assert client.get(f"{API}visitor-passes", params={"campusId": ids_b["campus"]}).status_code == 404
    assert client.get(f"{API}visitor-passes/{rows_b['pass_pre']}").status_code == 404

    # Invalid query params -> 422 with mock's paths
    bad_status = client.get(f"{API}visitor-passes", params={"status": "bogus"})
    assert bad_status.status_code == 422
    assert bad_status.json()["error"]["details"][0]["path"] == "status"

    bad_from = client.get(f"{API}visitor-passes", params={"from": "not-a-date"})
    assert bad_from.status_code == 422
    assert bad_from.json()["error"]["details"][0]["path"] == "from"

    reversed_window = client.get(
        f"{API}visitor-passes", params={"from": "2026-12-02T00:00:00Z", "to": "2026-12-01T00:00:00Z"}
    )
    assert reversed_window.status_code == 422
    assert reversed_window.json()["error"]["details"][0]["path"] == "to"

    # Gate log (newest first)
    gate_res = client.get(f"{API}gate-log")
    assert gate_res.status_code == 200, gate_res.text
    assert [i["id"] for i in gate_res.json()["items"]] == [rows_a["gate_second"], rows_a["gate_first"]]

    gate_filter = client.get(f"{API}gate-log", params={"gateId": rows_a["gate_name"], "subjectKind": "visitor"})
    assert [i["id"] for i in gate_filter.json()["items"]] == [rows_a["gate_first"]]
    assert client.get(f"{API}gate-log", params={"gateId": rows_b["gate_name"]}).status_code == 404
    assert client.get(f"{API}gate-log/{rows_b['gate_first']}").status_code == 404
    bad_kind = client.get(f"{API}gate-log", params={"subjectKind": "alien"})
    assert bad_kind.status_code == 422 and bad_kind.json()["error"]["details"][0]["path"] == "subjectKind"

    # Gate restrictions
    restr_all = client.get(f"{API}gate-restrictions")
    assert restr_all.status_code == 200
    assert restr_all.json()["total"] == 2
    restr_active = client.get(f"{API}gate-restrictions", params={"active": "true"})
    assert [i["id"] for i in restr_active.json()["items"]] == [rows_a["restr_active"]]
    assert restr_active.json()["items"][0]["note"] == RESTRICTION_NOTE_PLAIN

    restr_learner = client.get(f"{API}gate-restrictions", params={"learnerId": ids_a["learner"]})
    assert [i["id"] for i in restr_learner.json()["items"]] == [rows_a["restr_active"]]
    assert client.get(f"{API}gate-restrictions", params={"learnerId": ids_b["learner"]}).status_code == 404
    bad_active = client.get(f"{API}gate-restrictions", params={"active": "yes"})
    assert bad_active.status_code == 422 and bad_active.json()["error"]["details"][0]["path"] == "active"


def test_role_gates_and_module_disabled(client: TestClient, kc: FakeKeycloak, visitors_db: dict[str, Any]) -> None:
    engine: Engine = visitors_db["engine"]

    # Teacher with m60.visitor.read alone: passes OK, gate-log & restrictions 403
    with engine.begin() as conn:
        had_pickup = conn.scalar(
            text(
                "SELECT 1 FROM role_permissions WHERE tenant_id = :t AND role_id = 'role-nb-teacher' "
                "AND permission_code = 'm60.pickup.verify'"
            ),
            {"t": TENANT_A},
        )
        grant_role_permission(conn, TENANT_A, "role-nb-teacher", "m60.visitor.read")
        if had_pickup:
            revoke_role_permission(conn, TENANT_A, "role-nb-teacher", "m60.pickup.verify")
    try:
        sign_in(client, kc, **TEACHER)
        assert client.get(f"{API}visitor-passes").status_code == 200
        assert client.get(f"{API}gate-log").status_code == 403
        assert client.get(f"{API}gate-restrictions").status_code == 403
    finally:
        with engine.begin() as conn:
            revoke_role_permission(conn, TENANT_A, "role-nb-teacher", "m60.visitor.read")
            if had_pickup:
                grant_role_permission(conn, TENANT_A, "role-nb-teacher", "m60.pickup.verify")

    # m60.pickup.verify-only role reads restrictions
    with engine.begin() as conn:
        had_read = conn.scalar(
            text(
                "SELECT 1 FROM role_permissions WHERE tenant_id = :t AND role_id = 'role-nb-teacher' "
                "AND permission_code = 'm60.visitor.read'"
            ),
            {"t": TENANT_A},
        )
        if had_read:
            revoke_role_permission(conn, TENANT_A, "role-nb-teacher", "m60.visitor.read")
        grant_role_permission(conn, TENANT_A, "role-nb-teacher", "m60.pickup.verify")
    try:
        sign_in(client, kc, **TEACHER)
        assert client.get(f"{API}gate-restrictions").status_code == 200
        assert client.get(f"{API}gate-log").status_code == 403
        assert client.get(f"{API}visitor-passes").status_code == 403
    finally:
        with engine.begin() as conn:
            if not had_pickup:
                revoke_role_permission(conn, TENANT_A, "role-nb-teacher", "m60.pickup.verify")
            if had_read:
                grant_role_permission(conn, TENANT_A, "role-nb-teacher", "m60.visitor.read")

    # M60 disabled -> 403 module_disabled
    with engine.begin() as conn:
        conn.execute(
            text("UPDATE entitlements SET enabled = false WHERE tenant_id = :t AND module_id = 'M60'"),
            {"t": TENANT_A},
        )
    try:
        sign_in(client, kc, **MANAGER)
        res = client.get(f"{API}visitor-passes")
        assert res.status_code == 403
        assert res.json()["error"]["code"] == "module_disabled"
    finally:
        with engine.begin() as conn:
            conn.execute(
                text("UPDATE entitlements SET enabled = true WHERE tenant_id = :t AND module_id = 'M60'"),
                {"t": TENANT_A},
            )


def test_db_append_only_no_delete_rls_and_checks(visitors_db: dict[str, Any]) -> None:
    urls: DbUrls = visitors_db["urls"]
    rows_a = visitors_db["rows_a"]
    ids_a = visitors_db["ids_a"]
    sealed_a = visitors_db["sealed_a"]

    app_engine = create_engine(urls.app_url)
    try:
        with app_engine.connect() as conn:
            conn.execute(text("SELECT set_config('app.tenant_id', :t, false)"), {"t": TENANT_A})
            conn.commit()
            # Tenant B rows unseen under RLS
            assert conn.scalar(text("SELECT count(*) FROM visitor_passes WHERE id LIKE 'm60-b-%'")) == 0
            assert conn.scalar(text("SELECT count(*) FROM gate_log_entries WHERE id LIKE 'm60-b-%'")) == 0
            assert conn.scalar(text("SELECT count(*) FROM gate_restrictions WHERE id LIKE 'm60-b-%'")) == 0
            conn.rollback()

            # nexus_app cannot UPDATE/DELETE/TRUNCATE gate_log_entries
            for stmt in (
                text("UPDATE gate_log_entries SET direction = 'out' WHERE id = :id"),
                text("DELETE FROM gate_log_entries WHERE id = :id"),
            ):
                with pytest.raises(ProgrammingError), conn.begin():
                    conn.execute(stmt, {"id": rows_a["gate_first"]})

            with pytest.raises(ProgrammingError), conn.begin():
                conn.execute(text("TRUNCATE gate_log_entries"))

            # nexus_app cannot DELETE gate_restrictions, nor a visitor pass before its time (D305)
            with pytest.raises(ProgrammingError), conn.begin():
                conn.execute(text("DELETE FROM gate_restrictions WHERE id = :id"), {"id": rows_a["restr_active"]})
            with conn.begin():
                assert conn.execute(text("DELETE FROM visitor_passes")).rowcount == 0
    finally:
        app_engine.dispose()

    # Owner cannot UPDATE/DELETE/TRUNCATE gate_log_entries either (append-only for every role)
    engine: Engine = visitors_db["engine"]
    for stmt in (
        text("UPDATE gate_log_entries SET direction = 'out' WHERE id = :id"),
        text("DELETE FROM gate_log_entries WHERE id = :id"),
        text("TRUNCATE gate_log_entries"),
    ):
        with pytest.raises(Exception, match="append-only"), engine.begin() as conn:
            conn.execute(stmt, {"id": rows_a["gate_first"]})

    # CHECK: plaintext denied_reason rejected
    now = datetime.now(UTC)
    with pytest.raises(IntegrityError), engine.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO visitor_passes (id, tenant_id, campus_id, visitor_name, kind, purpose, "
                "expected_from, expected_to, status, denied_reason, created_by_staff_profile_id) "
                "VALUES ('chk-plain', :t, :c, 'Bad', 'guest', 'Visit', :ef, :et, 'denied', 'plain', :s)"
            ),
            {"t": TENANT_A, "c": ids_a["campus"], "ef": now, "et": now + timedelta(hours=1), "s": ids_a["staff1"]},
        )

    # CHECK: plaintext restriction note rejected
    with pytest.raises(IntegrityError), engine.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO gate_restrictions (id, tenant_id, kind, subject_name, learner_id, note, "
                "active_from, created_by_staff_profile_id) "
                "VALUES ('chk-note', :t, 'deny_entry', 'Bad', NULL, 'plaintext', '2026-01-01', :s)"
            ),
            {"t": TENANT_A, "s": ids_a["staff1"]},
        )

    # CHECK: duplicate corrects_entry_id refused
    cid1, cid2 = uuid4(), uuid4()
    with engine.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO gate_log_entries (id, tenant_id, campus_id, gate_id, at, direction, "
                "subject_kind, subject_ref_id, method, corrects_entry_id, client_id, "
                "recorded_by_staff_profile_id) "
                "VALUES ('chk-corr-1', :t, :c, 'g', :at, 'in', 'visitor', :ref, 'manual', :corr, :cid, :s)"
            ),
            {
                "t": TENANT_A,
                "c": ids_a["campus"],
                "at": now,
                "ref": rows_a["pass_pre"],
                "corr": rows_a["gate_first"],
                "cid": cid1,
                "s": ids_a["staff1"],
            },
        )
    with pytest.raises(IntegrityError), engine.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO gate_log_entries (id, tenant_id, campus_id, gate_id, at, direction, "
                "subject_kind, subject_ref_id, method, corrects_entry_id, client_id, "
                "recorded_by_staff_profile_id) "
                "VALUES ('chk-corr-2', :t, :c, 'g', :at, 'in', 'visitor', :ref, 'manual', :corr, :cid, :s)"
            ),
            {
                "t": TENANT_A,
                "c": ids_a["campus"],
                "at": now,
                "ref": rows_a["pass_pre"],
                "corr": rows_a["gate_first"],
                "cid": cid2,
                "s": ids_a["staff1"],
            },
        )

    # CHECK: valid sealed restriction passes check (sanity)
    assert sealed_a["note"].startswith("v1:")
