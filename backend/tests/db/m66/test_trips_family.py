"""M66 offline roll call and manager waiver."""

from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from sqlalchemy.exc import DBAPIError

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from tests.db.auth_fixtures import sign_in
from tests.db.m52 import key, manager, post
from tests.db.m60 import API, GUARDIAN, TENANT_A, grant_role_permission, revoke_role_permission, tenant_ids
from tests.db.m64 import activities_db as activities_db
from tests.db.m66 import minor_participant as minor_participant
from tests.db.m66 import trip_input, version_input
from tests.db.m66 import trips_db as trips_db
from tests.fake_keycloak import FakeKeycloak


def test_roll_and_waive(client: TestClient, kc: FakeKeycloak, trips_db: Engine) -> None:
    manager(client, kc)
    with trips_db.begin() as conn:
        ids = tenant_ids(conn, TENANT_A)
    trip = post(client, "trips", {"trip": trip_input(ids), "version": version_input()}, 201)
    pay = {"tripId": trip["id"], "learnerId": ids["learner"], "method": "waived", "providerReference": None}
    payment = post(client, "trip-payments", pay, 201)
    assert payment["amount"] == 100
    post(client, "trip-payments", pay, 409)
    free = post(client, "trips", {"trip": trip_input(ids), "version": {**version_input(), "costPerLearner": 0}}, 201)
    post(client, "trip-payments", {**pay, "tripId": free["id"]}, 409)
    roll = {
        "tripId": trip["id"],
        "point": "Departure",
        "takenAt": "2026-12-20T07:00:00Z",
        "marks": [{"learnerId": ids["learner"], "status": "present"}],
        "clientId": str(uuid4()),
        "deviceId": "device-one",
    }
    assert client.post(API + "trip-roll-calls", json=roll).status_code == 409
    with trips_db.begin() as conn:
        conn.execute(text("UPDATE trips SET status = 'running' WHERE id = :id"), {"id": trip["id"]})
    response = client.post(API + "trip-roll-calls", json=roll)
    assert response.status_code == 201, response.text
    replay = client.post(API + "trip-roll-calls", json=roll)
    assert replay.status_code == 200
    assert replay.json() == response.json()
    assert client.post(API + "trip-roll-calls", json={**roll, "deviceId": "device-two"}).status_code == 409
    assert (
        client.post(
            API + "trip-roll-calls",
            json={**roll, "clientId": str(uuid4()), "marks": [{"learnerId": "other", "status": "present"}]},
        ).status_code
        == 409
    )
    simultaneous = {**roll, "clientId": str(uuid4())}
    with ThreadPoolExecutor(max_workers=2) as pool:
        first = pool.submit(client.post, API + "trip-roll-calls", json=simultaneous)
        second = pool.submit(client.post, API + "trip-roll-calls", json=simultaneous)
        responses = [first.result(), second.result()]
    assert sorted(response.status_code for response in responses) == [200, 201]
    assert responses[0].json() == responses[1].json()
    with trips_db.begin() as conn:
        assert (
            conn.scalar(
                text("SELECT count(*) FROM trip_roll_calls WHERE client_id = :id"), {"id": simultaneous["clientId"]}
            )
            == 1
        )
    for statement in (
        "UPDATE trip_payments SET amount = 1",
        "DELETE FROM trip_payments",
        "TRUNCATE trip_payments, trip_refunds",
        "UPDATE trip_roll_calls SET point = 'Updated'",
        "DELETE FROM trip_roll_calls",
        "UPDATE trip_roll_call_marks SET status = 'missing'",
        "DELETE FROM trip_roll_call_marks",
        "TRUNCATE trip_roll_call_marks",
        "TRUNCATE trip_roll_calls, trip_roll_call_marks",
    ):
        with pytest.raises(DBAPIError, match="append-only"), trips_db.begin() as conn:
            conn.execute(text(statement))


@pytest.mark.usefixtures("minor_participant")
def test_guardian_consent_and_wallet(client: TestClient, kc: FakeKeycloak, trips_db: Engine) -> None:
    manager(client, kc)
    role = "role-nb-guardian"
    permissions = {"m66.trips.read", "m66.consent.give"}
    with trips_db.begin() as conn:
        ids = tenant_ids(conn, TENANT_A)
        guardian = conn.scalar(text("SELECT person_id FROM users WHERE email = :email"), {"email": GUARDIAN["email"]})
        conn.execute(
            text("""
                INSERT INTO guardian_relationships
                    (id, tenant_id, guardian_person_id, learner_person_id, kind, parental_responsibility,
                     lives_with_learner, contact_priority, pickup_right, effective_from)
                SELECT 'm64-test-relationship', tenant_id, :guardian, person_id, 'parent', true,
                    true, 1, 'not_allowed', '2000-01-01'
                FROM role_profiles WHERE id = :profile
            """),
            {"guardian": guardian, "profile": ids["learner_rp"]},
        )
        conn.execute(
            text("""
                INSERT INTO wallets (id, tenant_id, holder_kind, holder_ref_id, currency, status, updated_at)
                VALUES ('m64-wallet', 'ten-nb', 'learner', :profile, 'INR', 'active', now())
            """),
            {"profile": ids["learner_rp"]},
        )
        conn.execute(
            text("""
                INSERT INTO wallet_entries (id, tenant_id, wallet_id, kind, amount, currency, balance_after, at)
                VALUES ('m66-opening', 'ten-nb', 'm64-wallet', 'top_up', 1000, 'INR', 1000, now())
            """)
        )
        held = set(
            conn.scalars(
                text("""
                    SELECT permission_code FROM role_permissions
                    WHERE tenant_id = 'ten-nb' AND role_id = 'role-nb-guardian'
                """)
            )
        )
        for permission in permissions:
            grant_role_permission(conn, TENANT_A, role, permission)
    try:
        trip = post(client, "trips", {"trip": trip_input(ids), "version": version_input()}, 201)
        sign_in(client, kc, **GUARDIAN)
        client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
        consent = {
            "tripId": trip["id"],
            "learnerId": ids["learner"],
            "guardianPersonId": None,
            "decision": "given",
            "medicalNoteShared": False,
            "signatureMethod": "portal_click",
            "paperFileId": None,
        }
        assert client.get(API + "trips").json()["total"] == 0
        post(client, "trip-consents", consent, 404)
        with trips_db.begin() as conn:
            conn.execute(text("UPDATE trips SET status = 'open_for_consent' WHERE id = :id"), {"id": trip["id"]})
        assert client.get(API + "trips").json()["total"] == 1
        assert client.get(API + f"risk-assessments?tripId={trip['id']}").status_code == 404
        assert client.get(API + "trip-ai-drafts").status_code == 403
        post(client, "trip-consents", {**consent, "decision": "withdrawn"}, 409)
        post(client, "trip-consents", {**consent, "learnerId": "unknown"}, 404)
        headers = key()
        response = client.post(API + "trip-consents", json=consent, headers=headers)
        assert response.status_code == 201, response.text
        given = response.json()
        assert given["tripVersion"] == 1
        assert client.post(API + "trip-consents", json=consent, headers=headers).json() == given
        assert client.get(API + "trip-consents").json()["total"] == 1
        pay = {"tripId": trip["id"], "learnerId": ids["learner"], "method": "wallet", "providerReference": None}
        paid = post(client, "trip-payments", pay, 201)
        assert paid["walletEntryId"]
        with trips_db.begin() as conn:
            assert conn.scalar(text("SELECT sum(amount) FROM wallet_entries WHERE wallet_id = 'm64-wallet'")) == 900
        post(client, "trip-payments", pay, 409)
        manager(client, kc)
        post(client, f"trips/{trip['id']}/versions", {**version_input(), "changeSummary": "New plan"}, 201)
        online_trip = post(client, "trips", {"trip": trip_input(ids), "version": version_input()}, 201)
        with trips_db.begin() as conn:
            conn.execute(
                text("UPDATE trips SET status = 'open_for_consent' WHERE id = :id"),
                {"id": online_trip["id"]},
            )
        sign_in(client, kc, **GUARDIAN)
        client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
        post(client, "trip-consents", {**consent, "decision": "withdrawn"}, 409)
        online = {**pay, "tripId": online_trip["id"], "method": "online", "providerReference": "provider-test"}
        paid_online = post(client, "trip-payments", online, 201)
        assert paid_online["providerReference"] == "provider-test"
        with trips_db.begin() as conn:
            conn.execute(text("DELETE FROM guardian_relationships WHERE id = 'm64-test-relationship'"))
        assert client.post(API + "trip-consents", json=consent, headers=headers).status_code == 404
    finally:
        with trips_db.begin() as conn:
            for permission in permissions - held:
                revoke_role_permission(conn, TENANT_A, role, permission)
