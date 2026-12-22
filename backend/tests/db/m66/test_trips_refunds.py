"""Wallet refunds of a cancelled trip: once per payment, all or nothing, own scope."""

from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from typing import Any, cast

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, text
from sqlalchemy.exc import ProgrammingError

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.db.m52 import key, manager, post
from tests.db.m60 import API, GUARDIAN, TEACHER, TENANT_A, grant_role_permission, revoke_role_permission, tenant_ids
from tests.db.m64 import activities_db as activities_db
from tests.db.m66 import trip_input, version_input
from tests.db.m66 import trips_db as trips_db
from tests.fake_keycloak import FakeKeycloak

LEARNER: dict[str, Any] = {
    "organization": ["ten-nb"],
    "email": "jordan.lee@northbridge.example.edu",
    "sub": "kc-jordan",
}
MAX = 9007199254740991
WALLETS = "wallet_id LIKE 'm66-wallet-%'"


class Cancelled:
    """A cancelled trip: learners 0 and 1 paid by wallet, 2 online, 3 was waived."""

    def __init__(self, client: TestClient, kc: FakeKeycloak, db: Engine) -> None:
        self.client, self.db = client, db
        manager(client, kc)
        with db.begin() as conn:
            ids = tenant_ids(conn, TENANT_A)
            profiles = conn.scalars(
                text("SELECT id FROM role_profiles WHERE tenant_id = 'ten-nb' AND kind = 'learner' ORDER BY id")
            ).all()
            others = [profile for profile in profiles if profile != ids["learner_rp"]][:3]
            self.profiles = [ids["learner_rp"], *others]
            for index, profile in enumerate(others, 1):
                conn.execute(
                    text("""
                        INSERT INTO learners (id, tenant_id, institution_id, person_id, role_profile_id,
                            learner_number, admission_date, status, retention_state)
                        SELECT :id, tenant_id, institution_id, person_id, id, :id, '2026-01-01', 'enrolled', 'active'
                        FROM role_profiles WHERE id = :profile
                    """),
                    {"id": f"m66-learner-{index}", "profile": profile},
                )
        self.learners = [ids["learner"], *(f"m66-learner-{index}" for index in (1, 2, 3))]
        trip = {**trip_input(ids), "learnerIds": self.learners}
        self.trip = str(post(client, "trips", {"trip": trip, "version": version_input()}, 201)["id"])
        with db.begin() as conn:
            for index in (0, 1):
                wallet = f"m66-wallet-{index}"
                conn.execute(
                    text("""
                        INSERT INTO wallets (id, tenant_id, holder_kind, holder_ref_id, currency, status, updated_at)
                        VALUES (:id, 'ten-nb', 'learner', :profile, 'INR', 'active', now())
                    """),
                    {"id": wallet, "profile": self.profiles[index]},
                )
                self.entry(conn, wallet, "open", "adjustment", 1000, 1000)
                self.entry(conn, wallet, "paid", "purchase", -100, 900)
            for index, method in enumerate(("wallet", "wallet", "online", "waived")):
                conn.execute(
                    text("""
                        INSERT INTO trip_payments (id, tenant_id, trip_id, learner_id, amount, currency, method,
                            wallet_entry_id, provider_reference, waived_by_staff_profile_id, at)
                        VALUES (:id, 'ten-nb', :trip, :learner, 100, 'INR', :method, :entry, :provider, :staff, now())
                    """),
                    {
                        "id": f"m66-payment-{index}",
                        "trip": self.trip,
                        "learner": self.learners[index],
                        "method": method,
                        "entry": f"m66-wallet-{index}-paid" if method == "wallet" else None,
                        "provider": "test-reference" if method == "online" else None,
                        "staff": ids["staff1"] if method == "waived" else None,
                    },
                )
        self.status("cancelled")

    @staticmethod
    def entry(conn: Any, wallet: str, name: str, kind: str, amount: int, balance: int) -> None:
        conn.execute(
            text("""
                INSERT INTO wallet_entries (id, tenant_id, wallet_id, kind, amount, currency, balance_after, at)
                VALUES (:id, 'ten-nb', :wallet, :kind, :amount, 'INR', :balance, now())
            """),
            {"id": f"{wallet}-{name}", "wallet": wallet, "kind": kind, "amount": amount, "balance": balance},
        )

    def status(self, value: str) -> None:
        with self.db.begin() as conn:
            conn.execute(text("UPDATE trips SET status = :status WHERE id = :id"), {"status": value, "id": self.trip})

    def balances(self) -> list[int]:
        with self.db.connect() as conn:
            return list(
                conn.scalars(
                    text(
                        f"SELECT sum(amount)::bigint FROM wallet_entries WHERE {WALLETS} "  # noqa: S608
                        "GROUP BY wallet_id ORDER BY wallet_id"
                    )
                )
            )

    def refunds(self) -> int:
        with self.db.connect() as conn:
            return int(conn.execute(text("SELECT count(*) FROM trip_refunds")).scalar_one())

    def run(self, expected: int = 200) -> dict[str, Any]:
        return cast(dict[str, Any], post(self.client, f"trips/{self.trip}/refunds", {}, expected))


@pytest.fixture
def cancelled(client: TestClient, kc: FakeKeycloak, trips_db: Engine) -> Iterator[Cancelled]:
    try:
        yield Cancelled(client, kc, trips_db)
    finally:
        with trips_db.begin() as conn:
            for table, rows in (("trip_refunds", "true"), ("trip_payments", "true"), ("wallet_entries", WALLETS)):
                conn.execute(text(f"ALTER TABLE {table} DISABLE TRIGGER {table}_append_only"))
                conn.execute(text(f"DELETE FROM {table} WHERE {rows}"))  # noqa: S608
                conn.execute(text(f"ALTER TABLE {table} ENABLE TRIGGER {table}_append_only"))
            conn.execute(text("DELETE FROM wallets WHERE id LIKE 'm66-wallet-%'"))
            conn.execute(text("DELETE FROM trip_learners WHERE learner_id LIKE 'm66-learner-%'"))
            conn.execute(text("DELETE FROM learners WHERE id LIKE 'm66-learner-%'"))


def test_refunds_each_wallet_payment_once(cancelled: Cancelled) -> None:
    first = cancelled.run()
    assert (first["tripId"], first["otherPaymentCount"]) == (cancelled.trip, 1)
    assert {(row["tripPaymentId"], row["learnerId"], row["amount"]) for row in first["refunds"]} == {
        (f"m66-payment-{index}", cancelled.learners[index], 100) for index in (0, 1)
    }
    assert cancelled.balances() == [1000, 1000]
    assert cancelled.run() == first
    assert (cancelled.balances(), cancelled.refunds()) == ([1000, 1000], 2)
    ids = [row["id"] for row in first["refunds"]]
    with cancelled.db.connect() as conn:
        entries = conn.execute(
            text("SELECT id, kind, source_module FROM wallet_entries WHERE source_ref_id = ANY(:ids)"), {"ids": ids}
        ).all()
        audits = conn.execute(
            text("SELECT target_type, action, changes::text FROM audit_events WHERE target_id = ANY(:ids)"),
            {"ids": ids},
        ).all()
        assert conn.scalar(text("SELECT sum(amount) FROM trip_payments")) == 400
    assert {tuple(row) for row in entries} == {(row["walletEntryId"], "refund", "M66") for row in first["refunds"]}
    assert [tuple(row[:2]) for row in audits] == [("tripRefund", "m66.trips.manage")] * 2
    assert not any("100" in row[2] or learner in row[2] for row in audits for learner in cancelled.learners)
    listed = cancelled.client.get(API + "trip-refunds", params={"tripId": cancelled.trip}).json()
    assert listed["items"] == first["refunds"]


def test_concurrent_runs_refund_once(cancelled: Cancelled) -> None:
    start = Barrier(2)

    def run(_: int) -> dict[str, Any]:
        start.wait(timeout=10)
        return cancelled.run()

    with ThreadPoolExecutor(2) as pool:
        one, two = pool.map(run, range(2))
    assert one == two
    assert (cancelled.balances(), cancelled.refunds()) == ([1000, 1000], 2)


def test_only_a_cancelled_trip(cancelled: Cancelled) -> None:
    cancelled.status("confirmed")
    cancelled.run(409)
    assert (cancelled.balances(), cancelled.refunds()) == ([900, 900], 0)
    post(cancelled.client, "trips/missing/refunds", {}, 404)
    assert cancelled.client.post(f"{API}trips/{cancelled.trip}/refunds").status_code == 422
    with cancelled.db.begin() as conn:
        conn.execute(
            text("""
                INSERT INTO trips SELECT (jsonb_populate_record(t, jsonb_build_object('id', 'm66-foreign',
                    'tenant_id', 'ten-rv', 'status', 'cancelled',
                    'campus_id', (SELECT id FROM campuses WHERE tenant_id = 'ten-rv' ORDER BY id LIMIT 1),
                    'leader_staff_profile_id', (SELECT id FROM role_profiles WHERE tenant_id = 'ten-rv'
                        AND kind = 'staff' ORDER BY id LIMIT 1)))).*
                FROM trips t WHERE id = :trip
            """),
            {"trip": cancelled.trip},
        )
    post(cancelled.client, "trips/m66-foreign/refunds", {}, 404)


def test_frozen_wallet_and_full_rollback(cancelled: Cancelled) -> None:
    with cancelled.db.begin() as conn:
        conn.execute(text("UPDATE wallets SET status = 'frozen' WHERE id = 'm66-wallet-0'"))
        # The second wallet has no room for the credit, so its posting fails after the first one.
        cancelled.entry(conn, "m66-wallet-1", "full", "adjustment", MAX - 950, MAX - 50)
    cancelled.run(409)
    assert (cancelled.balances(), cancelled.refunds()) == ([900, MAX - 50], 0)
    with cancelled.db.begin() as conn:
        cancelled.entry(conn, "m66-wallet-1", "room", "adjustment", 950 - MAX, 900)
    cancelled.run()
    assert cancelled.balances() == [1000, 1000]


def test_no_payment_for_a_cancelled_trip(cancelled: Cancelled) -> None:
    with cancelled.db.begin() as conn:
        for change in ("DISABLE", "ENABLE"):
            conn.execute(text(f"ALTER TABLE trip_payments {change} TRIGGER trip_payments_append_only"))
            if change == "DISABLE":
                conn.execute(text("DELETE FROM trip_payments WHERE id = 'm66-payment-3'"))
    body = {
        "tripId": cancelled.trip,
        "learnerId": cancelled.learners[3],
        "method": "waived",
        "providerReference": None,
    }
    post(cancelled.client, "trip-payments", body, 409)
    cancelled.status("confirmed")
    post(cancelled.client, "trip-payments", body, 201)


def test_families_read_only_their_own(cancelled: Cancelled, kc: FakeKeycloak) -> None:
    cancelled.run()
    client = cancelled.client
    path = f"{API}trips/{cancelled.trip}/refunds"
    with cancelled.db.begin() as conn:
        guardian = conn.scalar(text("SELECT person_id FROM users WHERE email = :email"), {"email": GUARDIAN["email"]})
        conn.execute(
            text("""
                INSERT INTO guardian_relationships (id, tenant_id, guardian_person_id, learner_person_id, kind,
                    parental_responsibility, lives_with_learner, contact_priority, pickup_right, effective_from)
                SELECT 'm64-test-relationship', tenant_id, :guardian, person_id, 'parent', true, true, 1,
                    'not_allowed', '2000-01-01'
                FROM role_profiles WHERE id = :profile
            """),
            {"guardian": guardian, "profile": cancelled.profiles[0]},
        )
        leader = conn.execute(
            text("""
                UPDATE trips SET leader_staff_profile_id = (SELECT p.id FROM role_profiles p
                    JOIN users u ON u.person_id = p.person_id
                    WHERE p.tenant_id = 'ten-nb' AND p.kind = 'staff' AND u.email = :email LIMIT 1)
                WHERE id = :trip
            """),
            {"email": TEACHER["email"], "trip": cancelled.trip},
        )
        assert leader.rowcount == 1
        roles = ("role-nb-guardian", "role-nb-teacher")
        held = {
            role
            for role in roles
            if conn.scalar(
                text("""
                    SELECT 1 FROM role_permissions WHERE tenant_id = 'ten-nb' AND role_id = :role
                        AND permission_code = 'm66.trips.read'
                """),
                {"role": role},
            )
        }
        for role in roles:
            grant_role_permission(conn, TENANT_A, role, "m66.trips.read")
    try:
        for user, seen in ((GUARDIAN, [cancelled.learners[0]]), (TEACHER, [])):
            sign_in(client, kc, **user)
            client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
            assert client.post(path, json={}, headers=key()).status_code == 403
            response = client.get(API + "trip-refunds")
            assert response.status_code == 200, response.text
            assert [row["learnerId"] for row in response.json()["items"]] == seen
        sign_in(client, kc, **LEARNER)
        client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
        assert client.post(path, json={}, headers=key()).status_code == 403
    finally:
        with cancelled.db.begin() as conn:
            for role in set(roles) - held:
                revoke_role_permission(conn, TENANT_A, role, "m66.trips.read")


def test_append_only_and_tenant_scope(cancelled: Cancelled, test_db: DbUrls) -> None:
    cancelled.run()
    app = create_engine(test_db.app_url)
    try:
        for engine in (app, cancelled.db):
            for statement in (
                "UPDATE trip_refunds SET amount = 1",
                "DELETE FROM trip_refunds",
                "TRUNCATE trip_refunds",
            ):
                with pytest.raises(ProgrammingError), engine.begin() as conn:
                    conn.execute(text("SELECT set_config('app.tenant_id', 'ten-nb', true)"))
                    conn.execute(text(statement))
        for tenant, expected in (("ten-nb", 2), ("ten-rv", 0)):
            with app.begin() as conn:
                conn.execute(text("SELECT set_config('app.tenant_id', :tenant, true)"), {"tenant": tenant})
                assert conn.scalar(text("SELECT count(*) FROM trip_refunds")) == expected
    finally:
        app.dispose()
