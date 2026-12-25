"""Fee setup (NEX-806): heads, plans, concessions, clashes, places and the encrypted reason."""

from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from tests.db.auth_fixtures import sign_in
from tests.db.m18.test_fees import API, TEACHER, YEAR, csrf, guardian
from tests.db.m18.test_fees import fees as fees
from tests.db.m18.test_fees import m13_vault as m13_vault
from tests.fake_keycloak import FakeKeycloak

HEAD: dict[str, Any] = {
    "institutionId": "ins-ls",
    "code": "LAB",
    "name": "Lab fee",
    "taxRateBasisPoints": 1800,
    "refundable": False,
    "active": True,
}
PRIVATE = "Family hardship words"


def plan(head: str, **change: Any) -> dict[str, Any]:
    return {
        "institutionId": "ins-ls",
        "academicYearId": YEAR,
        "programId": None,
        "yearLevelId": None,
        "name": "Two terms",
        "currency": "INR",
        "lines": [{"feeHeadId": head, "amount": 5000}],
        "instalments": [
            {"code": "T1", "dueOn": "2026-06-01", "sharePercentBasisPoints": 6000},
            {"code": "T2", "dueOn": "2026-10-01", "sharePercentBasisPoints": 4000},
        ],
        **change,
    }


def concession(plan_id: str, **change: Any) -> dict[str, Any]:
    return {
        "learnerId": "m18-a",
        "feePlanId": plan_id,
        "kind": "merit",
        "mode": "fixed",
        "value": 5000,
        "reason": PRIVATE,
        "validFrom": "2026-04-01",
        "validTo": None,
        **change,
    }


@pytest.fixture
def clean(fees: Engine) -> Iterator[Engine]:
    try:
        yield fees
    finally:
        with fees.begin() as conn:
            conn.execute(text("DELETE FROM concessions WHERE tenant_id = 'ten-ls' AND id LIKE 'con\\_%'"))
            conn.execute(text("DELETE FROM fee_plans WHERE tenant_id = 'ten-ls' AND id LIKE 'fpl\\_%'"))
            conn.execute(text("DELETE FROM fee_heads WHERE tenant_id = 'ten-ls' AND id LIKE 'fhd\\_%'"))


class Api:
    def __init__(self, client: TestClient) -> None:
        self.client = client

    def __call__(self, method: str, path: str, body: Any, status: int) -> dict[str, Any]:
        res = self.client.request(method, API + path, json=body, headers=csrf(self.client))
        assert res.status_code == status, res.text
        return dict(res.json())

    def refused(self, method: str, path: str, body: Any, status: int) -> str:
        return str(self(method, path, body, status)["error"]["details"][0]["path"])


def test_heads_and_plans(client: TestClient, kc: FakeKeycloak, clean: Engine) -> None:
    sign_in(client, kc)
    api = Api(client)
    head = api("POST", "fee-heads", HEAD, 201)
    assert api.refused("POST", "fee-heads", {**HEAD, "code": "lab"}, 409) == "code"
    assert api.refused("PUT", f"fee-heads/{head['id']}", {**HEAD, "code": "tui"}, 409) == "code"
    assert api("PUT", f"fee-heads/{head['id']}", {**HEAD, "name": "Science lab"}, 200)["name"] == "Science lab"
    api("PUT", "fee-heads/nope", HEAD, 404)
    assert api.refused("POST", "fee-heads", {**HEAD, "code": "X", "institutionId": "ins-rv"}, 400) == "institutionId"

    made = api("POST", "fee-plans", plan(head["id"]), 201)
    assert [i["code"] for i in made["instalments"]] == ["T1", "T2"]
    path = f"fee-plans/{made['id']}"
    dates = [{**i, "dueOn": "2026-06-01"} for i in made["instalments"]]
    codes = [{**i, "code": c} for i, c in zip(made["instalments"], ("T1", "t1"), strict=True)]
    for change, field in (
        ({"instalments": made["instalments"][:1]}, "instalments"),
        ({"instalments": dates}, "instalments"),
        ({"instalments": codes}, "instalments"),
        ({"lines": made["lines"] * 2}, "lines"),
        ({"lines": [{"feeHeadId": "nope", "amount": 1}]}, "lines.0.feeHeadId"),
        ({"academicYearId": "nope"}, "academicYearId"),
        ({"programId": "nope"}, "programId"),
        ({"yearLevelId": "nope"}, "yearLevelId"),
    ):
        assert api.refused("PUT", path, plan(head["id"], **change), 400) == field, change
    # A head that is switched off stays in its plan but does not enter another one.
    api("PUT", f"fee-heads/{head['id']}", {**HEAD, "active": False}, 200)
    assert api("PUT", path, plan(head["id"], name="Renamed"), 200)["name"] == "Renamed"
    assert api.refused("POST", "fee-plans", plan(head["id"]), 400) == "lines.0.feeHeadId"
    with clean.connect() as conn:
        assert conn.scalar(text("SELECT count(*) FROM fee_invoices WHERE id LIKE 'm18-inv%'")) == 4


def test_concessions(client: TestClient, kc: FakeKeycloak, clean: Engine) -> None:
    sign_in(client, kc)
    api = Api(client)
    head = api("POST", "fee-heads", HEAD, 201)
    made = api("POST", "fee-plans", plan(head["id"]), 201)
    given = api("POST", "concessions", concession(made["id"]), 201)
    assert (given["reason"], given["approvedByStaffProfileId"]) == (PRIVATE, "rp-ls-priya-staff")
    for change, status, field in (
        ({}, 409, "validFrom"),
        ({"validTo": "2026-05-01", "kind": "merit"}, 409, "validFrom"),
        ({"kind": "other", "value": 5001}, 400, "value"),
        ({"kind": "other", "mode": "percent", "value": 10_001}, 400, "value"),
        ({"kind": "award_credit"}, 400, "kind"),
        ({"kind": "other", "learnerId": "nope"}, 400, "learnerId"),
        ({"kind": "other", "feePlanId": "nope"}, 400, "feePlanId"),
        ({"kind": "other", "validTo": "2026-03-01"}, 400, "validTo"),
    ):
        assert api.refused("POST", "concessions", concession(made["id"], **change), status) == field, change
    path = f"fee-plans/{made['id']}"
    assert api.refused("PUT", path, plan(head["id"], currency="USD"), 409) == "currency"
    assert api.refused("PUT", path, plan(head["id"], lines=[{"feeHeadId": head["id"], "amount": 1}]), 409) == "lines"

    end = f"concessions/{given['id']}/end"
    assert api.refused("POST", end, {"validTo": "2026-03-31"}, 400) == "validTo"
    assert api("POST", end, {"validTo": "2026-05-31"}, 200)["validTo"] == "2026-05-31"
    assert api.refused("POST", end, {"validTo": "2026-06-30"}, 409) == "validTo"
    api("POST", "concessions", concession(made["id"], validFrom="2026-06-01"), 201)
    with clean.connect() as conn:
        assert PRIVATE not in str(conn.execute(text("SELECT reason FROM concessions")).all())
        audits = conn.execute(text("SELECT action, changes::text FROM audit_events WHERE action LIKE 'm18.%'")).all()
    assert {"m18.feeHead.created", "m18.feePlan.created", "m18.concession.ended"} <= {a for a, _ in audits}
    assert PRIVATE not in str(audits)


def test_only_fee_staff_of_the_place(client: TestClient, kc: FakeKeycloak, clean: Engine) -> None:
    sign_in(client, kc)
    api = Api(client)
    head = api("POST", "fee-heads", HEAD, 201)
    select = "SELECT id, scope_kind, scope_target_id FROM role_assignments WHERE user_id = 'usr-ls-priya'"
    with clean.begin() as conn:
        before = conn.execute(text(select)).all()
        conn.execute(
            text(
                "UPDATE role_assignments SET scope_kind = 'campus', scope_target_id = 'cmp-ls-main' "
                "WHERE user_id = 'usr-ls-priya'"
            )
        )
    try:
        assert api.refused("POST", "fee-heads", {**HEAD, "code": "NEW"}, 400) == "institutionId"
        api("PUT", f"fee-heads/{head['id']}", HEAD, 404)
        api("PUT", "fee-plans/m18-plan", plan(head["id"]), 404)
        assert api.refused("POST", "concessions", concession("m18-plan"), 400) == "feePlanId"
        api("POST", "concessions/m18-con/end", {"validTo": "2026-05-31"}, 404)
    finally:
        with clean.begin() as conn:
            for row in before:
                conn.execute(
                    text("UPDATE role_assignments SET scope_kind = :k, scope_target_id = :t WHERE id = :id"),
                    {"k": row.scope_kind, "t": row.scope_target_id, "id": row.id},
                )
    sign_in(client, kc, **TEACHER)
    api("POST", "fee-heads", HEAD, 403)
    guardian(client, kc, clean)
    api("POST", "concessions", concession("m18-plan"), 403)
