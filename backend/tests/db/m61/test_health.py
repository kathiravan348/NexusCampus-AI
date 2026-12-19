"""Database health read and privilege checks."""

import asyncio
from collections.abc import Iterator
from typing import Any, cast
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.exc import IntegrityError, ProgrammingError

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.vault import key_name
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.db.m60 import API, MANAGER, TEACHER, TENANT_A, TENANT_B, tenant_ids
from tests.fake_keycloak import FakeKeycloak


@pytest.fixture
def health_db(test_db: DbUrls) -> Iterator[dict[str, Any]]:
    engine = create_engine(test_db.owner_url)
    with engine.begin() as conn:
        ids = tenant_ids(conn, TENANT_A)
        existing_keys = set(conn.scalars(text("SELECT key FROM idempotency_keys WHERE tenant_id = 'ten-nb'")))
        conn.execute(text("UPDATE tenants SET region = 'in' WHERE id = 'ten-nb'"))
    try:
        yield {"engine": engine, "ids": ids, "urls": test_db}
    finally:
        with engine.begin() as conn:
            conn.execute(
                text("ALTER TABLE medication_administrations DISABLE TRIGGER medication_administrations_append_only")
            )
            conn.execute(text("DELETE FROM medication_administrations"))
            conn.execute(
                text("ALTER TABLE medication_administrations ENABLE TRIGGER medication_administrations_append_only")
            )
            for table in (
                "health_incidents",
                "allergies",
                "immunisations",
                "medication_orders",
                "clinic_visits",
                "health_files",
            ):
                conn.execute(text(f"DELETE FROM {table}"))  # noqa: S608
            conn.execute(text("DELETE FROM learners WHERE id LIKE 'm60-lrn-%'"))
            keys = set(conn.scalars(text("SELECT key FROM idempotency_keys WHERE tenant_id = 'ten-nb'")))
            for key in keys - existing_keys:
                conn.execute(
                    text("DELETE FROM idempotency_keys WHERE tenant_id = 'ten-nb' AND key = :key"), {"key": key}
                )
            conn.execute(text("UPDATE tenants SET region = 'us' WHERE id = 'ten-nb'"))
        engine.dispose()


def test_reads(client: TestClient, kc: FakeKeycloak, health_db: dict[str, Any]) -> None:
    with health_db["engine"].begin() as conn:
        before = conn.scalar(text("SELECT count(*) FROM audit_events WHERE action = 'm61.health.read'"))
    sign_in(client, kc, **MANAGER)
    paths = (
        "clinic-visits",
        "allergies",
        "immunisations",
        "health-incidents",
        "medication-orders",
        "medication-administrations",
    )
    for path in paths:
        result = client.get(API + path)
        assert result.status_code == 200, result.text
        assert result.json()["items"] == []
    for path in (
        "clinic-visits/missing",
        "health-incidents/missing",
        "allergies?learnerId=missing",
        "medication-administrations?orderId=missing",
    ):
        assert client.get(API + path).status_code == 404
    for path in (
        "clinic-visits?open=bad",
        "clinic-visits?patientKind=bad",
        "allergies?severity=bad",
        "health-incidents?injury=bad",
    ):
        assert client.get(API + path).status_code == 422
    sign_in(client, kc, **TEACHER)
    for path in paths:
        assert client.get(API + path).status_code == 403
    with health_db["engine"].begin() as conn:
        count = conn.scalar(text("SELECT count(*) FROM audit_events WHERE action = 'm61.health.read'"))
        assert count == before + len(paths)
        assert (
            conn.scalar(
                text("SELECT count(*) FROM audit_events WHERE action = 'm61.health.read' AND changes <> '[]'::jsonb")
            )
            == 0
        )


def test_privileges(health_db: dict[str, Any]) -> None:
    app = create_engine(health_db["urls"].app_url)
    try:
        with app.connect() as conn:
            for statement in (
                "UPDATE medication_administrations SET note = NULL",
                "DELETE FROM medication_administrations",
                "DELETE FROM clinic_visits",
                "DELETE FROM medication_orders",
                "DELETE FROM immunisations",
                "DELETE FROM allergies",
                "DELETE FROM health_incidents",
                "DELETE FROM health_files",
                "TRUNCATE medication_administrations",
                "INSERT INTO medication_orders (id) VALUES ('bad')",
            ):
                with pytest.raises(ProgrammingError), conn.begin():
                    conn.execute(text(statement))
    finally:
        app.dispose()


def test_tenant_scope_and_constraints(client: TestClient, kc: FakeKeycloak, health_db: dict[str, Any]) -> None:
    engine = health_db["engine"]
    cipher: FieldCipher = cast(FastAPI, client.app).state.field_cipher
    complaint = asyncio.run(
        cipher.encrypt(key_name(TENANT_B, "field_health"), "clinic_visits.complaint", "Test complaint")
    )
    with engine.begin() as conn:
        ids = tenant_ids(conn, TENANT_B)
        conn.execute(
            text("""
            INSERT INTO clinic_visits (id, tenant_id, campus_id, patient_kind, patient_ref_id, arrived_at,
                complaint, seen_by_staff_profile_id, client_id, created_at, updated_at)
            VALUES ('m61-other-visit', :tenant, :campus, 'learner', :profile, now(), :complaint,
                :staff, :client, now(), now())
        """),
            {
                "tenant": TENANT_B,
                "campus": ids["campus"],
                "profile": ids["learner_rp"],
                "staff": ids["staff1"],
                "client": str(uuid4()),
                "complaint": complaint,
            },
        )
        conn.execute(
            text("""
            INSERT INTO health_files (id, tenant_id, learner_id, purpose, content_type, size_bytes, sha256,
                object_key, uploaded_by_staff_profile_id, completed_at)
            VALUES ('m61-other-file', :tenant, :learner, 'allergy_plan', 'application/pdf', 1, repeat('a', 64),
                'test-object-key', :staff, now())
        """),
            {"tenant": TENANT_B, "learner": ids["learner"], "staff": ids["staff1"]},
        )
    sign_in(client, kc, **MANAGER)
    assert client.get(API + "clinic-visits").json()["total"] == 0
    assert client.get(API + "clinic-visits/m61-other-visit").status_code == 404
    assert client.get(API + "health-files/m61-other-file/file").status_code == 404
    assert client.get(API + "clinic-visits", params={"campusId": ids["campus"]}).status_code == 404
    assert client.get(API + "allergies", params={"learnerId": ids["learner"]}).status_code == 404
    for statement in (
        "UPDATE clinic_visits SET complaint = 'plaintext' WHERE id = 'm61-other-visit'",
        "UPDATE clinic_visits SET assessment = 'plaintext' WHERE id = 'm61-other-visit'",
        "UPDATE clinic_visits SET patient_kind = 'invalid' WHERE id = 'm61-other-visit'",
        "UPDATE clinic_visits SET outcome = 'invalid', left_at = arrived_at WHERE id = 'm61-other-visit'",
        "UPDATE clinic_visits SET left_at = arrived_at - interval '1 minute', "
        "outcome = 'rested' WHERE id = 'm61-other-visit'",
        "UPDATE clinic_visits SET updated_at = created_at - interval '1 minute' WHERE id = 'm61-other-visit'",
        "UPDATE clinic_visits SET outcome = 'rested' WHERE id = 'm61-other-visit'",
        "UPDATE clinic_visits SET left_at = arrived_at, outcome = 'sent_home' WHERE id = 'm61-other-visit'",
        "UPDATE health_files SET size_bytes = 0 WHERE id = 'm61-other-file'",
        "UPDATE health_files SET purpose = 'invalid' WHERE id = 'm61-other-file'",
        "UPDATE health_files SET content_type = 'invalid' WHERE id = 'm61-other-file'",
        "UPDATE health_files SET sha256 = 'invalid' WHERE id = 'm61-other-file'",
        "UPDATE health_files SET id = '/invalid' WHERE id = 'm61-other-file'",
    ):
        with pytest.raises(IntegrityError), engine.begin() as conn:
            conn.execute(text(statement))
    with pytest.raises(ProgrammingError, match="append-only"), engine.begin() as conn:
        conn.execute(text("TRUNCATE medication_administrations"))
    with engine.begin() as conn:
        conn.execute(text("UPDATE entitlements SET enabled = false WHERE tenant_id = 'ten-nb' AND module_id = 'M61'"))
    try:
        sign_in(client, kc, **MANAGER)
        result = client.get(API + "clinic-visits")
        assert result.status_code == 403 and result.json()["error"]["code"] == "module_disabled"
    finally:
        with engine.begin() as conn:
            conn.execute(
                text("UPDATE entitlements SET enabled = true WHERE tenant_id = 'ten-nb' AND module_id = 'M61'")
            )
