"""Shared hostel test fixtures."""

from collections.abc import Iterator

import pytest
from sqlalchemy import Engine, create_engine, text

from tests.db.conftest import DbUrls
from tests.db.m60 import TENANT_A, TENANT_B, tenant_ids


@pytest.fixture
def hostel_db(test_db: DbUrls) -> Iterator[Engine]:
    engine = create_engine(test_db.owner_url)
    with engine.begin() as conn:
        conn.execute(text("UPDATE tenants SET region = 'in' WHERE id = 'ten-nb'"))
        for tenant in (TENANT_A, TENANT_B):
            ids = tenant_ids(conn, tenant)
            params = {"t": tenant, "b": f"block-{tenant}", "r": f"room-{tenant}", **ids}
            conn.execute(
                text("""
                INSERT INTO hostel_blocks (id, tenant_id, campus_id, name, gender, active)
                VALUES (:b, :t, :campus, 'Main block', 'mixed', true)
            """),
                params,
            )
            conn.execute(
                text("""
                INSERT INTO hostel_block_wardens (tenant_id, block_id, position, staff_profile_id)
                VALUES (:t, :b, 0, :staff1)
            """),
                params,
            )
            conn.execute(
                text("""
                INSERT INTO hostel_rooms (id, tenant_id, block_id, number, floor, beds, accessible, active)
                VALUES (:r, :t, :b, '101', 1, 4, true, true)
            """),
                params,
            )
            conn.execute(
                text("""
                INSERT INTO allocation_suggestions (id, tenant_id, block_id, proposals, reasons, decision, created_at)
                VALUES (:b, :t, :b,
                    jsonb_build_array(jsonb_build_object('learnerId', CAST(:learner AS text),
                        'roomId', CAST(:r AS text), 'bedNumber', 1)),
                    ARRAY['Room size'], 'pending', now())
            """),
                params,
            )
    try:
        yield engine
    finally:
        with engine.begin() as conn:
            for table in ("roll_call_marks", "roll_calls"):
                conn.execute(text(f"ALTER TABLE {table} DISABLE TRIGGER {table}_append_only"))
            for table in (
                "roll_call_marks",
                "roll_calls",
                "allocation_suggestions",
                "mess_subscriptions",
                "out_passes",
                "bed_allocations",
                "hostel_rooms",
                "hostel_block_wardens",
                "hostel_blocks",
            ):
                conn.execute(text(f"DELETE FROM {table}"))  # noqa: S608
            for table in ("roll_call_marks", "roll_calls"):
                conn.execute(text(f"ALTER TABLE {table} ENABLE TRIGGER {table}_append_only"))
            conn.execute(text("DELETE FROM guardian_relationships WHERE id LIKE 'gate-test-%'"))
            conn.execute(text("DELETE FROM learners WHERE id LIKE 'm60-lrn-%'"))
            conn.execute(text("DELETE FROM learners WHERE id = 'm53-other-learner'"))
            conn.execute(text("DELETE FROM idempotency_keys WHERE tenant_id IN ('ten-nb', 'ten-rv')"))
            conn.execute(text("UPDATE tenants SET region = 'us' WHERE id = 'ten-nb'"))
        engine.dispose()
