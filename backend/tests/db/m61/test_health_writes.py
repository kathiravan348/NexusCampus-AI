"""Visit and care writes with sealed replay."""

import asyncio
import json
from datetime import UTC, datetime
from typing import Any, cast
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.idempotency import RESPONSE_FIELD, _purpose
from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from nexus.core.vault import key_name
from tests.db.auth_fixtures import sign_in
from tests.db.m60 import API, MANAGER, TEACHER, TENANT_A, grant_role_permission, revoke_role_permission
from tests.db.m60.test_visitor_writes import _post
from tests.db.m61.test_health import health_db as health_db
from tests.fake_keycloak import FakeKeycloak


def test_visit(client: TestClient, kc: FakeKeycloak, health_db: dict[str, Any]) -> None:
    sign_in(client, kc, **MANAGER)
    ids = health_db["ids"]
    now = datetime.now(UTC).isoformat().replace("+00:00", "Z")
    body = {
        "campusId": ids["campus"],
        "patientKind": "learner",
        "patientRefId": ids["learner_rp"],
        "arrivedAt": now,
        "complaint": "Test headache",
        "clientId": str(uuid4()),
        "deviceId": None,
    }
    row = _post(client, "clinic-visits", body, 201, key=None).json()
    assert _post(client, "clinic-visits", body, 200, key=None).json() == row
    close = {"leftAt": now, "assessment": "Test assessment", "outcome": "sent_home", "guardianNotifiedAt": None}
    _post(client, f"clinic-visits/{row['id']}/close", close, 422, key=None, field="guardianNotifiedAt")
    result = _post(
        client, f"clinic-visits/{row['id']}/close", {**close, "guardianNotifiedAt": now}, 200, key=None
    ).json()
    assert result["assessment"] == close["assessment"]
    _post(client, f"clinic-visits/{row['id']}/close", close, 409, key=None)
    assert client.get(API + f"clinic-visits/{row['id']}").json() == result
    with health_db["engine"].begin() as conn:
        sealed = conn.execute(
            text("SELECT complaint, assessment FROM clinic_visits WHERE id = :id"), {"id": row["id"]}
        ).one()
        assert all(value.startswith("v1:") for value in sealed)


def test_allergy_replay(client: TestClient, kc: FakeKeycloak, health_db: dict[str, Any]) -> None:
    sign_in(client, kc, **MANAGER)
    data = {
        "learnerId": health_db["ids"]["learner"],
        "allergen": "Test pollen",
        "allergenTags": [],
        "severity": "mild",
        "reaction": "Test reaction",
        "emergencyPlanFileId": None,
    }
    _post(client, "allergies", data, 422, key=None, field="Idempotency-Key")
    _post(client, "allergies", {**data, "severity": "anaphylaxis"}, 422, field="emergencyPlanFileId")
    with health_db["engine"].begin() as conn:
        before = set(conn.scalars(text("SELECT key FROM idempotency_keys WHERE tenant_id = 'ten-nb'")))
    key = str(uuid4())
    response = _post(client, "allergies", data, 201, key=key)
    again = _post(client, "allergies", data, 201, key=key)
    assert again.json() == response.json()
    assert again.headers["idempotent-replay"] == "true"
    assert _purpose("M61") == "field_health"
    with health_db["engine"].begin() as conn:
        rows = conn.execute(text("SELECT key, response FROM idempotency_keys WHERE tenant_id = 'ten-nb'")).all()
        new = [value for key, value in rows if key not in before]
        assert len(new) == 1 and isinstance(new[0], str) and new[0].startswith("v1:")
        assert "Test pollen" not in new[0] and "Test reaction" not in new[0]
        cipher: FieldCipher = cast(FastAPI, client.app).state.field_cipher
        decoded = asyncio.run(cipher.decrypt(key_name(TENANT_A, "field_health"), RESPONSE_FIELD, new[0]))
        assert json.loads(decoded) == response.json()
        assert conn.scalar(text("SELECT count(*) FROM allergies")) == 1
    change = {key: value for key, value in data.items() if key != "learnerId"}
    changed = client.patch(
        API + f"allergies/{response.json()['id']}",
        json={**change, "severity": "moderate"},
        headers={CSRF_HEADER: client.cookies[CSRF_COOKIE], "Idempotency-Key": str(uuid4())},
    )
    assert changed.status_code == 200, changed.text
    assert changed.json()["severity"] == "moderate"
    with health_db["engine"].begin() as conn:
        sealed = conn.execute(text("SELECT allergen, reaction FROM allergies")).one()
        assert all(value.startswith("v1:") for value in sealed)
    for statement in (
        "UPDATE allergies SET allergen = 'plaintext'",
        "UPDATE allergies SET reaction = 'plaintext'",
        "UPDATE allergies SET severity = 'invalid'",
        "UPDATE allergies SET severity = 'anaphylaxis'",
        "UPDATE allergies SET allergen_tags = ARRAY['eggs', 'eggs']",
        "UPDATE allergies SET allergen_tags = ARRAY['invalid']",
        "UPDATE allergies SET updated_at = created_at - interval '1 minute'",
    ):
        with pytest.raises(IntegrityError), health_db["engine"].begin() as conn:
            conn.execute(text(statement))


def test_dose_and_care(client: TestClient, kc: FakeKeycloak, health_db: dict[str, Any]) -> None:
    sign_in(client, kc, **MANAGER)
    ids = health_db["ids"]
    cipher: FieldCipher = cast(FastAPI, client.app).state.field_cipher
    plaintext = {
        "name": "Test medicine",
        "dose": "One tablet",
        "instructions": "After meal",
        "stored_at": "Locked shelf",
    }
    sealed = {
        key: asyncio.run(cipher.encrypt(key_name(TENANT_A, "field_health"), f"medication_orders.{key}", value))
        for key, value in plaintext.items()
    }
    with health_db["engine"].begin() as conn:
        conn.execute(
            text("""
            INSERT INTO medication_orders (id, tenant_id, learner_id, name, dose, route, schedule, instructions,
                starts_on, ends_on, stored_at, created_by_staff_profile_id, created_at, updated_at)
            VALUES ('m61-order', 'ten-nb', :learner, :name, :dose, 'oral', 'daily', :instructions,
                '2000-01-01', '2099-01-01', :stored_at, :staff, now(), now())
        """),
            {**sealed, "learner": ids["learner"], "staff": ids["staff1"]},
        )
    orders = client.get(API + "medication-orders?active=true").json()["items"]
    assert len(orders) == 1 and orders[0]["name"] == plaintext["name"]
    now = datetime.now(UTC).isoformat().replace("+00:00", "Z")
    dose = {
        "orderId": "m61-order",
        "givenAt": now,
        "outcome": "given",
        "note": "Test dose note",
        "clientId": str(uuid4()),
        "deviceId": None,
    }
    _post(
        client,
        "medication-administrations",
        {**dose, "givenAt": "1999-01-01T00:00:00Z"},
        422,
        key=None,
        field="givenAt",
    )
    stored = _post(client, "medication-administrations", dose, 201, key=None).json()
    assert _post(client, "medication-administrations", dose, 200, key=None).json() == stored
    with health_db["engine"].begin() as conn:
        grant_role_permission(conn, TENANT_A, "role-nb-teacher", "m61.medication.administer")
    try:
        sign_in(client, kc, **TEACHER)
        assert client.get(API + "medication-orders").status_code == 200
        assert client.get(API + "medication-administrations?orderId=m61-order").json()["items"] == [stored]
        for route in ("clinic-visits", "allergies", "immunisations", "health-incidents"):
            assert client.get(API + route).status_code == 403
        _post(client, "medication-administrations", dose, 409, key=None)
    finally:
        with health_db["engine"].begin() as conn:
            revoke_role_permission(conn, TENANT_A, "role-nb-teacher", "m61.medication.administer")
    sign_in(client, kc, **MANAGER)
    immunisation = {
        "learnerId": ids["learner"],
        "vaccine": "Test vaccine",
        "doseNumber": 1,
        "givenOn": "2000-01-01",
        "source": "clinic",
        "evidenceFileId": None,
    }
    _post(client, "immunisations", {**immunisation, "givenOn": "2099-01-01"}, 422, field="givenOn")
    result = _post(client, "immunisations", immunisation, 201).json()
    assert client.get(API + "immunisations").json()["items"] == [result]
    incident = {
        "campusId": ids["campus"],
        "learnerId": ids["learner"],
        "occurredAt": now,
        "place": "Test playground",
        "description": "Test incident",
        "injury": "minor",
        "emergencyEventId": None,
        "clinicVisitId": None,
        "guardianNotifiedAt": None,
    }
    _post(client, "health-incidents", incident, 422, field="guardianNotifiedAt")
    row = _post(client, "health-incidents", {**incident, "guardianNotifiedAt": now}, 201).json()
    assert client.get(API + f"health-incidents/{row['id']}").json() == row
    with health_db["engine"].begin() as conn:
        values = conn.execute(text("SELECT note FROM medication_administrations")).scalars().all()
        assert len(values) == 1 and values[0].startswith("v1:")
        assert conn.scalar(text("SELECT vaccine FROM immunisations")).startswith("v1:")
        assert all(
            value.startswith("v1:")
            for value in conn.execute(text("SELECT place, description FROM health_incidents")).one()
        )

    for statement in (
        "UPDATE medication_orders SET starts_on = ends_on + 1",
        "UPDATE medication_orders SET updated_at = created_at - interval '1 minute'",
        "UPDATE medication_orders SET name = 'plaintext'",
        "UPDATE medication_orders SET dose = 'plaintext'",
        "UPDATE medication_orders SET instructions = 'plaintext'",
        "UPDATE medication_orders SET stored_at = 'plaintext'",
        "UPDATE medication_orders SET route = 'invalid'",
        "UPDATE medication_orders SET schedule = 'invalid'",
        "UPDATE immunisations SET dose_number = 0",
        "UPDATE immunisations SET source = 'invalid'",
        "UPDATE immunisations SET vaccine = 'plaintext'",
        "UPDATE health_incidents SET injury = 'invalid'",
        "UPDATE health_incidents SET guardian_notified_at = NULL",
        "UPDATE health_incidents SET place = 'plaintext'",
        "UPDATE health_incidents SET description = 'plaintext'",
    ):
        with pytest.raises(IntegrityError), health_db["engine"].begin() as conn:
            conn.execute(text(statement))
    for outcome, note in (("invalid", None), ("given", "plaintext")):
        with pytest.raises(IntegrityError), health_db["engine"].begin() as conn:
            conn.execute(
                text("""
                INSERT INTO medication_administrations (id, tenant_id, order_id, given_at, outcome, note,
                    given_by_staff_profile_id, client_id)
                VALUES ('m61-invalid-dose', 'ten-nb', 'm61-order', now(), :outcome, :note, :staff, :client)
            """),
                {"outcome": outcome, "note": note, "staff": ids["staff1"], "client": str(uuid4())},
            )

    with health_db["engine"].begin() as conn:
        conn.execute(text("UPDATE medication_orders SET ends_on = '2000-01-02' WHERE id = 'm61-order'"))
    _post(client, "medication-orders/m61-order/end", {"endsOn": "2099-01-01"}, 409)
