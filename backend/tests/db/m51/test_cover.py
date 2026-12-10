"""M51 cover routes, computed loads and PostgreSQL invariants (NEX-445)."""

import secrets
from collections.abc import Iterator
from datetime import UTC, date, datetime

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, inspect, select, text
from sqlalchemy.exc import IntegrityError

from nexus.core.models import Base
from nexus.modules.m51.schemas import (
    CoverAssignmentOut,
    CoverFairnessRuleOut,
    CoverLoadOut,
    CoverProposalOut,
    CoverRequestOut,
)
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls, create_test_database, downgrade, drop_test_database, migrate
from tests.db.m51 import MONDAY, TIMETABLE_TABLES, seed_tenant
from tests.fake_keycloak import FakeKeycloak

API = "/api/v1/"
TEACHER = {"email": "arjun.mehta@littlesteps.example.edu", "sub": "kc-arjun"}
GUARDIAN = {"email": "sunita.rao@family.test", "sub": "kc-sunita"}
PRIYA, ARJUN, HELEN = "rp-ls-priya-staff", "rp-ls-arjun-staff", "rp-rv-helen-staff"
READ_ROUTES = ("cover-requests", "cover-requests/m51-ls-mon", "cover-assignments")
MANAGE_ROUTES = ("cover-proposals", "cover-fairness-rules", "cover-loads")
TABLES = tuple(
    Base.metadata.tables[name]
    for name in ("cover_requests", "cover_proposals", "cover_assignments", "cover_fairness_rules")
)


@pytest.fixture
def cover(test_db: DbUrls) -> Iterator[Engine]:
    engine = create_engine(test_db.owner_url)
    try:
        with engine.begin() as conn:
            seed_tenant(conn, "ls", PRIYA, ARJUN)
            seed_tenant(conn, "rv", HELEN, "rp-rv-tom-staff")
            conn.execute(
                text(
                    "INSERT INTO entitlements (tenant_id, module_id, enabled, source) "
                    "VALUES ('ten-ls', 'M51', true, 'plan')"
                )
            )
        yield engine
    finally:
        with engine.begin() as conn:
            conn.execute(text("DELETE FROM entitlements WHERE tenant_id = 'ten-ls' AND module_id = 'M51'"))
            for table in (*reversed(TABLES), *(Base.metadata.tables[name] for name in reversed(TIMETABLE_TABLES))):
                conn.execute(table.delete().where(table.c.id.like("m51-%")))
        engine.dispose()


def test_cover_routes(client: TestClient, kc: FakeKeycloak, cover: Engine) -> None:
    sign_in(client, kc)
    response = client.get(API + "cover-requests", params={"date": MONDAY.isoformat(), "pageSize": 1})
    assert response.status_code == 200
    page = response.json()
    assert (page["page"], page["pageSize"], page["total"]) == (1, 1, 1)
    row = page["items"][0]
    assert row["staffLeaveRequestId"] is None
    assert CoverRequestOut.model_validate(row).id == "m51-ls-mon"
    detail = client.get(API + "cover-requests/m51-ls-mon")
    assert detail.status_code == 200 and detail.json() == row

    filters = {"coverRequestId": " m51-ls-mon "}
    assignments = client.get(API + "cover-assignments", params=filters)
    assert assignments.status_code == 200
    assert [CoverAssignmentOut.model_validate(item).status for item in assignments.json()["items"]] == [
        "cancelled",
        "assigned",
    ]
    proposals = client.get(API + "cover-proposals", params=filters)
    assert proposals.status_code == 200 and proposals.json()["total"] == 1
    assert CoverProposalOut.model_validate(proposals.json()["items"][0]).ai_generated is True
    fairness = client.get(API + "cover-fairness-rules")
    assert fairness.status_code == 200 and fairness.json()["total"] == 1
    assert CoverFairnessRuleOut.model_validate(fairness.json()["items"][0]).exclude_staff_profile_ids == [PRIYA]

    for missing in ("missing", "m51-rv-mon"):
        response = client.get(API + f"cover-requests/{missing}")
        assert response.status_code == 404 and response.json()["error"]["code"] == "not_found"
        for route in ("cover-assignments", "cover-proposals"):
            response = client.get(API + route, params={"coverRequestId": missing})
            assert response.status_code == 404 and response.json()["error"]["code"] == "not_found"
    for route, field in (("cover-requests", "date"), ("cover-loads", "weekStart")):
        for invalid in ("2026-02-30", "2026-W50-1", "20261207"):
            response = client.get(API + route, params={field: invalid})
            assert response.status_code == 400 and response.json()["error"]["code"] == "invalid_request"


@pytest.mark.usefixtures("cover")
def test_weekly_loads(client: TestClient, kc: FakeKeycloak) -> None:
    sign_in(client, kc)
    response = client.get(API + "cover-loads")
    assert response.status_code == 200
    rows = [CoverLoadOut.model_validate(item) for item in response.json()["items"]]
    assert [(row.tenant_id, row.staff_profile_id, row.week_start, row.covers, row.minutes) for row in rows] == [
        ("ten-ls", ARJUN, MONDAY, 2, 75),
        ("ten-ls", ARJUN, date(2026, 12, 14), 1, 60),
    ]
    filtered = client.get(API + "cover-loads", params={"weekStart": MONDAY.isoformat()})
    assert filtered.status_code == 200 and filtered.json()["items"] == response.json()["items"][:1]
    non_monday = client.get(API + "cover-loads", params={"weekStart": "2026-12-08"})
    assert non_monday.status_code == 200 and non_monday.json()["total"] == 0
    past_end = client.get(API + "cover-loads", params={"page": 3, "pageSize": 1})
    assert past_end.status_code == 200 and past_end.json()["total"] == 2 and past_end.json()["items"] == []


def test_permissions_and_entitlement(client: TestClient, kc: FakeKeycloak, cover: Engine) -> None:
    sign_in(client, kc, **TEACHER)
    for route in READ_ROUTES:
        assert client.get(API + route).status_code == 200, route
    for route in MANAGE_ROUTES:
        assert client.get(API + route).status_code == 403, route
    sign_in(client, kc, **GUARDIAN)
    for route in (*READ_ROUTES, *MANAGE_ROUTES):
        assert client.get(API + route).status_code == 403, route
    sign_in(client, kc)
    switch = text("UPDATE entitlements SET enabled = :enabled WHERE tenant_id = 'ten-ls' AND module_id = 'M51'")
    with cover.begin() as conn:
        conn.execute(switch, {"enabled": False})
    try:
        for route in (*READ_ROUTES, *MANAGE_ROUTES):
            response = client.get(API + route)
            assert response.status_code == 403 and response.json()["error"]["code"] == "module_disabled", route
    finally:
        with cover.begin() as conn:
            conn.execute(switch, {"enabled": True})


@pytest.mark.usefixtures("cover")
def test_forced_rls_and_grants(test_db: DbUrls) -> None:
    app = create_engine(test_db.app_url)
    try:
        with app.connect() as conn:
            conn.execute(text("SELECT set_config('app.tenant_id', 'ten-ls', true)"))
            for table in TABLES:
                assert conn.scalars(select(table.c.tenant_id).distinct()).all() == ["ten-ls"]
                flags = conn.execute(
                    text(
                        "SELECT relrowsecurity, relforcerowsecurity, has_table_privilege(oid, 'SELECT'), "
                        "has_table_privilege(oid, 'UPDATE'), has_table_privilege(oid, 'INSERT'), "
                        "has_table_privilege(oid, 'DELETE') FROM pg_class WHERE oid = to_regclass(:name)"
                    ),
                    {"name": table.name},
                ).one()
                assert tuple(flags) == (True, True, True, True, table.name == "cover_assignments", False)
    finally:
        app.dispose()


def test_cover_constraints(cover: Engine) -> None:
    with cover.connect() as conn:
        request = conn.execute(select(TABLES[0]).where(TABLES[0].c.id == "m51-ls-mon")).one()
        period = request.periods[0]
        proposal = conn.execute(select(TABLES[1]).where(TABLES[1].c.id == "m51-ls-mon")).one()
    checks: dict[str, list[dict[str, object]]] = {
        "cover_requests": [
            {"institution_id": "ins-rv"},
            {"absent_staff_profile_id": HELEN},
            {"periods": []},
            {"periods": [False]},
            {"periods": [period, period]},
            {"periods": [{**period, "endsAt": "08:59"}]},
            {"periods": [{**period, "absenceReason": "restricted"}]},
            {"updated_at": datetime(2000, 1, 1, tzinfo=UTC)},
        ],
        "cover_proposals": [
            {"cover_request_id": "m51-rv-mon"},
            {"timetable_slot_id": "missing"},
            {"ai_generated": False},
            {"rank": 0},
            {"rank": 6},
            {"chosen_staff_profile_id": ARJUN},
            {"decided_at": proposal.created_at},
            {"decided_by_staff_profile_id": PRIYA},
            {"decision": "overridden", "decided_at": proposal.created_at, "decided_by_staff_profile_id": PRIYA},
            {"decision": "accepted", "decided_at": proposal.created_at},
            {"decision": "accepted", "decided_by_staff_profile_id": PRIYA},
            {
                "decision": "accepted",
                "decided_at": datetime(2000, 1, 1, tzinfo=UTC),
                "decided_by_staff_profile_id": PRIYA,
            },
            {"reasons": proposal.reasons * 2},
            {"reasons": [{"code": "free_period", "detail": "  "}]},
        ],
        "cover_assignments": [
            {"source": "proposal"},
            {"cover_proposal_id": "m51-ls-mon"},
            {"source": "proposal", "cover_proposal_id": "m51-rv-mon"},
        ],
        "cover_fairness_rules": [
            {"max_covers_per_week": 21},
            {"max_covers_per_week": 1},
            {"max_covers_per_day": 7, "max_covers_per_week": 7},
            {"protected_free_periods_per_day": 5},
            {"exclude_staff_profile_ids": [PRIYA, PRIYA]},
            {"exclude_staff_profile_ids": [str(index) for index in range(201)]},
            {"exclude_staff_profile_ids": ["x" * 129]},
        ],
    }
    for name, invalid_updates in checks.items():
        table = Base.metadata.tables[name]
        for values in invalid_updates:
            with pytest.raises(IntegrityError), cover.begin() as conn:
                conn.execute(table.update().where(table.c.id == "m51-ls-mon").values(values))

    assignments = Base.metadata.tables["cover_assignments"]
    with pytest.raises(IntegrityError), cover.begin() as conn:
        conn.execute(assignments.update().where(assignments.c.id == "m51-ls-cancelled").values(status="done"))
    rules = Base.metadata.tables["cover_fairness_rules"]
    with pytest.raises(IntegrityError), cover.begin() as conn:
        conn.execute(
            rules.insert().values(
                id="m51-ls-duplicate-rule",
                tenant_id="ten-ls",
                institution_id="ins-ls",
                max_covers_per_week=5,
                max_covers_per_day=2,
                protected_free_periods_per_day=1,
                exclude_staff_profile_ids=[],
                active=True,
                effective_from=MONDAY,
            )
        )


def test_cover_downgrade_and_upgrade(postgres: None) -> None:
    name = f"nexus_test_{secrets.token_hex(4)}"
    url, password = create_test_database(name)
    engine = create_engine(url)
    try:
        migrate(url, password)
        downgrade(url, password, "0078_appraisal")
        assert {table.name for table in TABLES}.isdisjoint(inspect(engine).get_table_names())
        assert "uq_staff_leave_requests_ref_tenant" not in {
            index["name"] for index in inspect(engine).get_indexes("staff_leave_requests")
        }
        migrate(url, password)
        assert {table.name for table in TABLES} <= set(inspect(engine).get_table_names())
    finally:
        engine.dispose()
        drop_test_database(name)
