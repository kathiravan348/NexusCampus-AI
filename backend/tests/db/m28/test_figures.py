"""The first figures of a home (NEX-853) and the older totals: module rights, places, periods and missing registers."""

from datetime import date
from typing import Any

from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from nexus.modules.m28.home_leader import months_back
from tests.db.auth_fixtures import sign_in
from tests.db.m28.test_homes import TEACHER, guardian, homes, m13_vault
from tests.fake_keycloak import FakeKeycloak

__all__ = ["homes", "m13_vault"]
URL = "/api/v1/me/figures"
READS = ["m12.admissions.read", "m13.learner.read", "m17.attendance.read", "m18.fees.read", "m28.dashboards.read"]


def home_of(client: TestClient, code: str) -> dict[str, dict[str, Any]]:
    answer = client.get(URL)
    assert answer.status_code == 200, answer.text
    found = next((home for home in answer.json()["homes"] if home["home"] == code), None)
    return {} if found is None else {row["code"]: row for row in found["figures"] + found["series"]}


def test_months_back() -> None:
    assert months_back(date(2026, 1, 31), 0) == date(2026, 1, 1)
    assert months_back(date(2026, 1, 31), 1) == date(2025, 12, 1)
    assert months_back(date(2026, 3, 31), 14) == date(2025, 1, 1)


def test_only_leaders_get_the_leader_home(client: TestClient, kc: FakeKeycloak, homes: Engine) -> None:
    assert client.get(URL).status_code == 401
    guardian(client, kc, homes)
    assert client.get(URL).json()["homes"] == []
    sign_in(client, kc, **TEACHER)
    assert home_of(client, "leader") == {}
    sign_in(client, kc)
    figures = home_of(client, "leader")
    assert figures["feesOverdue"] | {"value": 100, "currency": "INR"} == figures["feesOverdue"]
    assert figures["applications"]["unit"] == "count" and figures["applications"]["currency"] is None

    switch = "UPDATE entitlements SET enabled = :e, source = :s WHERE tenant_id = 'ten-ls' AND module_id = 'M18'"
    with homes.begin() as conn:
        row = conn.execute(
            text("SELECT enabled, source FROM entitlements WHERE tenant_id = 'ten-ls' AND module_id = 'M18'")
        ).one()
        conn.execute(text(switch), {"e": False, "s": "plan"})
    try:
        assert not {"feesMonth", "feesOverdue", "feesMonths"} & set(home_of(client, "leader"))
        totals = [kpi["code"] for kpi in client.get("/api/v1/dashboards/kpis").json()]
        assert totals == ["attendance", "admissions", "learners"]
    finally:
        with homes.begin() as conn:
            conn.execute(text(switch), {"e": row.enabled, "s": row.source})


def test_module_figures_are_for_staff_and_modules_that_are_on(
    client: TestClient, kc: FakeKeycloak, homes: Engine
) -> None:
    guardian(client, kc, homes)
    nothing = client.get("/api/v1/module-figures/M18").json()
    assert (nothing["moduleId"], nothing["figures"], nothing["series"]) == ("M18", [], [])
    sign_in(client, kc)
    fees = client.get("/api/v1/module-figures/M18").json()
    home = home_of(client, "leader")
    assert next(row for row in fees["figures"] if row["code"] == "feesOverdue") == home["feesOverdue"]
    switch = "UPDATE entitlements SET enabled = :e, source = :s WHERE tenant_id = 'ten-ls' AND module_id = 'M18'"
    with homes.begin() as conn:
        row = conn.execute(
            text("SELECT enabled, source FROM entitlements WHERE tenant_id = 'ten-ls' AND module_id = 'M18'")
        ).one()
        conn.execute(text(switch), {"e": False, "s": "plan"})
    try:
        assert client.get("/api/v1/module-figures/M18").json()["figures"] == []
    finally:
        with homes.begin() as conn:
            conn.execute(text(switch), {"e": row.enabled, "s": row.source})
