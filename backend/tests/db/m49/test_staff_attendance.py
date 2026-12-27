"""M49 read API: scoping, redaction, sealed leave reasons, tenant boundaries and schema (NEX-441)."""

import asyncio
from collections.abc import Iterator
from typing import Any, cast

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, inspect, text
from sqlalchemy.exc import IntegrityError

from nexus.core.fieldcrypto import FieldCipher
from nexus.core.models import Base
from nexus.core.vault import Vault
from nexus.modules.m49 import models
from nexus.modules.m49.service import seal_reason
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.fake_keycloak import FakeKeycloak

API = "/api/v1/"
TEACHER = {"email": "arjun.mehta@littlesteps.example.edu", "sub": "kc-arjun"}
GUARDIAN = {"email": "sunita.rao@family.test", "sub": "kc-sunita"}
PRIYA, ARJUN, HELEN = "rp-ls-priya-staff", "rp-ls-arjun-staff", "rp-rv-helen-staff"
REASON = "Physiotherapy after knee surgery."
TABLES = (
    "staff_leave_requests",
    "leave_balances",
    "leave_policies",
    "staff_attendance_days",
    "staff_clock_events",
    "shift_assignments",
    "shifts",
    "leave_types",
)
MODELS = (
    models.Shift,
    models.ShiftAssignment,
    models.StaffClockEvent,
    models.StaffAttendanceDay,
    models.LeaveType,
    models.LeavePolicy,
    models.LeaveBalance,
    models.StaffLeaveRequest,
)


def _seed(conn: Any, sealed: str) -> None:
    def run(sql: str, rows: list[dict[str, Any]]) -> None:
        conn.execute(text(sql), rows)

    tenants = [
        {"s": "", "t": "ten-ls", "ins": "ins-ls", "staff": PRIYA, "other": ARJUN},
        {"s": "-rv", "t": "ten-rv", "ins": "ins-rv", "staff": HELEN, "other": HELEN},
    ]
    run(
        "INSERT INTO shifts (id, tenant_id, institution_id, campus_id, name, starts_at, ends_at, break_minutes, "
        "grace_minutes, weekdays) VALUES ('m49-shift' || :s, :t, :ins, NULL, 'Morning', '08:00', '15:00', 30, 10, "
        "'{1,2,3,4,5}')",
        tenants,
    )
    run(
        "INSERT INTO leave_types (id, tenant_id, code, name, paid, requires_document, sensitive, half_day_allowed, "
        "active) VALUES ('m49-lt' || :s, :t, 'SICK', 'Sick leave', true, false, true, true, true)",
        tenants,
    )
    run(
        "INSERT INTO leave_policies (id, tenant_id, leave_type_id, employment_types, accrual, days_per_year, "
        "carry_forward_max, effective_from) VALUES ('m49-lp' || :s, :t, 'm49-lt' || :s, '{permanent}', "
        "'annual_grant', 12, 0, '2026-01-01')",
        tenants,
    )
    staff_rows: tuple[tuple[str, str], ...] = (("", PRIYA), ("-a", ARJUN), ("-rv", HELEN))
    for staff in staff_rows:
        values = {"s": staff[0], "staff": staff[1], "t": "ten-rv" if staff[0] == "-rv" else "ten-ls"}
        lt, shift = ("m49-lt-rv", "m49-shift-rv") if staff[0] == "-rv" else ("m49-lt", "m49-shift")
        values |= {"lt": lt, "shift": shift}
        run(
            "INSERT INTO shift_assignments (id, tenant_id, staff_profile_id, shift_id, effective_from, effective_to) "
            "VALUES ('m49-sa' || :s, :t, :staff, :shift, '2026-01-01', NULL)",
            [values],
        )
        run(
            "INSERT INTO staff_clock_events (id, tenant_id, client_id, staff_profile_id, kind, at, method, device_id, "
            "recorded_by_staff_profile_id, manual_reason, geofence) VALUES ('m49-ce' || :s, :t, gen_random_uuid(), "
            ":staff, 'in', '2026-12-01T02:35:00Z', 'app', NULL, NULL, NULL, 'not_checked')",
            [values],
        )
        run(
            "INSERT INTO staff_attendance_days (tenant_id, staff_profile_id, date, shift_id, status, first_in_at, "
            "last_out_at, worked_minutes, late_minutes) VALUES (:t, :staff, '2026-12-01', :shift, 'late', "
            "'2026-12-01T02:35:00Z', '2026-12-01T09:30:00Z', 385, 5)",
            [values],
        )
        run(
            "INSERT INTO leave_balances (tenant_id, staff_profile_id, leave_type_id, year, granted, carried_forward, "
            "taken, pending, available) VALUES (:t, :staff, :lt, 2026, 12, 0, 2, 1.5, 8.5)",
            [values],
        )
        run(
            'INSERT INTO staff_leave_requests (id, tenant_id, staff_profile_id, leave_type_id, "from", "to", '
            "half_day, days, reason, cover_needed, document, status, decided_by_staff_profile_id, decided_at, "
            "decision_note) VALUES ('m49-lr' || :s, :t, :staff, :lt, '2026-12-14', '2026-12-14', 'first_half', 0.5, "
            ':reason, true, \'{"fileName": "note.pdf", "sizeBytes": 1024, "sha256": "' + "a" * 64 + "\"}', "
            "'pending', NULL, NULL, NULL)",
            [{**values, "reason": sealed if staff[0] != "-rv" else None}],
        )


@pytest.fixture
def attendance(client: TestClient, test_db: DbUrls) -> Iterator[Engine]:
    vault = cast(Vault, cast(FastAPI, client.app).state.vault)
    sealed = asyncio.run(seal_reason(FieldCipher(vault), "ten-ls", REASON))
    engine = create_engine(test_db.owner_url)
    with engine.begin() as conn:
        _seed(conn, sealed)
    try:
        yield engine
    finally:
        with engine.begin() as conn:
            conn.execute(text("DELETE FROM staff_attendance_days WHERE shift_id LIKE 'm49-%'"))
            conn.execute(text("DELETE FROM leave_balances WHERE leave_type_id LIKE 'm49-%'"))
            conn.execute(text("DELETE FROM role_assignments WHERE id = 'ra-m49-manager'"))
            conn.execute(text("DELETE FROM role_permissions WHERE role_id = 'role-m49-manager'"))
            conn.execute(text("DELETE FROM roles WHERE id = 'role-m49-manager'"))
            for table in TABLES:
                if table not in ("staff_attendance_days", "leave_balances"):
                    conn.execute(text(f"DELETE FROM {table} WHERE id LIKE 'm49-%'"))  # noqa: S608
        engine.dispose()


def _ids(client: TestClient, route: str, **params: str) -> list[str]:
    res = client.get(API + route, params=params)
    assert res.status_code == 200, (route, res.text)
    return [row.get("id") or row["staffProfileId"] for row in res.json()["items"]]


@pytest.mark.usefixtures("attendance")
def test_admin_sees_all_and_sealed_reason(client: TestClient, kc: FakeKeycloak, attendance: Engine) -> None:
    sign_in(client, kc)
    assert _ids(client, "shifts") == ["m49-shift"]
    assert _ids(client, "shift-assignments") == ["m49-sa", "m49-sa-a"]
    assert _ids(client, "staff-clock-events", staffProfileId=ARJUN) == ["m49-ce-a"]
    days = client.get(API + "staff-attendance-days").json()["items"]
    assert [d["staffProfileId"] for d in days] == [ARJUN, PRIYA] and days[0]["lateMinutes"] == 5
    assert _ids(client, "leave-types") == ["m49-lt"]
    policy = client.get(API + "leave-policies").json()["items"][0]
    assert (policy["daysPerYear"], policy["employmentTypes"]) == (12, ["permanent"])
    balance = client.get(API + "leave-balances", params={"staffProfileId": PRIYA}).json()["items"]
    assert [(b["pending"], b["available"]) for b in balance] == [(1.5, 8.5)]
    request = client.get(API + "staff-leave-requests/m49-lr-a").json()
    assert request["from"] == "2026-12-14" and request["reason"] == REASON and request["document"]["sizeBytes"] == 1024
    with attendance.connect() as conn:
        stored = conn.scalar(text("SELECT reason FROM staff_leave_requests WHERE id = 'm49-lr'"))
    assert stored is not None and stored.startswith("v1:") and REASON not in stored
    for route, params in (
        ("staff-leave-requests/m49-lr-rv", None),
        ("leave-balances", {"staffProfileId": HELEN}),
        ("shift-assignments", {"staffProfileId": "missing"}),
    ):
        res = client.get(API + route, params=params)
        assert res.status_code == 404 and res.json()["error"]["code"] == "not_found", route


@pytest.mark.usefixtures("attendance")
def test_staff_see_only_their_own(client: TestClient, kc: FakeKeycloak) -> None:
    sign_in(client, kc, **TEACHER)
    assert _ids(client, "shift-assignments") == ["m49-sa-a"]
    assert _ids(client, "staff-clock-events", staffProfileId=ARJUN) == ["m49-ce-a"]
    assert _ids(client, "staff-attendance-days") == [ARJUN]
    assert _ids(client, "leave-balances") == [ARJUN]
    own = client.get(API + "staff-leave-requests").json()["items"]
    assert [r["id"] for r in own] == ["m49-lr-a"] and own[0]["reason"] == REASON
    for route, params in (
        ("staff-leave-requests/m49-lr", None),
        ("staff-clock-events", {"staffProfileId": PRIYA}),
        ("leave-balances", {"staffProfileId": PRIYA}),
    ):
        assert client.get(API + route, params=params).status_code == 404, route
    sign_in(client, kc, **GUARDIAN)
    assert client.get(API + "shifts").status_code == 403
    assert client.get(API + "leave-types").status_code == 403


def test_lists_start_with_the_newest_and_leave_to_decide_with_the_next(
    client: TestClient, kc: FakeKeycloak, attendance: Engine
) -> None:
    with attendance.begin() as conn:
        for table, id_, changes in (
            (
                "staff_clock_events",
                "m49-ce-a",
                "id = 'm49-ce-0', client_id = gen_random_uuid(), at = at - '1 day'::interval",
            ),
            ("staff_leave_requests", "m49-lr-a", "id = 'm49-lr-0', \"from\" = '2026-12-10', \"to\" = '2026-12-10'"),
            (
                "staff_leave_requests",
                "m49-lr-a",
                "id = 'm49-lr-1', \"from\" = '2026-11-10', \"to\" = '2026-11-10', status = 'cancelled'",
            ),
        ):
            conn.execute(text(f"CREATE TEMP TABLE copy ON COMMIT DROP AS SELECT * FROM {table} WHERE id = '{id_}'"))  # noqa: S608
            conn.execute(text(f"UPDATE copy SET {changes}"))  # noqa: S608
            conn.execute(text(f"INSERT INTO {table} SELECT * FROM copy"))  # noqa: S608
            conn.execute(text("DROP TABLE copy"))
    sign_in(client, kc)
    assert _ids(client, "staff-clock-events", staffProfileId=ARJUN) == ["m49-ce-a", "m49-ce-0"]
    assert _ids(client, "staff-leave-requests", staffProfileId=ARJUN) == ["m49-lr-a", "m49-lr-0", "m49-lr-1"]
    assert _ids(client, "staff-leave-requests", status="pending") == ["m49-lr-0", "m49-lr", "m49-lr-a"]
    assert client.get(API + "staff-leave-requests", params={"status": "maybe"}).status_code == 400
    sign_in(client, kc, **TEACHER)
    assert _ids(client, "staff-leave-requests", status="pending") == ["m49-lr-0", "m49-lr-a"]


@pytest.mark.usefixtures("attendance")
def test_manager_without_approve_gets_redacted_leave(client: TestClient, kc: FakeKeycloak, attendance: Engine) -> None:
    with attendance.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO roles (id, tenant_id, name, system, allowed_scope_kinds) "
                "VALUES ('role-m49-manager', 'ten-ls', 'role-m49-manager', false, ARRAY['own']::varchar[])"
            )
        )
        conn.execute(
            text(
                "INSERT INTO role_permissions (role_id, permission_code, tenant_id) VALUES "
                "('role-m49-manager', 'm49.policy.manage', 'ten-ls')"
            )
        )
        user = conn.scalar(text("SELECT id FROM users WHERE email = :e"), {"e": TEACHER["email"]})
        conn.execute(
            text(
                "INSERT INTO role_assignments (id, tenant_id, user_id, role_id, scope_kind, scope_target_id, "
                "effective_from, effective_to, granted_by) VALUES ('ra-m49-manager', 'ten-ls', :u, "
                "'role-m49-manager', 'own', NULL, '2026-01-01', NULL, 'usr-ls-priya')"
            ),
            {"u": user},
        )
    sign_in(client, kc, **TEACHER)
    rows = {r["id"]: r for r in client.get(API + "staff-leave-requests").json()["items"]}
    assert set(rows) == {"m49-lr", "m49-lr-a"}
    assert (rows["m49-lr"]["reason"], rows["m49-lr"]["document"]) == (None, None)
    assert rows["m49-lr-a"]["reason"] == REASON
    assert _ids(client, "staff-attendance-days") == [ARJUN, PRIYA]


def test_module_switch_denies_reads(client: TestClient, kc: FakeKeycloak, test_db: DbUrls) -> None:
    sign_in(client, kc)
    engine = create_engine(test_db.owner_url)
    switch = text("UPDATE entitlements SET enabled = :on WHERE tenant_id = 'ten-ls' AND module_id = 'M49'")
    with engine.begin() as conn:
        conn.execute(switch, {"on": False})
    try:
        res = client.get(API + "staff-leave-requests")
        assert res.status_code == 403 and res.json()["error"]["code"] == "module_disabled"
    finally:
        with engine.begin() as conn:
            conn.execute(switch, {"on": True})
        engine.dispose()


@pytest.mark.usefixtures("attendance")
def test_rls_refs_and_checks(test_db: DbUrls, attendance: Engine) -> None:
    app = create_engine(test_db.app_url)
    with app.connect() as conn:
        conn.execute(text("SELECT set_config('app.tenant_id', 'ten-rv', false)"))
        for table in TABLES:
            tenants = conn.execute(text(f"SELECT DISTINCT tenant_id FROM {table}")).scalars().all()  # noqa: S608
            assert set(tenants) <= {"ten-rv"}, table
        conn.rollback()
    app.dispose()
    bad = (
        "INSERT INTO shift_assignments (id, tenant_id, staff_profile_id, shift_id, effective_from) "
        "VALUES ('m49-x', 'ten-rv', 'rp-rv-helen-staff', 'm49-shift', '2026-01-01')",  # tenant A's shift
        "UPDATE leave_balances SET available = 9 WHERE staff_profile_id = 'rp-ls-priya-staff'",
        "UPDATE staff_leave_requests SET reason = 'plain' WHERE id = 'm49-lr'",
        "UPDATE shifts SET weekdays = '{1,1}' WHERE id = 'm49-shift'",
        "UPDATE staff_leave_requests SET days = 0.3 WHERE id = 'm49-lr'",
    )
    for sql in bad:
        with pytest.raises(IntegrityError), attendance.begin() as conn:
            conn.execute(text(sql))


def test_models_match_and_force_rls(test_db: DbUrls) -> None:
    engine = create_engine(test_db.owner_url)
    with engine.connect() as conn:
        inspector = inspect(conn)
        for model in MODELS:
            name = str(model.__tablename__)
            columns = {c["name"]: c["nullable"] for c in inspector.get_columns(name)}
            assert columns == {c.name: c.nullable for c in Base.metadata.tables[name].columns}
            rls = conn.execute(
                text("SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE oid = to_regclass(:n)"),
                {"n": name},
            ).one()
            assert tuple(rls) == (True, True), name
    engine.dispose()
