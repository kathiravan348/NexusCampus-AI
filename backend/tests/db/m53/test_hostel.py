"""M53 read permissions, filters and table grants."""

from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, inspect, text
from sqlalchemy.exc import DBAPIError, IntegrityError

from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls, create_test_database, downgrade, drop_test_database, migrate
from tests.db.m52 import manager
from tests.db.m53 import hostel_db as hostel_db
from tests.db.m60 import API, GUARDIAN, TEACHER, TENANT_A, grant_role_permission, revoke_role_permission
from tests.fake_keycloak import FakeKeycloak


def test_reads(client: TestClient, kc: FakeKeycloak, hostel_db: Engine) -> None:
    manager(client, kc)
    for path, count in (
        ("hostel-blocks?active=true", 1),
        ("hostel-rooms?blockId=block-ten-nb", 1),
        ("bed-allocations?status=active", 0),
        ("roll-calls?kind=night", 0),
        ("out-passes?status=requested", 0),
        ("mess-subscriptions?blockId=block-ten-nb", 0),
        ("allocation-suggestions?decision=pending", 1),
    ):
        response = client.get(API + path)
        assert response.status_code == 200, response.text
        assert response.json()["total"] == count
    for path in (
        "hostel-blocks?active=maybe",
        "hostel-rooms?blockId=",
        "bed-allocations?status=bad",
        "roll-calls?date=2026-02-30",
        "allocation-suggestions?decision=no",
    ):
        assert client.get(API + path).status_code == 422
    assert client.get(API + "roll-calls/missing/marks").status_code == 404
    assert client.get(API + "hostel-rooms?blockId=block-ten-rv").json()["total"] == 0
    with hostel_db.begin() as conn:
        conn.execute(text("UPDATE hostel_blocks SET active = false WHERE id = 'block-ten-nb'"))
        conn.execute(text("UPDATE hostel_rooms SET active = false WHERE id = 'room-ten-nb'"))
        held = bool(
            conn.scalar(
                text("""
            SELECT count(*) FROM role_permissions WHERE tenant_id = 'ten-nb'
                AND role_id = 'role-nb-guardian' AND permission_code = 'm53.hostel.read'
        """)
            )
        )
        grant_role_permission(conn, TENANT_A, "role-nb-guardian", "m53.hostel.read")
    try:
        sign_in(client, kc, **GUARDIAN)
        for endpoint in ("hostel-blocks", "hostel-rooms"):
            response = client.get(API + endpoint)
            assert response.status_code == 200, response.text
            assert response.json()["total"] == 0
        assert client.get(API + "allocation-suggestions").status_code == 403
    finally:
        if not held:
            with hostel_db.begin() as conn:
                revoke_role_permission(conn, TENANT_A, "role-nb-guardian", "m53.hostel.read")
    with hostel_db.begin() as conn:
        removed = list(
            conn.scalars(
                text("""
            DELETE FROM role_permissions WHERE tenant_id = 'ten-nb' AND role_id = 'role-nb-teacher'
              AND permission_code LIKE 'm53.%' RETURNING permission_code
        """)
            )
        )
    try:
        sign_in(client, kc, **TEACHER)
        assert client.get(API + "hostel-blocks").status_code == 403
    finally:
        with hostel_db.begin() as conn:
            for permission in removed:
                grant_role_permission(conn, TENANT_A, "role-nb-teacher", permission)
    with hostel_db.begin() as conn:
        conn.execute(text("UPDATE entitlements SET enabled = false WHERE tenant_id = 'ten-nb' AND module_id = 'M53'"))
    try:
        manager(client, kc)
        response = client.get(API + "hostel-blocks")
        assert response.status_code == 403
        assert response.json()["error"]["code"] == "module_disabled"
    finally:
        with hostel_db.begin() as conn:
            conn.execute(
                text("UPDATE entitlements SET enabled = true WHERE tenant_id = 'ten-nb' AND module_id = 'M53'")
            )


def test_privileges(test_db: DbUrls, hostel_db: Engine) -> None:
    engine = create_engine(test_db.app_url)
    try:
        for sql in (
            "UPDATE roll_calls SET kind = 'morning'",
            "DELETE FROM roll_calls",
            "TRUNCATE roll_calls",
            "UPDATE roll_call_marks SET status = 'absent'",
            "DELETE FROM roll_call_marks",
            "TRUNCATE roll_call_marks",
            "INSERT INTO allocation_suggestions SELECT * FROM allocation_suggestions",
            "DELETE FROM hostel_blocks",
            "DELETE FROM hostel_rooms",
            "DELETE FROM bed_allocations",
            "DELETE FROM out_passes",
            "DELETE FROM mess_subscriptions",
            "DELETE FROM allocation_suggestions",
        ):
            with pytest.raises(DBAPIError), engine.begin() as conn:
                conn.execute(text("SELECT set_config('app.tenant_id', 'ten-nb', true)"))
                conn.execute(text(sql))
        with engine.begin() as conn:
            conn.execute(text("SELECT set_config('app.tenant_id', 'ten-nb', true)"))
            assert conn.scalar(text("SELECT count(*) FROM hostel_blocks")) == 1
    finally:
        engine.dispose()


def test_checks(hostel_db: Engine) -> None:
    for sql in (
        "UPDATE hostel_blocks SET gender = 'other'",
        "UPDATE hostel_blocks SET name = ' '",
        "UPDATE hostel_block_wardens SET position = 5",
        "UPDATE hostel_rooms SET number = ''",
        "UPDATE hostel_rooms SET floor = -3",
        "UPDATE hostel_rooms SET beds = 13",
        "UPDATE allocation_suggestions SET proposals = '[]'",
        "UPDATE allocation_suggestions SET reasons = ARRAY[' ']",
        "UPDATE allocation_suggestions SET decision = 'invalid'",
        "UPDATE allocation_suggestions SET decision = 'accepted'",
        "UPDATE allocation_suggestions SET decided_at = now()",
        "UPDATE allocation_suggestions SET decision = 'accepted', decided_at = now()",
        "UPDATE allocation_suggestions SET decision = 'accepted', decided_at = created_at - interval '1 day', "
        "decided_by_staff_profile_id = (SELECT staff_profile_id FROM hostel_block_wardens "
        "WHERE block_id = allocation_suggestions.block_id LIMIT 1)",
    ):
        with pytest.raises(IntegrityError), hostel_db.begin() as conn:
            conn.execute(text(sql))


def test_hostel_migration_round_trip(postgres: None) -> None:
    name = f"nexus_test_{uuid4().hex[:8]}"
    owner_url, password = create_test_database(name)
    try:
        migrate(owner_url, password)
        engine = create_engine(owner_url)
        try:
            assert "hostel_blocks" in inspect(engine).get_table_names()
            downgrade(owner_url, password, "0107_transport")
            assert "hostel_blocks" not in inspect(engine).get_table_names()
            migrate(owner_url, password)
            assert "hostel_blocks" in inspect(engine).get_table_names()
        finally:
            engine.dispose()
    finally:
        drop_test_database(name)
