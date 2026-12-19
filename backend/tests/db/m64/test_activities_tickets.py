"""M64 ticket capacity and offline check-in."""

from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text
from sqlalchemy.exc import IntegrityError

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from tests.db.auth_fixtures import sign_in
from tests.db.m52 import key, manager, post
from tests.db.m60 import API, GUARDIAN, TENANT_A, grant_role_permission, revoke_role_permission, tenant_ids
from tests.db.m64 import activities_db as activities_db
from tests.db.m64 import event_input
from tests.fake_keycloak import FakeKeycloak


def test_tickets(client: TestClient, kc: FakeKeycloak, activities_db: Engine) -> None:
    manager(client, kc)
    event = post(client, "campus-events", event_input(), 201)
    registration = {
        "eventId": event["id"],
        "attendeeKind": "guest",
        "attendeeRefId": None,
        "guestName": "Guest One",
        "ticketCount": 1,
        "payment": "free",
        "providerReference": None,
    }
    post(client, "event-registrations", registration, 409)
    assert (
        client.patch(API + f"campus-events/{event['id']}", json={"status": "published"}, headers=key()).status_code
        == 200
    )
    first = post(client, "event-registrations", registration, 201)
    assert first["status"] == "registered"
    for change in (
        "attendee_kind = 'invalid'",
        "attendee_ref_id = 'profile'",
        "guest_name = NULL",
        "guest_name = ' '",
        "status = 'invalid'",
        "ticket_count = 0",
        "payment = 'wallet'",
        "payment = 'online'",
        "provider_reference = 'provider'",
        "status = 'attended'",
        "checked_in_at = now()",
        "updated_at = created_at - interval '1 day'",
    ):
        with pytest.raises(IntegrityError), activities_db.begin() as conn:
            conn.execute(
                text(f"UPDATE event_registrations SET {change} WHERE id = :id"),  # noqa: S608
                {"id": first["id"]},
            )
    post(client, "event-registrations", registration, 409)
    second = post(client, "event-registrations", {**registration, "guestName": "Guest Two"}, 201)
    assert second["status"] == "waitlisted"
    post(client, f"event-registrations/{first['id']}/cancel", {}, 200)
    body = {"at": datetime.now(UTC).isoformat().replace("+00:00", "Z"), "clientId": str(uuid4()), "deviceId": "door"}
    path = API + f"event-registrations/{second['id']}/check-in"
    future = (datetime.now(UTC) + timedelta(minutes=10)).isoformat().replace("+00:00", "Z")
    assert client.post(path, json={**body, "at": future}).status_code == 409
    response = client.post(path, json=body)
    assert response.status_code == 200, response.text
    assert response.json()["status"] == "attended"
    assert client.post(path, json=body).json() == response.json()
    assert client.post(path, json={**body, "clientId": str(uuid4())}).status_code == 409


def test_paid_and_guardian(client: TestClient, kc: FakeKeycloak, activities_db: Engine) -> None:
    manager(client, kc)
    role = "role-nb-guardian"
    permissions = ("m64.events.read", "m64.registration.create")
    with activities_db.begin() as conn:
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
                VALUES ('m64-opening', 'ten-nb', 'm64-wallet', 'top_up', 1000, 'INR', 1000, now())
            """)
        )
        held = set(
            conn.scalars(
                text("""
                    SELECT permission_code FROM role_permissions WHERE tenant_id = 'ten-nb'
                    AND role_id = 'role-nb-guardian'
                """)
            )
        )
        for permission in permissions:
            grant_role_permission(conn, TENANT_A, role, permission)
    try:
        event = post(
            client, "campus-events", {**event_input(), "ticketPrice": 100, "currency": "INR", "capacity": 2}, 201
        )
        path = API + f"campus-events/{event['id']}"
        assert client.patch(path, json={"status": "published"}, headers=key()).status_code == 200
        sign_in(client, kc, **GUARDIAN)
        client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
        registration = {
            "eventId": event["id"],
            "attendeeKind": "learner",
            "attendeeRefId": ids["learner_rp"],
            "guestName": None,
            "ticketCount": 2,
            "payment": "wallet",
            "providerReference": None,
        }
        post(client, "event-registrations", {**registration, "attendeeRefId": "missing"}, 404)
        headers = key()
        purchase = client.post(API + "event-registrations", json=registration, headers=headers)
        assert purchase.status_code == 201, purchase.text
        wallet = purchase.json()
        assert client.post(API + "event-registrations", json=registration, headers=headers).json() == wallet
        assert wallet["walletEntryId"]
        with activities_db.begin() as conn:
            assert conn.scalar(text("SELECT sum(amount) FROM wallet_entries WHERE wallet_id = 'm64-wallet'")) == 800
        online = {
            **registration,
            "attendeeKind": "guardian",
            "attendeeRefId": guardian,
            "ticketCount": 1,
            "payment": "online",
            "providerReference": "provider-test",
        }
        post(client, "event-registrations", online, 409)
        post(client, "event-registrations", {**online, "payment": "wallet", "providerReference": None}, 422)
        manager(client, kc)
        assert client.patch(path, json={"capacity": 1}, headers=key()).status_code == 409
        assert client.patch(path, json={"ticketPrice": 200}, headers=key()).status_code == 409
        sign_in(client, kc, **GUARDIAN)
        client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
        post(client, f"event-registrations/{wallet['id']}/cancel", {}, 200)
        with activities_db.begin() as conn:
            assert conn.scalar(text("SELECT sum(amount) FROM wallet_entries WHERE wallet_id = 'm64-wallet'")) == 1000
        paid = post(client, "event-registrations", online, 201)
        assert paid["providerReference"] is None
        post(
            client,
            "event-registrations",
            {**online, "attendeeKind": "guest", "attendeeRefId": None, "guestName": "Guest"},
            404,
        )
        rows = client.get(API + "event-registrations").json()["items"]
        assert {row["id"] for row in rows} == {wallet["id"], paid["id"]}
        assert all(row["providerReference"] is None for row in rows)
        assert client.post(API + f"event-registrations/{paid['id']}/check-in", json={}).status_code == 403
        post(client, "campus-events", event_input(), 403)
        with activities_db.begin() as conn:
            conn.execute(text("DELETE FROM guardian_relationships WHERE id = 'm64-test-relationship'"))
        assert client.post(API + "event-registrations", json=registration, headers=headers).status_code == 404
        manager(client, kc)
        rows = client.get(API + "event-registrations").json()["items"]
        assert next(row for row in rows if row["id"] == paid["id"])["providerReference"] == "provider-test"
    finally:
        with activities_db.begin() as conn:
            for permission in set(permissions) - held:
                revoke_role_permission(conn, TENANT_A, role, permission)
