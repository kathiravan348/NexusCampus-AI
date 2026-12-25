"""Invoices of an instalment (NEX-807): sums, preview = post, no second bill, void, places and institutions in setup."""

import json
from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, text
from sqlalchemy.exc import DBAPIError

from nexus.modules.m18.billing import invoice_lines, part
from nexus.modules.m18.models import Concession, FeeHead, FeePlan
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.db.m18.test_fees import API, TEACHER, YEAR, guardian
from tests.db.m18.test_fees import fees as fees
from tests.db.m18.test_fees import m13_vault as m13_vault
from tests.db.m18.test_setup import Api
from tests.fake_keycloak import FakeKeycloak

INSTALMENTS = [
    {"code": "T1", "dueOn": "2026-06-01", "sharePercentBasisPoints": 3333},
    {"code": "T2", "dueOn": "2099-10-01", "sharePercentBasisPoints": 6667},
]


@pytest.fixture
def run(fees: Engine) -> Iterator[Engine]:
    """Plan `m18-plan` in two instalments and both learners placed in one class."""
    with fees.begin() as conn:
        conn.execute(
            text("UPDATE fee_plans SET instalments = CAST(:i AS jsonb) WHERE id = 'm18-plan'"),
            {"i": json.dumps(INSTALMENTS)},
        )
        conn.execute(
            text(
                "INSERT INTO programs (id, tenant_id, institution_id, code, name, kind, active) "
                "VALUES ('m18-pr', 'ten-ls', 'ins-ls', 'M18', 'Program', 'school_stage', true)"
            )
        )
        conn.execute(
            text(
                "INSERT INTO class_groups (id, tenant_id, institution_id, academic_year_id, program_id, kind, code, "
                "name) VALUES ('m18-cg', 'ten-ls', 'ins-ls', :y, 'm18-pr', 'group', 'M18', 'Group')"
            ),
            {"y": YEAR},
        )
        for learner in ("m18-a", "m18-b"):
            conn.execute(
                text(
                    "INSERT INTO enrolments (id, tenant_id, learner_id, academic_year_id, program_id, class_group_id, "
                    "status, effective_from) VALUES (:l || '-en', 'ten-ls', :l, :y, 'm18-pr', 'm18-cg', 'active', "
                    "'2026-01-01')"
                ),
                {"l": learner, "y": YEAR},
            )
    try:
        yield fees
    finally:
        with fees.begin() as conn:
            conn.execute(text("DELETE FROM fee_invoices WHERE fee_plan_id = 'm18-plan'"))
            for table in ("enrolments", "class_groups", "programs"):
                conn.execute(text(f"DELETE FROM {table} WHERE id LIKE 'm18-%'"))  # noqa: S608


def ask(**change: Any) -> dict[str, Any]:
    return {
        "feePlanId": "m18-plan",
        "instalmentCode": "T1",
        "classGroupId": "m18-cg",
        "learnerId": None,
        **change,
    }


def test_sums() -> None:
    assert sum(part(1000, a, b) for a, b in ((0, 3333), (3333, 6666), (6666, 10_000))) == 1000
    heads = {key: FeeHead(id=key, name=key, tax_rate_basis_points=rate) for key, rate in (("a", 1800), ("b", 0))}
    plan = FeePlan(lines=[{"feeHeadId": "a", "amount": 101}, {"feeHeadId": "b", "amount": 200}])
    given = [
        Concession(mode="percent", value=1000),
        Concession(mode="fixed", value=50),
        Concession(mode="fixed", value=20),
    ]
    a, b = invoice_lines(plan, heads, 0, 10_000, given)
    assert (a.amount, b.amount, a.discount + b.discount) == (101, 200, 10 + 20 + 70)
    assert a.tax == round((a.amount - a.discount) * 0.18)
    everything = [Concession(mode="percent", value=9000), Concession(mode="percent", value=9000)]
    assert all(
        line.discount == line.amount and line.tax == 0 for line in invoice_lines(plan, heads, 0, 5000, everything)
    )
    much = [Concession(mode="fixed", value=10**9)]
    assert all(line.discount == line.amount for line in invoice_lines(plan, heads, 0, 5000, much))


def test_preview_post_and_void(client: TestClient, kc: FakeKeycloak, run: Engine) -> None:
    sign_in(client, kc)
    api = Api(client)
    seen = api("POST", "fee-invoices/preview", ask(), 200)
    assert seen["dueOn"] == seen["issuedOn"]  # T1 was due in June, so it is due at once
    # 333 of 1000 is this instalment; learner A has 10 % off.
    assert {r["learnerId"]: (r["total"], r["billed"]) for r in seen["rows"]} == {
        "m18-a": (300, False),
        "m18-b": (333, False),
    }
    assert api.refused("POST", "fee-invoices", {**ask(), "count": 1, "total": 633}, 409) == "count"
    assert api.refused("POST", "fee-invoices", {**ask(), "count": 2, "total": 666}, 409) == "total"
    made = api("POST", "fee-invoices", {**ask(), "count": 2, "total": 633}, 201)["invoices"]
    numbers = [row["invoiceNumber"] for row in made]
    assert all(n.startswith("INV-") for n in numbers) and int(numbers[1][4:]) == int(numbers[0][4:]) + 1
    assert [row["total"] for row in made] == [300, 333] and {row["status"] for row in made} == {"issued"}

    assert all(r["billed"] for r in api("POST", "fee-invoices/preview", ask(), 200)["rows"])
    assert api.refused("POST", "fee-invoices", {**ask(), "count": 2, "total": 633}, 409) == "count"
    later = api("POST", "fee-invoices/preview", ask(instalmentCode="t2"), 200)
    assert (later["dueOn"], later["rows"][1]["total"]) == ("2099-10-01", 667)

    plan = next(p for p in client.get(API + "fee-plans").json()["items"] if p["id"] == "m18-plan")
    body = {k: v for k, v in plan.items() if k not in {"id", "tenantId", "createdAt", "updatedAt"}}
    body["instalments"] = [{**INSTALMENTS[0], "code": "X1"}, INSTALMENTS[1]]
    assert api.refused("PUT", "fee-plans/m18-plan", body, 409) == "instalments"

    assert api("POST", f"fee-invoices/{made[0]['id']}/void", None, 200)["status"] == "void"
    assert api.refused("POST", f"fee-invoices/{made[0]['id']}/void", None, 409) == "status"
    assert api.refused("POST", "fee-invoices/m18-inv2/void", None, 409) == "status"  # part paid
    api("POST", "fee-invoices/nope/void", None, 404)
    one = ask(classGroupId=None, learnerId="m18-a")
    assert [r["billed"] for r in api("POST", "fee-invoices/preview", one, 200)["rows"]] == [False]
    api("POST", "fee-invoices", {**one, "count": 1, "total": 300}, 201)


def test_refused_requests(client: TestClient, kc: FakeKeycloak, run: Engine, test_db: DbUrls) -> None:
    sign_in(client, kc)
    api = Api(client)
    for change, field in (
        ({"classGroupId": None}, "classGroupId"),
        ({"learnerId": "m18-a"}, "classGroupId"),
        ({"classGroupId": "nope"}, "classGroupId"),
        ({"classGroupId": None, "learnerId": "nope"}, "learnerId"),
        ({"feePlanId": "nope"}, "feePlanId"),
        ({"instalmentCode": "T9"}, "instalmentCode"),
    ):
        assert api.refused("POST", "fee-invoices/preview", ask(**change), 400) == field, change
    sign_in(client, kc, **TEACHER)
    api("POST", "fee-invoices/preview", ask(), 403)
    api("POST", "fee-invoices/m18-inv1/void", None, 403)
    app = create_engine(test_db.app_url)
    try:
        for statement in ("UPDATE fee_invoices SET fee_plan_id = NULL", "UPDATE fee_invoices SET lines = '[]'"):
            with pytest.raises(DBAPIError), app.begin() as conn:
                conn.execute(text("SELECT set_config('app.tenant_id', 'ten-ls', true)"))
                conn.execute(text(statement))
    finally:
        app.dispose()


def test_a_family_sees_nothing_while_the_institution_is_in_setup(
    client: TestClient, kc: FakeKeycloak, run: Engine
) -> None:
    sign_in(client, kc)
    api = Api(client)
    one = ask(classGroupId=None, learnerId="m18-a")
    made = api("POST", "fee-invoices", {**one, "count": 1, "total": 300}, 201)["invoices"][0]
    guardian(client, kc, run)

    def seen() -> bool:
        return made["id"] in client.get(API + "fee-invoices").text

    assert seen()
    with run.begin() as conn:
        live = conn.scalar(text("SELECT live_at FROM institutions WHERE id = 'ins-ls'"))
        conn.execute(text("UPDATE institutions SET live_at = NULL WHERE id = 'ins-ls'"))
    try:
        assert not seen()
    finally:
        with run.begin() as conn:
            conn.execute(text("UPDATE institutions SET live_at = :live WHERE id = 'ins-ls'"), {"live": live})
