"""Wallet read and database invariants."""

from collections.abc import Iterator
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, text
from sqlalchemy.exc import IntegrityError, ProgrammingError

from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.db.m60 import (
    API,
    GUARDIAN,
    MANAGER,
    TEACHER,
    TENANT_A,
    TENANT_B,
    grant_role_permission,
    revoke_role_permission,
    tenant_ids,
)
from tests.fake_keycloak import FakeKeycloak


@pytest.fixture
def wallet_db(test_db: DbUrls) -> Iterator[Engine]:
    engine = create_engine(test_db.owner_url)
    with engine.begin() as conn:
        conn.execute(text("UPDATE tenants SET region = 'in' WHERE id = 'ten-nb'"))
        for tenant in (TENANT_A, TENANT_B):
            ids = tenant_ids(conn, tenant)
            for kind, profile in (("learner", ids["learner_rp"]), ("staff", ids["staff1"])):
                row_id = f"m56-{tenant}-{kind}"
                conn.execute(
                    text("""
                        INSERT INTO wallets(id, tenant_id, holder_kind, holder_ref_id, currency, status, updated_at)
                        VALUES (:id, :tenant, :kind, :profile, 'INR', 'active', now())
                    """),
                    {"id": row_id, "tenant": tenant, "kind": kind, "profile": profile},
                )
                conn.execute(
                    text("""
                        INSERT INTO campus_cards(id, tenant_id, holder_kind, holder_ref_id, card_number_last4,
                            form, status, issued_on, created_at, updated_at)
                        VALUES (:id, :tenant, :kind, :profile, '1234', 'physical', 'active', current_date, now(), now())
                    """),
                    {"id": row_id, "tenant": tenant, "kind": kind, "profile": profile},
                )
    try:
        yield engine
    finally:
        with engine.begin() as conn:
            for table in ("access_taps", "wallet_entries"):
                conn.execute(text(f"ALTER TABLE {table} DISABLE TRIGGER {table}_append_only"))
            for table in ("access_taps", "top_ups", "spending_limits", "wallet_entries", "wallets", "campus_cards"):
                conn.execute(text(f"DELETE FROM {table}"))  # noqa: S608
            for table in ("access_taps", "wallet_entries"):
                conn.execute(text(f"ALTER TABLE {table} ENABLE TRIGGER {table}_append_only"))
            conn.execute(text("DELETE FROM learners WHERE id LIKE 'm60-lrn-%'"))
            conn.execute(text("UPDATE tenants SET region = 'us' WHERE id = 'ten-nb'"))
        engine.dispose()


def test_reads(client: TestClient, kc: FakeKeycloak, wallet_db: Engine) -> None:
    sign_in(client, kc, **MANAGER)
    for path in ("wallets", "campus-cards"):
        response = client.get(API + path)
        assert response.status_code == 200, response.text
        assert response.json()["total"] == 2
        assert client.get(API + path + "?holderKind=staff").json()["total"] == 1
        assert client.get(API + path + "?status=active").json()["total"] == 2
        assert client.get(API + path + "?holderKind=unknown").status_code == 422
        assert client.get(API + path + "?status=unknown").status_code == 422
    bare = API + "wallets?withoutCard=true"
    assert client.get(bare).json()["total"] == 0  # both holders have a card in use
    with wallet_db.begin() as conn:
        conn.execute(text("UPDATE campus_cards SET status = 'lost' WHERE id = 'm56-ten-nb-staff'"))
    assert [row["id"] for row in client.get(bare).json()["items"]] == ["m56-ten-nb-staff"]
    assert client.get(API + "wallets?withoutCard=maybe").status_code == 422
    named = client.get(API + "campus-cards?ids=m56-ten-nb-staff,m56-ten-rv-staff").json()["items"]
    assert [row["id"] for row in named] == ["m56-ten-nb-staff"]  # never another institution's
    wallet = API + "wallets/m56-ten-nb-learner"
    assert client.get(wallet).json()["balance"] == 0
    for path in ("entries", "top-ups"):
        assert client.get(wallet + "/" + path).json()["total"] == 0
    assert client.get(wallet + "/entries?kind=unknown").status_code == 422
    assert client.get(wallet + "/top-ups?status=unknown").status_code == 422
    assert client.get(wallet + "/spending-limit").status_code == 404
    assert client.get(API + "wallets/m56-ten-rv-learner").status_code == 404
    assert client.get(API + "access-taps?cardId=m56-ten-rv-learner").status_code == 404
    assert client.get(API + "access-taps").json()["total"] == 0
    sign_in(client, kc, **TEACHER)
    assert client.get(API + "access-taps").status_code == 403
    assert client.get(API + "wallets").status_code == 403


def test_card_search(client: TestClient, kc: FakeKeycloak, wallet_db: Engine) -> None:
    with wallet_db.begin() as conn:
        last4 = conn.scalar(text("SELECT card_number_last4 FROM campus_cards WHERE id = 'm56-ten-nb-learner'"))
        wanted = "SELECT id FROM campus_cards WHERE tenant_id = 'ten-nb' AND card_number_last4 = :d"
        expected = set(conn.scalars(text(wanted), {"d": last4}))
    sign_in(client, kc, **MANAGER)
    path = API + "campus-cards/search"
    assert client.post(path, json={"cardNumberLast4": last4}).status_code == 403  # no CSRF token
    client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
    answer = client.post(path, json={"cardNumberLast4": last4})
    assert answer.status_code == 200, answer.text
    assert {row["id"] for row in answer.json()["items"]} == expected  # never one of the other tenant
    lost = client.post(path, json={"cardNumberLast4": last4, "status": "expired"})
    assert lost.status_code == 200 and lost.json()["items"] == []
    for body in ({}, {"cardNumberLast4": "12"}, {"cardNumberLast4": "١٢٣٤"}, {"cardNumberLast4": last4, "x": 1}):
        assert client.post(path, json=body).status_code == 400, body


def test_wallet_search(client: TestClient, kc: FakeKeycloak, wallet_db: Engine) -> None:
    mine = {"m56-ten-nb-learner", "m56-ten-nb-staff"}
    with wallet_db.begin() as conn:
        conn.execute(text("UPDATE campus_cards SET card_number_last4 = '9731' WHERE id LIKE 'm56-%'"))
    sign_in(client, kc, **MANAGER)
    path = API + "wallets/search"
    wanted = {"cardNumberLast4": "9731"}
    assert client.post(path, json=wanted).status_code == 403  # no CSRF token
    client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]

    def found(**more: str) -> set[str]:
        answer = client.post(path, json={**wanted, **more})
        assert answer.status_code == 200, answer.text
        assert answer.json()["total"] == len(answer.json()["items"])
        return {row["id"] for row in answer.json()["items"]}

    assert found() == mine  # never one of the other tenant
    assert found(status="frozen") == set()
    with wallet_db.begin() as conn:
        conn.execute(text("UPDATE wallets SET status = 'frozen' WHERE id = 'm56-ten-nb-staff'"))
        conn.execute(text("UPDATE campus_cards SET status = 'lost' WHERE id = 'm56-ten-nb-learner'"))
    assert found(status="active") == set()  # a lost card finds no wallet
    assert found(status="frozen") == {"m56-ten-nb-staff"}
    for body in ({}, {"cardNumberLast4": "12"}, {**wanted, "status": "lost"}, {**wanted, "x": 1}):
        assert client.post(path, json=body).status_code == 400, body


def test_guardian_scope_and_disabled_module(client: TestClient, kc: FakeKeycloak, wallet_db: Engine) -> None:
    with wallet_db.begin() as conn:
        conn.execute(
            text("""
                INSERT INTO guardian_relationships
                (id, tenant_id, guardian_person_id, learner_person_id, kind, parental_responsibility,
                 lives_with_learner, contact_priority, pickup_right, effective_from)
                SELECT 'm56-test-relationship', w.tenant_id, u.person_id, p.person_id, 'parent', true,
                    true, 1, 'not_allowed', '2000-01-01'
                FROM wallets w JOIN role_profiles p ON p.id = w.holder_ref_id
                JOIN users u ON u.tenant_id = w.tenant_id AND u.email = :email
                WHERE w.id = 'm56-ten-nb-learner'
            """),
            {"email": GUARDIAN["email"]},
        )
    try:
        sign_in(client, kc, **GUARDIAN)
        for path in ("wallets", "campus-cards"):
            response = client.get(API + path)
            assert response.status_code == 200, response.text
            assert [row["id"] for row in response.json()["items"]] == ["m56-ten-nb-learner"]
        assert client.get(API + "wallets/m56-ten-nb-staff").status_code == 404
        client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
        lost = client.post(
            API + "campus-cards/m56-ten-nb-learner/report-lost", headers={"Idempotency-Key": str(uuid4())}
        )
        assert lost.status_code == 200, lost.text
        assert lost.json()["status"] == "lost"
        with wallet_db.begin() as conn:
            conn.execute(
                text("UPDATE entitlements SET enabled = false WHERE tenant_id = 'ten-nb' AND module_id = 'M56'")
            )
        sign_in(client, kc, **MANAGER)
        response = client.get(API + "wallets")
        assert response.status_code == 403
        assert response.json()["error"]["code"] == "module_disabled"
    finally:
        with wallet_db.begin() as conn:
            conn.execute(text("DELETE FROM guardian_relationships WHERE id = 'm56-test-relationship'"))
            conn.execute(
                text("UPDATE entitlements SET enabled = true WHERE tenant_id = 'ten-nb' AND module_id = 'M56'")
            )


def test_staff_holder_scope(client: TestClient, kc: FakeKeycloak, wallet_db: Engine) -> None:
    with wallet_db.begin() as conn:
        staff_id = conn.scalar(
            text("""
                SELECT p.id FROM role_profiles p JOIN users u ON u.person_id = p.person_id
                WHERE p.tenant_id = 'ten-nb' AND p.kind = 'staff' AND u.email = :email LIMIT 1
            """),
            {"email": TEACHER["email"]},
        )
        assert staff_id is not None
        conn.execute(text("UPDATE wallets SET holder_ref_id = :id WHERE id = 'm56-ten-nb-staff'"), {"id": staff_id})
        conn.execute(
            text("UPDATE campus_cards SET holder_ref_id = :id WHERE id = 'm56-ten-nb-staff'"), {"id": staff_id}
        )
        already_granted = conn.scalar(
            text("""
                SELECT EXISTS (SELECT 1 FROM role_permissions WHERE tenant_id = 'ten-nb'
                AND role_id = 'role-nb-teacher' AND permission_code = 'm56.wallet.read')
            """)
        )
        grant_role_permission(conn, TENANT_A, "role-nb-teacher", "m56.wallet.read")
    try:
        sign_in(client, kc, **TEACHER)
        for path in ("wallets", "campus-cards"):
            response = client.get(API + path)
            assert response.status_code == 200, response.text
            assert [row["id"] for row in response.json()["items"]] == ["m56-ten-nb-staff"]
        # Digits find only what the list shows: the learner's card has the same ones.
        client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
        for card in client.get(API + "campus-cards").json()["items"]:
            answer = client.post(API + "campus-cards/search", json={"cardNumberLast4": card["cardNumberLast4"]})
            assert [row["id"] for row in answer.json()["items"]] == ["m56-ten-nb-staff"]
            answer = client.post(API + "wallets/search", json={"cardNumberLast4": card["cardNumberLast4"]})
            assert [row["id"] for row in answer.json()["items"]] == ["m56-ten-nb-staff"]
        assert client.get(API + "wallets/m56-ten-nb-learner").status_code == 404
        with wallet_db.begin() as conn:
            original_status = conn.scalar(text("SELECT status FROM role_profiles WHERE id = :id"), {"id": staff_id})
            conn.execute(text("UPDATE role_profiles SET status = 'inactive' WHERE id = :id"), {"id": staff_id})
        try:
            client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
            response = client.post(
                API + "campus-cards/m56-ten-nb-staff/report-lost", headers={"Idempotency-Key": str(uuid4())}
            )
            assert response.status_code == 403
        finally:
            with wallet_db.begin() as conn:
                conn.execute(
                    text("UPDATE role_profiles SET status = :status WHERE id = :id"),
                    {"id": staff_id, "status": original_status},
                )
    finally:
        with wallet_db.begin() as conn:
            if not already_granted:
                revoke_role_permission(conn, TENANT_A, "role-nb-teacher", "m56.wallet.read")


def test_learner_holder_scope(client: TestClient, kc: FakeKeycloak, wallet_db: Engine) -> None:
    with wallet_db.begin() as conn:
        region = conn.scalar(text("SELECT region FROM tenants WHERE id = 'ten-rv'"))
        conn.execute(text("UPDATE tenants SET region = 'in' WHERE id = 'ten-rv'"))
        conn.execute(
            text("""
                INSERT INTO learners (id, tenant_id, institution_id, person_id, role_profile_id,
                    learner_number, admission_date, status, retention_state)
                SELECT 'm56-oliver', tenant_id, institution_id, person_id, id,
                    'm56-oliver', '2026-01-01', 'enrolled', 'active'
                FROM role_profiles p WHERE p.id = 'rp-rv-oliver-learner'
                AND NOT EXISTS (SELECT 1 FROM learners l WHERE l.person_id = p.person_id)
            """)
        )
        conn.execute(text("UPDATE wallets SET holder_ref_id = 'rp-rv-oliver-learner' WHERE id = 'm56-ten-rv-learner'"))
        conn.execute(
            text("UPDATE campus_cards SET holder_ref_id = 'rp-rv-oliver-learner' WHERE id = 'm56-ten-rv-learner'")
        )
    try:
        sign_in(client, kc, organization=[TENANT_B], email="oliver.bennett@riverside.example.edu", sub="kc-oliver")
        for path in ("wallets", "campus-cards"):
            response = client.get(API + path)
            assert response.status_code == 200, response.text
            assert [row["id"] for row in response.json()["items"]] == ["m56-ten-rv-learner"]
        assert client.get(API + "wallets/m56-ten-rv-staff").status_code == 404
        client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
        response = client.post(API + "campus-cards/m56-ten-rv-learner/block", headers={"Idempotency-Key": str(uuid4())})
        assert response.status_code == 403
    finally:
        with wallet_db.begin() as conn:
            conn.execute(text("DELETE FROM learners WHERE id = 'm56-oliver'"))
            conn.execute(text("UPDATE tenants SET region = :region WHERE id = 'ten-rv'"), {"region": region})


def test_posting_constraints(wallet_db: Engine) -> None:
    with wallet_db.begin() as conn:
        conn.execute(
            text("""
            INSERT INTO wallet_entries(id, tenant_id, wallet_id, kind, amount, currency, balance_after, at)
            VALUES ('m56-entry', 'ten-nb', 'm56-ten-nb-learner', 'adjustment', 100, 'INR', 100, now())
        """)
        )
    for amount, currency, balance in ((1, "INR", 100), (-101, "INR", -1), (1, "USD", 101)):
        with pytest.raises(IntegrityError), wallet_db.begin() as conn:
            conn.execute(
                text("""
                    INSERT INTO wallet_entries(id, tenant_id, wallet_id, kind, amount, currency, balance_after, at)
                    VALUES ('m56-bad', 'ten-nb', 'm56-ten-nb-learner', 'adjustment',
                        :amount, :currency, :balance, now())
                """),
                {"amount": amount, "currency": currency, "balance": balance},
            )
    for table in (
        "wallet_entries, top_ups, pos_sales, pos_sale_lines, pos_sale_refunds, pos_sale_refund_lines, "
        "shop_orders, shop_order_lines, shop_sales, shop_sale_lines, event_registrations, trip_payments, trip_refunds",
        "access_taps",
    ):
        with pytest.raises(ProgrammingError, match="append-only"), wallet_db.begin() as conn:
            conn.execute(text(f"TRUNCATE {table}"))


def test_database_grants(wallet_db: Engine, test_db: DbUrls) -> None:
    app = create_engine(test_db.app_url)
    try:
        with app.connect() as conn:
            conn.execute(text("SELECT set_config('app.tenant_id', 'ten-nb', false)"))
            conn.commit()
            assert conn.scalar(text("SELECT count(*) FROM wallets")) == 2
            conn.rollback()
            for table in ("campus_cards", "wallets", "wallet_entries", "top_ups", "spending_limits", "access_taps"):
                with pytest.raises(ProgrammingError), conn.begin():
                    conn.execute(text(f"DELETE FROM {table}"))  # noqa: S608
            with conn.begin() as trans:
                conn.execute(
                    text("""
                    INSERT INTO campus_cards(id, tenant_id, holder_kind, holder_ref_id, card_number_last4,
                        form, status, issued_on, created_at, updated_at)
                    SELECT 'm56-grant-card', tenant_id, holder_kind, holder_ref_id, '5678',
                        'virtual', 'blocked', current_date, now(), now()
                    FROM campus_cards WHERE id = 'm56-ten-nb-learner'
                    """)
                )
                assert conn.scalar(text("SELECT count(*) FROM campus_cards WHERE id = 'm56-grant-card'")) == 1
                trans.rollback()
            with conn.begin() as trans:
                conn.execute(
                    text("""
                    INSERT INTO wallets (id, tenant_id, holder_kind, holder_ref_id, currency, status, updated_at)
                    SELECT 'm56-grant-wallet', tenant_id, holder_kind, holder_ref_id, 'GBP', 'active', now()
                    FROM wallets WHERE id = 'm56-ten-nb-learner'
                    """)
                )
                assert conn.scalar(text("SELECT count(*) FROM wallets WHERE id = 'm56-grant-wallet'")) == 1
                trans.rollback()
            for table in ("wallet_entries", "access_taps"):
                with pytest.raises(ProgrammingError), conn.begin():
                    conn.execute(text(f"UPDATE {table} SET id = id"))  # noqa: S608
                with pytest.raises(ProgrammingError), conn.begin():
                    conn.execute(text(f"TRUNCATE {table}"))
    finally:
        app.dispose()


def test_card_wallet_checks(wallet_db: Engine) -> None:
    for table, change in (
        ("campus_cards", "holder_kind = 'guardian'"),
        ("campus_cards", "card_number_last4 = '12345678'"),
        ("campus_cards", "form = 'other'"),
        ("campus_cards", "status = 'other'"),
        ("campus_cards", "expires_on = issued_on"),
        ("campus_cards", "updated_at = created_at - interval '1 day'"),
        ("wallets", "holder_kind = 'guardian'"),
        ("wallets", "currency = 'inr'"),
        ("wallets", "status = 'other'"),
        ("wallets", "low_balance_alert = -1"),
    ):
        with pytest.raises(IntegrityError), wallet_db.begin() as conn:
            conn.execute(text(f"UPDATE {table} SET {change} WHERE id = 'm56-ten-nb-learner'"))  # noqa: S608


def test_posting_order(client: TestClient, kc: FakeKeycloak, wallet_db: Engine) -> None:
    with wallet_db.begin() as conn:
        for row_id, amount, balance in (("m56-first", 100, 100), ("m56-second", -20, 80)):
            conn.execute(
                text("""
                    INSERT INTO wallet_entries(id, tenant_id, wallet_id, kind, amount, currency, balance_after, at)
                    VALUES (:id, 'ten-nb', 'm56-ten-nb-learner', 'adjustment', :amount, 'INR', :balance, '2026-01-01Z')
                """),
                {"id": row_id, "amount": amount, "balance": balance},
            )
    sign_in(client, kc, **MANAGER)
    response = client.get(API + "wallets/m56-ten-nb-learner/entries")
    assert response.status_code == 200, response.text
    entries = response.json()["items"]
    assert [row["id"] for row in entries] == ["m56-second", "m56-first"]
    assert client.get(API + "wallets/m56-ten-nb-learner").json()["balance"] == sum(row["amount"] for row in entries)


def test_entry_and_tap_checks(wallet_db: Engine) -> None:
    entry = text("""
        INSERT INTO wallet_entries(id, tenant_id, wallet_id, kind, amount, currency, balance_after,
            source_module, source_ref_id, reverses_entry_id, at, client_id)
        VALUES (:id, 'ten-nb', 'm56-ten-nb-learner', :kind, :amount, :currency, :balance,
            :module, :source, :reverses, now(), :client)
    """)
    original = {
        "id": "m56-original",
        "kind": "adjustment",
        "amount": 100,
        "currency": "INR",
        "balance": 100,
        "module": None,
        "source": None,
        "reverses": None,
        "client": uuid4(),
    }
    with wallet_db.begin() as conn:
        conn.execute(entry, original)
    base = {**original, "id": "m56-invalid", "amount": 1, "balance": 101, "client": None}
    for change in (
        {"kind": "invalid"},
        {"amount": 0, "balance": 100},
        {"kind": "refund", "amount": -1, "balance": 99},
        {"kind": "purchase"},
        {"currency": "USD"},
        {"amount": -101, "balance": -1},
        {"module": "M99", "source": "ref"},
        {"module": "M56"},
        {"source": "ref"},
        {"kind": "reversal"},
        {"reverses": "m56-original"},
        {"kind": "reversal", "reverses": "m56-invalid"},
        {"client": original["client"]},
    ):
        with pytest.raises(IntegrityError), wallet_db.begin() as conn:
            conn.execute(entry, {**base, **change})
    with wallet_db.begin() as conn:
        conn.execute(
            entry,
            {
                **base,
                "id": "m56-reversal",
                "kind": "reversal",
                "reverses": "m56-original",
                "amount": -100,
                "balance": 0,
            },
        )
        conn.execute(entry, {**base, "id": "m56-credit", "amount": 100, "balance": 100})
    with pytest.raises(IntegrityError), wallet_db.begin() as conn:
        conn.execute(entry, {**base, "kind": "reversal", "reverses": "m56-original", "amount": -100, "balance": 0})

    tap = text("""
        INSERT INTO access_taps(id, tenant_id, card_id, reader_id, at, result, denied_reason, client_id)
        VALUES (:id, 'ten-nb', 'm56-ten-nb-learner', 'reader', now(), :result, :reason, :client)
    """)
    valid = {"id": "m56-tap", "result": "granted", "reason": None, "client": uuid4()}
    with wallet_db.begin() as conn:
        conn.execute(tap, valid)
    for tap_change in (
        {"result": "unknown"},
        {"result": "denied"},
        {"reason": "card_blocked"},
        {"result": "denied", "reason": "unknown"},
        {"client": valid["client"]},
    ):
        with pytest.raises(IntegrityError), wallet_db.begin() as conn:
            conn.execute(tap, {**valid, "id": "m56-invalid", "client": uuid4(), **tap_change})
    for table in ("wallet_entries", "access_taps"):
        with pytest.raises(ProgrammingError, match="append-only"), wallet_db.begin() as conn:
            conn.execute(text(f"UPDATE {table} SET id = id"))  # noqa: S608
        with pytest.raises(ProgrammingError, match="append-only"), wallet_db.begin() as conn:
            conn.execute(text(f"DELETE FROM {table}"))  # noqa: S608


def test_top_up_and_limit_checks(wallet_db: Engine) -> None:
    with wallet_db.begin() as conn:
        conn.execute(
            text("""
            INSERT INTO top_ups (id, tenant_id, wallet_id, amount, currency, payer_person_id,
                provider, provider_reference, status, created_at, updated_at)
            VALUES ('m56-topup', 'ten-nb', 'm56-ten-nb-learner', 100, 'INR', 'payer', 'Demo',
                'reference', 'pending', now(), now())
        """)
        )
        conn.execute(
            text("""
            INSERT INTO spending_limits (id, tenant_id, wallet_id, set_by_guardian_person_id,
                daily_limit, weekly_limit, currency, blocked_categories, updated_at)
            VALUES ('m56-limit', 'ten-nb', 'm56-ten-nb-learner', 'guardian', 100, 200, 'INR',
                ARRAY['canteen'], now())
        """)
        )
    for table, change in (
        ("top_ups", "amount = 0"),
        ("top_ups", "amount = 10000001"),
        ("top_ups", "currency = 'IN'"),
        ("top_ups", "provider = ' '"),
        ("top_ups", "provider = repeat('a', 41)"),
        ("top_ups", "provider_reference = ' reference'"),
        ("top_ups", "provider_reference = repeat('a', 101)"),
        ("top_ups", "status = 'other'"),
        ("top_ups", "status = 'succeeded'"),
        ("top_ups", "updated_at = created_at - interval '1 day'"),
        ("spending_limits", "daily_limit = -1"),
        ("spending_limits", "weekly_limit = -1"),
        ("spending_limits", "daily_limit = weekly_limit + 1"),
        ("spending_limits", "currency = 'IN'"),
        ("spending_limits", "blocked_categories = ARRAY['unknown']"),
        ("spending_limits", "blocked_categories = ARRAY['canteen','canteen']"),
        ("spending_limits", "blocked_categories = ARRAY['canteen','store','trips','events','other','other']"),
    ):
        with pytest.raises(IntegrityError), wallet_db.begin() as conn:
            conn.execute(text(f"UPDATE {table} SET {change}"))  # noqa: S608
