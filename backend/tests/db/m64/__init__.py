"""M64 test data."""

from collections.abc import Iterator

import pytest
from sqlalchemy import Engine, create_engine, text

from tests.db.conftest import DbUrls
from tests.db.m60 import TENANT_A, TENANT_B, tenant_ids


@pytest.fixture
def activities_db(test_db: DbUrls) -> Iterator[Engine]:
    engine = create_engine(test_db.owner_url)
    with engine.begin() as conn:
        audit_heads = {
            tenant: conn.execute(
                text("SELECT last_seq, last_hash FROM audit_chain_heads WHERE tenant_id = :tenant"),
                {"tenant": tenant},
            ).one_or_none()
            for tenant in (TENANT_A, TENANT_B)
        }
        conn.execute(text("UPDATE tenants SET region = 'in' WHERE id = 'ten-nb'"))
        for tenant in (TENANT_A, TENANT_B):
            ids = tenant_ids(conn, tenant)
            params = {"t": tenant, "id": f"activity-{tenant}", **ids}
            conn.execute(
                text("""
                    INSERT INTO houses (id, tenant_id, name, colour, active)
                    VALUES (:id, :t, 'Blue house', '#123ABC', true)
                """),
                params,
            )
            conn.execute(
                text("""
                    INSERT INTO event_plan_drafts (id, tenant_id, sections, reasons, decision, created_at)
                    VALUES (:id, :t, '[{"title":"Plan","body":"Prepare venue"}]', ARRAY['Venue'], 'pending', now())
                """),
                params,
            )
    try:
        yield engine
    finally:
        with engine.begin() as conn:
            conn.execute(text("ALTER TABLE house_points DISABLE TRIGGER house_points_append_only"))
            for table in (
                "house_points",
                "event_plan_drafts",
                "event_registrations",
                "club_memberships",
                "club_leaders",
                "clubs",
                "campus_events",
                "houses",
            ):
                conn.execute(text(f"DELETE FROM {table}"))  # noqa: S608
            conn.execute(text("ALTER TABLE house_points ENABLE TRIGGER house_points_append_only"))
            conn.execute(text("DELETE FROM guardian_relationships WHERE id = 'm64-test-relationship'"))
            conn.execute(text("ALTER TABLE wallet_entries DISABLE TRIGGER wallet_entries_append_only"))
            conn.execute(text("DELETE FROM wallet_entries WHERE wallet_id = 'm64-wallet'"))
            conn.execute(text("ALTER TABLE wallet_entries ENABLE TRIGGER wallet_entries_append_only"))
            conn.execute(text("DELETE FROM wallets WHERE id = 'm64-wallet'"))
            conn.execute(text("DELETE FROM learners WHERE id LIKE 'm60-lrn-%'"))
            conn.execute(text("DELETE FROM idempotency_keys WHERE tenant_id IN ('ten-nb', 'ten-rv')"))
            conn.execute(text("UPDATE tenants SET region = 'us' WHERE id = 'ten-nb'"))
            # The worker reuses this disposable test database. Restore the complete
            # audit chain prefix that existed before the fixture, including its head.
            conn.execute(text("ALTER TABLE audit_events DISABLE TRIGGER audit_events_append_only"))
            for tenant, head in audit_heads.items():
                conn.execute(
                    text("DELETE FROM audit_events WHERE tenant_id = :tenant AND seq > :seq"),
                    {"tenant": tenant, "seq": head.last_seq if head is not None else 0},
                )
                if head is None:
                    conn.execute(
                        text("DELETE FROM audit_chain_heads WHERE tenant_id = :tenant"),
                        {"tenant": tenant},
                    )
                else:
                    conn.execute(
                        text(
                            "UPDATE audit_chain_heads SET last_seq = :seq, last_hash = :hash WHERE tenant_id = :tenant"
                        ),
                        {"tenant": tenant, "seq": head.last_seq, "hash": head.last_hash},
                    )
            conn.execute(text("ALTER TABLE audit_events ENABLE TRIGGER audit_events_append_only"))
        engine.dispose()


def event_input() -> dict[str, object]:
    return {
        "campusId": None,
        "title": "Open day",
        "kind": "open_day",
        "startsAt": "2026-12-20T10:00:00Z",
        "endsAt": "2026-12-20T12:00:00Z",
        "venue": "Hall",
        "audiences": ["learners", "guardians", "staff", "public"],
        "capacity": 1,
        "ticketPrice": None,
        "currency": None,
    }
