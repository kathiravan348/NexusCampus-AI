"""M69 staff decisions and transitions."""

from typing import cast

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from sqlalchemy.exc import IntegrityError

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from nexus.core.vault import key_name
from tests.db.auth_fixtures import sign_in
from tests.db.m52 import key, manager, post
from tests.db.m60 import API, GUARDIAN, TENANT_A, grant_role_permission, revoke_role_permission, tenant_ids
from tests.db.m64 import activities_db as activities_db
from tests.db.m69 import agreement_input, profile_input, visa_input
from tests.db.m69 import international_db as international_db
from tests.fake_keycloak import FakeKeycloak


def test_transitions(client: TestClient, kc: FakeKeycloak, international_db: Engine) -> None:
    manager(client, kc)
    with international_db.begin() as conn:
        learner = tenant_ids(conn, TENANT_A)["learner"]
    post(client, "visa-records", visa_input(learner), 404)
    body = profile_input(learner)
    assert client.post(API + "international-profiles", json=body).status_code == 422
    post(client, "international-profiles", {**body, "nationality": "ZZ"}, 422)
    headers = key()
    response = client.post(API + "international-profiles", json=body, headers=headers)
    assert response.status_code == 201, response.text
    assert client.post(API + "international-profiles", json=body, headers=headers).json() == response.json()
    profile = response.json()
    path = API + f"international-profiles/{profile['id']}"
    assert client.patch(path, json={"secondNationality": "IN"}, headers=key()).status_code == 422
    assert client.patch(path, json={"sponsor": "family"}, headers=key()).status_code == 200
    post(client, "international-profiles", body, 409)
    visa = post(client, "visa-records", visa_input(learner), 201)
    path = API + f"visa-records/{visa['id']}"
    assert client.patch(path, json={"status": "granted"}, headers=key()).status_code == 409
    assert client.patch(path, json={"status": "applied"}, headers=key()).status_code == 200
    response = client.patch(path, json={"conditions": "Updated private note"}, headers=key())
    assert response.status_code == 200, response.text
    assert response.json()["conditions"] == "Updated private note"
    with international_db.begin() as conn:
        assert conn.scalar(text("SELECT conditions FROM visa_records")) != "Updated private note"
    assert client.patch(path, json={"status": "granted"}, headers=key()).status_code == 422
    granted = {"status": "granted", "issuedOn": "2026-01-01", "expiresOn": "2027-01-01"}
    assert client.patch(path, json=granted, headers=key()).status_code == 200
    agreement = post(client, "exchange-agreements", agreement_input(), 201)
    nomination = {"agreementId": agreement["id"], "learnerId": learner, "direction": "inbound", "term": "Autumn"}
    post(client, "exchange-enrolments", nomination, 409)
    path = API + f"exchange-agreements/{agreement['id']}"
    assert client.patch(path, json={"status": "expired"}, headers=key()).status_code == 409
    assert client.patch(path, json={"status": "active"}, headers=key()).status_code == 200
    post(client, "exchange-enrolments", {**nomination, "direction": "outbound"}, 409)
    row = post(client, "exchange-enrolments", nomination, 201)
    post(client, "exchange-enrolments", nomination, 409)
    with pytest.raises(IntegrityError), international_db.begin() as conn:
        conn.execute(
            text("""
                INSERT INTO exchange_enrolments
                SELECT 'duplicate', tenant_id, agreement_id, learner_id, direction, term,
                    status, created_at, updated_at
                FROM exchange_enrolments WHERE id = :id
            """),
            {"id": row["id"]},
        )
    for change in (
        "direction = 'both'",
        "term = ' '",
        "status = 'unknown'",
        "updated_at = created_at - interval '1 day'",
    ):
        with pytest.raises(IntegrityError), international_db.begin() as conn:
            conn.execute(text(f"UPDATE exchange_enrolments SET {change}"))  # noqa: S608
    post(client, f"exchange-enrolments/{row['id']}/status", {"status": "completed"}, 409)
    post(client, f"exchange-enrolments/{row['id']}/status", {"status": "accepted"}, 200)


def test_checklist_decision(client: TestClient, kc: FakeKeycloak, international_db: Engine) -> None:
    manager(client, kc)
    cipher: FieldCipher = cast(FastAPI, client.app).state.field_cipher
    assert client.portal is not None
    reasons = '["Travel requirements"]'
    sealed = client.portal.call(
        cipher.encrypt, key_name(TENANT_A, "tenant_data"), "mobility_checklists.reasons", reasons
    )
    wrong = client.portal.call(
        cipher.encrypt, key_name(TENANT_A, "field_health"), "mobility_checklists.reasons", reasons
    )
    with international_db.begin() as conn:
        learner = tenant_ids(conn, TENANT_A)["learner"]
        conn.execute(
            text("""
                INSERT INTO mobility_checklists
                    (id, tenant_id, learner_id, destination_country, items, reasons, decision, created_at)
                VALUES ('m69-checklist', :tenant, :learner, 'IN',
                    '[{"document":"Travel consent","why":"Required"}]'::jsonb,
                    :sealed, 'pending', now())
            """),
            {"tenant": TENANT_A, "learner": learner, "sealed": sealed},
        )
    rows = client.get(API + "mobility-checklists?decision=pending").json()["items"]
    assert rows[0]["aiGenerated"] is True
    assert rows[0]["reasons"] == ["Travel requirements"]
    for change in (
        "destination_country = 'invalid'",
        "items = '{}'::jsonb",
        "items = '[]'::jsonb",
        "reasons = ''",
        "reasons = 'plaintext'",
        "decision = 'unknown'",
        "decision = 'accepted'",
        "decided_at = now()",
    ):
        with pytest.raises(IntegrityError), international_db.begin() as conn:
            conn.execute(text(f"UPDATE mobility_checklists SET {change}"))  # noqa: S608
    headers = key()
    path = API + "mobility-checklists/m69-checklist/decide"
    body = {"decision": "accepted"}
    decision = client.post(path, json=body, headers=headers)
    assert decision.status_code == 200, decision.text
    assert decision.json()["reasons"] == ["Travel requirements"]
    with international_db.begin() as conn:
        stored = conn.scalar(text("SELECT reasons FROM mobility_checklists WHERE id = 'm69-checklist'"))
        assert stored == sealed and stored.startswith("v1:")
        conn.execute(
            text("UPDATE mobility_checklists SET reasons = :wrong WHERE id = 'm69-checklist'"), {"wrong": wrong}
        )
    assert client.get(API + "mobility-checklists?decision=accepted").json()["items"][0]["reasons"] is None
    replay = client.post(path, json=body, headers=headers)
    assert replay.status_code == 200
    result = replay.json()
    assert result["reasons"] is None
    assert result["decidedByStaffProfileId"]
    assert result["decidedAt"]
    post(client, "mobility-checklists/m69-checklist/decide", {"decision": "dismissed"}, 409)


def test_staff_profile_required(client: TestClient, kc: FakeKeycloak, international_db: Engine) -> None:
    manager(client, kc)
    with international_db.begin() as conn:
        learner = tenant_ids(conn, TENANT_A)["learner"]
        held = conn.scalar(
            text("""
                SELECT 1 FROM role_permissions WHERE tenant_id = 'ten-nb' AND role_id = 'role-nb-guardian'
                    AND permission_code = 'm69.international.manage'
            """)
        )
    sign_in(client, kc, **GUARDIAN)
    client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
    assert client.get(API + "international-profiles").status_code == 403
    with international_db.begin() as conn:
        grant_role_permission(conn, TENANT_A, "role-nb-guardian", "m69.international.manage")
    try:
        sign_in(client, kc, **GUARDIAN)
        client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
        post(client, "international-profiles", profile_input(learner), 403)
        assert client.get(API + "international-files/unknown/file").status_code == 403
    finally:
        if held is None:
            with international_db.begin() as conn:
                revoke_role_permission(conn, TENANT_A, "role-nb-guardian", "m69.international.manage")
