"""M53 catalogue writes and transitions."""

from typing import cast

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from sqlalchemy.exc import IntegrityError

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.vault import key_name
from tests.db.m52 import key, manager, post
from tests.db.m53 import hostel_db as hostel_db
from tests.db.m60 import API, MANAGER, TENANT_A, tenant_ids
from tests.fake_keycloak import FakeKeycloak


def test_catalogue(client: TestClient, kc: FakeKeycloak, hostel_db: Engine) -> None:
    manager(client, kc)
    with hostel_db.begin() as conn:
        ids = tenant_ids(conn, TENANT_A)
    block = {
        "campusId": ids["campus"],
        "name": "Annex",
        "gender": "mixed",
        "wardenStaffProfileIds": [ids["staff1"]],
        "active": True,
    }
    assert client.post(API + "hostel-blocks", json=block).status_code == 422
    headers = key()
    response = client.post(API + "hostel-blocks", json=block, headers=headers)
    assert response.status_code == 201, response.text
    created = response.json()
    assert client.post(API + "hostel-blocks", json=block, headers=headers).json() == created
    block_id = created["id"]
    post(client, "hostel-blocks", {**block, "wardenStaffProfileIds": [ids["staff1"]] * 2}, 422)
    post(client, "hostel-blocks", {**block, "wardenStaffProfileIds": [ids["learner_rp"]]}, 404)
    response = client.patch(API + f"hostel-blocks/{block_id}", json={**block, "name": "Annex 2"}, headers=key())
    assert response.status_code == 200, response.text
    room = {"blockId": block_id, "number": "B1", "floor": 1, "beds": 3, "accessible": False, "active": True}
    room_id = post(client, "hostel-rooms", room, 201)["id"]
    post(client, "hostel-rooms", room, 409)
    post(client, "hostel-rooms", {**room, "blockId": "block-ten-rv"}, 404)
    patch = client.patch(API + f"hostel-rooms/{room_id}", json={**room, "number": "B2"}, headers=key())
    assert patch.status_code == 200, patch.text
    allocation = {
        "roomId": room_id,
        "bedNumber": 3,
        "learnerId": ids["learner"],
        "fromDate": "2000-01-01",
        "toDate": None,
    }
    post(client, "bed-allocations", {**allocation, "bedNumber": 4}, 422)
    allocated = post(client, "bed-allocations", allocation, 201)
    post(client, "bed-allocations", allocation, 409)
    for sql in (
        "UPDATE bed_allocations SET ended_reason = 'Invalid'",
        "UPDATE bed_allocations SET bed_number = 0",
        "UPDATE bed_allocations SET to_date = from_date - 1",
        "UPDATE bed_allocations SET status = 'invalid'",
        "UPDATE bed_allocations SET status = 'ended', ended_reason = ' '",
    ):
        with pytest.raises(IntegrityError), hostel_db.begin() as conn:
            conn.execute(text(sql))
    assert client.patch(API + f"hostel-rooms/{room_id}", json={**room, "beds": 2}, headers=key()).status_code == 409
    mess = {
        "blockId": block_id,
        "learnerId": ids["learner"],
        "services": ["lunch"],
        "dietTags": [],
        "fromDate": "2026-01-01",
        "toDate": "2027-01-01",
    }
    subscription = post(client, "mess-subscriptions", mess, 201)
    for sql in (
        "UPDATE mess_subscriptions SET services = ARRAY['lunch','lunch']",
        "UPDATE mess_subscriptions SET diet_tags = ARRAY['invalid']",
        "UPDATE mess_subscriptions SET to_date = from_date - 1",
    ):
        with pytest.raises(IntegrityError), hostel_db.begin() as conn:
            conn.execute(text(sql))
    response = client.patch(
        API + f"mess-subscriptions/{subscription['id']}",
        json={**mess, "services": ["breakfast", "lunch"]},
        headers=key(),
    )
    assert response.status_code == 200, response.text
    assert allocated["endedReason"] is None
    endpoint = API + f"bed-allocations/{allocated['id']}/end"
    reason = {"endedReason": "Term complete"}
    headers = key()
    ended = client.post(endpoint, json=reason, headers=headers)
    assert ended.status_code == 200, ended.text
    assert ended.json()["endedReason"] == reason["endedReason"]
    assert client.post(endpoint, json=reason, headers=headers).json() == ended.json()
    query = API + "bed-allocations?status=ended"
    assert client.get(query).json()["items"][0]["endedReason"] == reason["endedReason"]
    with hostel_db.begin() as conn:
        sealed = conn.scalar(text("SELECT ended_reason FROM bed_allocations WHERE id = :id"), {"id": allocated["id"]})
        assert sealed and sealed.startswith("v1:") and sealed != reason["endedReason"]
    with pytest.raises(IntegrityError), hostel_db.begin() as conn:
        conn.execute(
            text("UPDATE bed_allocations SET ended_reason = 'plaintext' WHERE id = :id"), {"id": allocated["id"]}
        )
    cipher: FieldCipher = cast(FastAPI, client.app).state.field_cipher
    assert client.portal is not None
    wrong_key = client.portal.call(
        cipher.encrypt, key_name(TENANT_A, "field_health"), "bed_allocations.ended_reason", reason["endedReason"]
    )
    with hostel_db.begin() as conn:
        conn.execute(
            text("UPDATE bed_allocations SET ended_reason = :reason WHERE id = :id"),
            {"reason": wrong_key, "id": allocated["id"]},
        )
    assert client.get(query).json()["items"][0]["endedReason"] is None
    assert client.post(endpoint, json=reason, headers=headers).json()["endedReason"] is None
    post(client, f"bed-allocations/{allocated['id']}/end", {}, 409)
    post(client, "mess-subscriptions", mess, 409)
    post(client, "allocation-suggestions/block-ten-nb/decide", {"decision": "accepted"}, 200)
    post(client, "allocation-suggestions/block-ten-nb/decide", {"decision": "edited"}, 409)
    with hostel_db.begin() as conn:
        staff = list(
            conn.scalars(
                text("""
            UPDATE role_profiles SET status = 'inactive' WHERE tenant_id = 'ten-nb' AND kind = 'staff'
                AND status = 'active' AND person_id = (SELECT person_id FROM users WHERE email = :email)
            RETURNING id
        """),
                {"email": MANAGER["email"]},
            )
        )
    try:
        assert staff
        post(client, "hostel-blocks", block, 403)
    finally:
        with hostel_db.begin() as conn:
            for staff_id in staff:
                conn.execute(text("UPDATE role_profiles SET status = 'active' WHERE id = :id"), {"id": staff_id})
