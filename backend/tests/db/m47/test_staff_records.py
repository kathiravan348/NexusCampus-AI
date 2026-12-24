"""M47 staff records API: reads, paging, status writes, replay, tenant boundaries, audit and schema (NEX-439)."""

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, UniqueConstraint, create_engine, inspect, text
from sqlalchemy.exc import IntegrityError

from nexus.core.models import Base
from nexus.core.sessions import CSRF_COOKIE, CSRF_HEADER
from nexus.modules.m47.models import OnboardingTask, Position, StaffEmployment
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.fake_keycloak import FakeKeycloak

API = "/api/v1/"
TEACHER = {"email": "arjun.mehta@littlesteps.example.edu", "sub": "kc-arjun"}
POSITION = (
    "INSERT INTO positions (id, tenant_id, institution_id, campus_id, code, title, department, employment_type, "
    "headcount, filled_count, status) VALUES (:id, :t, :ins, NULL, :code, 'Teacher', 'Teaching', 'permanent', 2, 1, :s)"
)
EMPLOYMENT = (
    "INSERT INTO staff_employments (id, tenant_id, staff_profile_id, position_id, employee_number, employment_type, "
    "start_date, end_date, probation_ends_on, status, left_reason, line_manager_staff_profile_id, "
    "bank_account_last4, tax_id_last4) VALUES (:id, :t, :staff, :pos, :num, 'permanent', '2026-01-05', NULL, "
    "'2026-07-05', 'active', NULL, NULL, :last4, NULL)"
)
TASK = (
    "INSERT INTO onboarding_tasks (id, tenant_id, staff_employment_id, title, kind, owner_staff_profile_id, due_on, "
    "done_at, done_by_staff_profile_id) VALUES (:id, :t, :emp, 'Sign contract', 'document', NULL, NULL, NULL, NULL)"
)
IDS = ("m47-pos", "m47-pos-2", "m47-pos-rv")


def csrf(client: TestClient, key: str | None = "k") -> dict[str, str]:
    headers = {CSRF_HEADER: client.cookies.get(CSRF_COOKIE) or ""}
    return headers if key is None else {**headers, "Idempotency-Key": key}


@pytest.fixture
def staff(test_db: DbUrls) -> Iterator[Engine]:
    engine = create_engine(test_db.owner_url)
    with engine.begin() as conn:
        for row_id, tenant, ins, code, status in (
            ("m47-pos", "ten-ls", "ins-ls", "TCH-1", "open"),
            ("m47-pos-2", "ten-ls", "ins-ls", "TCH-2", "closed"),
            ("m47-pos-rv", "ten-rv", "ins-rv", "TCH-1", "open"),
        ):
            conn.execute(text(POSITION), {"id": row_id, "t": tenant, "ins": ins, "code": code, "s": status})
        for row_id, tenant, profile, pos, num in (
            ("m47-emp", "ten-ls", "rp-ls-arjun-staff", "m47-pos", "LS-001"),
            ("m47-emp-rv", "ten-rv", "rp-rv-helen-staff", "m47-pos-rv", "RV-001"),
        ):
            values = {"id": row_id, "t": tenant, "staff": profile, "pos": pos, "num": num, "last4": "1234"}
            conn.execute(text(EMPLOYMENT), values)
        for row_id, tenant, emp in (("m47-task", "ten-ls", "m47-emp"), ("m47-task-rv", "ten-rv", "m47-emp-rv")):
            conn.execute(text(TASK), {"id": row_id, "t": tenant, "emp": emp})
    try:
        yield engine
    finally:
        with engine.begin() as conn:
            conn.execute(text("DELETE FROM onboarding_tasks WHERE id LIKE 'm47-%'"))
            # Leaving ends the staff profile (NEX-790): the demo people work here again.
            conn.execute(text("UPDATE role_profiles SET effective_to = NULL WHERE id LIKE 'rp-ls-%-staff'"))
            conn.execute(text("DELETE FROM staff_employments WHERE id LIKE 'm47-%'"))
            conn.execute(text("DELETE FROM positions WHERE id LIKE 'm47-%'"))
        engine.dispose()


@pytest.mark.usefixtures("staff")
def test_reader_places(client: TestClient, kc: FakeKeycloak, staff: Engine) -> None:
    sign_in(client, kc)
    with staff.begin() as conn:
        assignments = conn.execute(
            text(
                "SELECT a.id,scope_kind,scope_target_id FROM role_assignments a "
                "JOIN users u ON u.id=a.user_id WHERE u.person_id='per-ls-priya'"
            )
        ).all()
        campus = conn.scalar(text("SELECT id FROM campuses WHERE institution_id='ins-ls' ORDER BY id LIMIT 1"))
        conn.execute(text("UPDATE positions SET campus_id=:c WHERE id='m47-pos-2'"), {"c": campus})
        original = conn.scalar(text("SELECT campus_id FROM role_profiles WHERE id='rp-ls-arjun-staff'"))
        conn.execute(text("UPDATE role_profiles SET campus_id=NULL WHERE id='rp-ls-arjun-staff'"))
        conn.execute(
            text("UPDATE role_assignments SET scope_kind='campus',scope_target_id=:c WHERE id=ANY(:ids)"),
            {"c": campus, "ids": [r.id for r in assignments]},
        )
    try:
        page = client.get(API + "positions?pageSize=1").json()
        assert page["total"] == 1 and page["items"][0]["id"] == "m47-pos-2"
        for path in ("staff-employments", "onboarding-tasks"):
            assert client.get(API + path).json()["total"] == 0
        assert client.get(API + "staff-employments/m47-emp").status_code == 404
        assert client.get(API + "onboarding-tasks?staffEmploymentId=m47-emp").status_code == 404
        with staff.begin() as conn:
            conn.execute(text("UPDATE role_profiles SET campus_id=:c WHERE id='rp-ls-arjun-staff'"), {"c": campus})
        assert client.get(API + "staff-employments/m47-emp").status_code == 200
        assert client.get(API + "onboarding-tasks?staffEmploymentId=m47-emp").json()["total"] == 1
    finally:
        with staff.begin() as conn:
            conn.execute(text("UPDATE role_profiles SET campus_id=:c WHERE id='rp-ls-arjun-staff'"), {"c": original})
            for row in assignments:
                conn.execute(
                    text("UPDATE role_assignments SET scope_kind=:k,scope_target_id=:t WHERE id=:id"),
                    {"id": row.id, "k": row.scope_kind, "t": row.scope_target_id},
                )


@pytest.mark.usefixtures("staff")
def test_reads_paging_filters_and_tenant_boundaries(client: TestClient, kc: FakeKeycloak) -> None:
    sign_in(client, kc)
    page = client.get(API + "positions", params={"pageSize": 1}).json()
    assert page["total"] == 2 and [row["id"] for row in page["items"]] == ["m47-pos"]
    assert page["items"][0]["createdAt"].endswith("Z") and page["items"][0]["campusId"] is None
    employments = client.get(API + "staff-employments").json()["items"]
    assert [row["id"] for row in employments] == ["m47-emp"]
    detail = client.get(API + "staff-employments/m47-emp").json()
    assert detail["bankAccountLast4"] == "1234" and detail["startDate"] == "2026-01-05"
    assert set(detail) == {
        "id", "tenantId", "staffProfileId", "positionId", "employeeNumber", "employmentType", "startDate", "endDate",
        "probationEndsOn", "status", "leftReason", "lineManagerStaffProfileId", "bankAccountLast4", "taxIdLast4",
        "createdAt", "updatedAt",
    }  # fmt: skip
    tasks = client.get(API + "onboarding-tasks", params={"staffEmploymentId": "m47-emp"}).json()
    assert [row["id"] for row in tasks["items"]] == ["m47-task"]
    for res in (
        client.get(API + "staff-employments/m47-emp-rv"),
        client.get(API + "onboarding-tasks", params={"staffEmploymentId": "m47-emp-rv"}),
    ):
        assert res.status_code == 404 and res.json()["error"]["code"] == "not_found"
    sign_in(client, kc, **TEACHER)
    assert client.get(API + "positions").status_code == 403
    assert (
        client.post(API + "positions/m47-pos/status", json={"status": "frozen"}, headers=csrf(client)).status_code
        == 403
    )


@pytest.mark.usefixtures("staff")
def test_position_transitions_validation_and_replay(client: TestClient, kc: FakeKeycloak, staff: Engine) -> None:
    sign_in(client, kc)
    url = API + "positions/m47-pos/status"
    missing = client.post(url, json={"status": "frozen"}, headers=csrf(client, None))
    assert missing.status_code == 400 and missing.json()["error"]["details"][0]["path"] == "Idempotency-Key"
    for body, path in (({"status": "gone"}, "status"), ({"status": "frozen", "x": 1}, "body"), ([], "body")):
        res = client.post(url, json=body, headers=csrf(client, f"bad-{path}-{len(body)}"))
        assert res.status_code == 422 and res.json()["error"]["details"][0]["path"] == path, res.text
    first = client.post(url, json={"status": "frozen"}, headers=csrf(client, "pos-1"))
    again = client.post(url, json={"status": "frozen"}, headers=csrf(client, "pos-1"))
    assert first.status_code == again.status_code == 200 and first.json() == again.json()
    assert first.json()["status"] == "frozen"
    assert client.post(url, json={"status": "closed"}, headers=csrf(client, "pos-2")).json()["status"] == "closed"
    reopen = client.post(url, json={"status": "open"}, headers=csrf(client, "pos-3"))
    assert reopen.status_code == 409 and reopen.json()["error"]["code"] == "conflict"
    other = client.post(API + "positions/m47-pos-rv/status", json={"status": "frozen"}, headers=csrf(client, "pos-4"))
    assert other.status_code == 404
    with staff.connect() as conn:
        audit = conn.execute(
            text("SELECT action, changes FROM audit_events WHERE target_id = 'm47-pos' ORDER BY seq")
        ).all()
    assert [row.action for row in audit] == ["m47.position.statusChanged"] * 2
    assert all(set(change) == {"field", "sensitive"} for row in audit for change in row.changes)


@pytest.mark.usefixtures("staff")
def test_employment_status_rules(client: TestClient, kc: FakeKeycloak, staff: Engine) -> None:
    sign_in(client, kc)
    url = API + "staff-employments/m47-emp/status"
    bare = client.post(url, json={"status": "left", "leftReason": None, "endDate": None}, headers=csrf(client, "e1"))
    assert bare.status_code == 422
    assert [d["path"] for d in bare.json()["error"]["details"]] == ["leftReason", "endDate"]
    early = {"status": "left", "leftReason": "resigned", "endDate": "2025-12-31"}
    assert client.post(url, json=early, headers=csrf(client, "e2")).json()["error"]["details"][0]["path"] == "endDate"
    back = client.post(
        url, json={"status": "onboarding", "leftReason": None, "endDate": None}, headers=csrf(client, "e3")
    )
    assert back.status_code == 409
    notice = client.post(
        url, json={"status": "on_notice", "leftReason": None, "endDate": None}, headers=csrf(client, "e4")
    )
    assert notice.status_code == 200 and notice.json()["status"] == "on_notice"
    left = client.post(
        url, json={"status": "left", "leftReason": "resigned", "endDate": "2026-06-30"}, headers=csrf(client, "e5")
    ).json()
    assert (left["status"], left["leftReason"], left["endDate"], left["probationEndsOn"]) == (
        "left",
        "resigned",
        "2026-06-30",
        "2026-06-30",
    )
    with staff.connect() as conn:
        rows = conn.execute(text("SELECT changes FROM audit_events WHERE target_id = 'm47-emp' ORDER BY seq")).all()
    assert [[c["field"] for c in row.changes] for row in rows] == [["status"], ["status", "leftReason", "endDate"]]
    assert "1234" not in str([row.changes for row in rows]) and "LS-001" not in str([row.changes for row in rows])


@pytest.mark.usefixtures("staff")
def test_onboarding_done_needs_own_staff_profile(client: TestClient, kc: FakeKeycloak) -> None:
    sign_in(client, kc)
    url = API + "onboarding-tasks/m47-task/done"
    done = client.post(url, json={}, headers=csrf(client, "t1"))
    assert done.status_code == 200, done.text
    assert done.json()["doneByStaffProfileId"] == "rp-ls-priya-staff" and done.json()["doneAt"].endswith("Z")
    assert client.post(url, json={}, headers=csrf(client, "t2")).status_code == 409
    assert (
        client.post(API + "onboarding-tasks/m47-task-rv/done", json={}, headers=csrf(client, "t3")).status_code == 404
    )


def test_module_switch_precedes_body(client: TestClient, kc: FakeKeycloak, test_db: DbUrls) -> None:
    sign_in(client, kc)
    engine = create_engine(test_db.owner_url)
    switch = text("UPDATE entitlements SET enabled = :on WHERE tenant_id = 'ten-ls' AND module_id = 'M47'")
    with engine.begin() as conn:
        conn.execute(switch, {"on": False})
    try:
        for res in (
            client.get(API + "positions"),
            client.post(API + "positions/x/status", content="{", headers=csrf(client)),
        ):
            assert res.status_code == 403 and res.json()["error"]["code"] == "module_disabled"
    finally:
        with engine.begin() as conn:
            conn.execute(switch, {"on": True})
        engine.dispose()


@pytest.mark.usefixtures("staff")
def test_rls_tenant_refs_and_last_four_only(test_db: DbUrls, staff: Engine) -> None:
    app = create_engine(test_db.app_url)
    with app.connect() as conn:
        conn.execute(text("SELECT set_config('app.tenant_id', 'ten-rv', false)"))
        for table in ("positions", "staff_employments", "onboarding_tasks"):
            ids = conn.execute(text(f"SELECT id FROM {table} WHERE id LIKE 'm47-%'")).scalars().all()  # noqa: S608
            assert all(row_id.endswith("-rv") for row_id in ids) and ids, table
        assert conn.execute(text("UPDATE positions SET status = 'frozen' WHERE id = 'm47-pos'")).rowcount == 0
        conn.rollback()
    app.dispose()
    # Tenant B cannot reference tenant A's position or employment (composite tenant-bound keys).
    foreign = {
        "id": "m47-x",
        "t": "ten-rv",
        "staff": "rp-rv-helen-staff",
        "pos": "m47-pos",
        "num": "RV-9",
        "last4": None,
    }
    with pytest.raises(IntegrityError), staff.begin() as conn:
        conn.execute(text(EMPLOYMENT), foreign)
    with pytest.raises(IntegrityError), staff.begin() as conn:
        conn.execute(text(TASK), {"id": "m47-x", "t": "ten-rv", "emp": "m47-emp"})
    with pytest.raises(IntegrityError), staff.begin() as conn:
        conn.execute(text("UPDATE staff_employments SET bank_account_last4 = '12a4' WHERE id = 'm47-emp'"))


def test_models_and_forced_rls(test_db: DbUrls) -> None:
    engine = create_engine(test_db.owner_url)
    with engine.connect() as conn:
        inspector = inspect(conn)
        for model in (Position, StaffEmployment, OnboardingTask):
            name = str(model.__tablename__)
            table = Base.metadata.tables[name]
            columns = {
                c["name"]: (c["type"].compile(dialect=conn.dialect), c["nullable"]) for c in inspector.get_columns(name)
            }
            assert columns == {c.name: (str(c.type.compile(dialect=conn.dialect)), c.nullable) for c in table.columns}
            assert not any("number" in c and "employee" not in c for c in columns), name  # no full bank or tax numbers
            assert {tuple(u["column_names"]) for u in inspector.get_unique_constraints(name)} == {
                tuple(c.name for c in u.columns) for u in table.constraints if isinstance(u, UniqueConstraint)
            }
            rls = conn.execute(
                text("SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE oid = to_regclass(:n)"),
                {"n": name},
            ).one()
            assert tuple(rls) == (True, True)
            assert conn.scalar(text("SELECT policyname FROM pg_policies WHERE tablename = :n"), {"n": name}) == (
                "tenant_isolation"
            )
    engine.dispose()
