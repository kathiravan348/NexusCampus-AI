"""Opening balances of families and the totals to compare with the old system (NEX-809)."""

import base64
from collections.abc import Callable, Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, text

from tests.db.auth_fixtures import sign_in
from tests.db.m09.test_import_jobs import API, INPUT, csrf
from tests.db.m09.test_import_jobs import imports as imports
from tests.db.m18.test_billing import run as run
from tests.db.m18.test_fees import YEAR
from tests.db.m18.test_fees import fees as fees
from tests.db.m18.test_fees import m13_vault as m13_vault
from tests.fake_keycloak import FakeKeycloak

FIELDS = ["invoiceNumber", "learnerNumber", "feeHeadCode", "amountMinor", "currency", "dueOn"]
COMPARE = "/api/v1/import-comparison"


@pytest.fixture
def old(run: Engine) -> Iterator[dict[str, str]]:
    """Two learners in class `m18-cg` and one fee head, from the invoice tests."""
    with run.connect() as conn:
        learner = conn.scalar(text("SELECT learner_number FROM learners WHERE id = 'm18-a'"))
        head = conn.scalar(text("SELECT code FROM fee_heads WHERE id LIKE 'm18-%' AND active ORDER BY id LIMIT 1"))
    yield {"learner": str(learner), "year": YEAR, "head": str(head)}
    with run.begin() as conn:
        conn.execute(text("DELETE FROM fee_invoices WHERE invoice_number LIKE 'OLD-809-%'"))


def upload(client: TestClient, headers: dict[str, str], rows: list[str]) -> tuple[str, dict[str, Any]]:
    job = client.post(API, headers=headers, json={**INPUT, "entity": "fee_balance"}).json()["id"]
    raw = "\n".join([",".join(FIELDS), *rows])
    data = {"content": base64.b64encode(raw.encode()).decode()}
    checked = client.post(f"{API}/{job}/preview", headers=headers, json={**data, "headers": FIELDS, "targets": FIELDS})
    assert checked.status_code == 200, checked.text
    return f"{API}/{job}/apply", data


def owed(answer: dict[str, Any], currency: str = "INR") -> int:
    return sum(b["amount"] for row in answer["classes"] for b in row["balances"] if b["currency"] == currency)


def test_opening_balances(client: TestClient, kc: FakeKeycloak, imports: Engine, old: dict[str, str]) -> None:
    sign_in(client, kc)
    h = csrf(client)
    who, head = old["learner"], old["head"]
    before = client.get(COMPARE, params={"academicYearId": old["year"]})
    assert before.status_code == 200, before.text
    assert before.json()["balancesShown"] is True
    rows = [
        f"OLD-809-1,{who},{head},150050,INR,2026-06-30",
        f"OLD-809-2,{who},{head.lower()},2500,INR,2099-01-31",
        f"old-809-1,{who},{head},1,INR,2026-06-30",  # the number twice
        f"OLD-809-3,{who},{head},0,INR,2026-06-30",
        f"OLD-809-4,{who},NOHEAD,5,INR,2026-06-30",
        f"OLD-809-5,NOBODY,{head},5,INR,2026-06-30",
        f"OLD-809-6,{who},{head},5,ZZZ,2026-06-30",
    ]
    path, data = upload(client, h, rows)
    seen = client.post(path, headers=h, json=data).json()
    assert seen["accepted"] == [2, 3]
    codes = {item["rowNumber"]: item["code"] for item in seen["issues"]}
    assert codes == {4: "duplicate", 5: "invalid", 6: "reference", 7: "reference", 8: "reference"}
    assert client.post(path, headers=h, json={**data, "accept": [2, 3]}).status_code == 200

    with imports.connect() as conn:
        saved = conn.execute(
            text("SELECT * FROM fee_invoices WHERE invoice_number LIKE 'OLD-809-%' ORDER BY invoice_number")
        ).all()
        audited = conn.scalars(
            text("SELECT target_id FROM audit_events WHERE action = 'm18.feeInvoice.imported'")
        ).all()
    assert {row.id for row in saved} <= set(audited)
    assert [(row.total, row.paid, row.status) for row in saved] == [(150050, 0, "issued"), (2500, 0, "issued")]
    assert saved[0].issued_on == saved[0].due_on and saved[1].issued_on < saved[1].due_on
    after = client.get(COMPARE, params={"academicYearId": old["year"]}).json()
    assert owed(after) == owed(before.json()) + 152550

    again, same = upload(client, h, rows[:2])
    assert client.post(again, headers=h, json=same).json()["accepted"] == []


def test_comparison(client: TestClient, kc: FakeKeycloak, imports: Engine, old: dict[str, str]) -> None:
    get: Callable[..., Any] = lambda year: client.get(COMPARE, params={"academicYearId": year})  # noqa: E731
    assert get(old["year"]).status_code == 401
    sign_in(client, kc)
    answer = get(old["year"]).json()
    with imports.connect() as conn:
        sizes = conn.execute(
            text(
                "SELECT class_group_id, count(DISTINCT learner_id) FROM enrolments "
                "WHERE academic_year_id = :y AND status = 'active' GROUP BY 1"
            ),
            {"y": old["year"]},
        ).all()
        foreign = conn.scalar(text("SELECT id FROM academic_calendars WHERE tenant_id = 'ten-rv' LIMIT 1"))
        names = conn.scalars(text("SELECT legal_name FROM people WHERE tenant_id = 'ten-ls'")).all()
    listed = {row["classGroupId"]: row["learners"] for row in answer["classes"] if row["classGroupId"]}
    assert {key: size for key, size in listed.items() if size} == {row[0]: row[1] for row in sizes}
    assert not [name for name in names if name in str(answer)]
    assert get(foreign).status_code == 404
    assert get("unknown").status_code == 404
    assert client.get(COMPARE).status_code in (400, 422)

    revoke = "DELETE FROM role_permissions WHERE tenant_id = 'ten-ls' AND permission_code = :c RETURNING *"
    for code, status in (("m18.fees.read", 200), ("m09.import.manage", 403)):
        with imports.begin() as conn:
            taken = [dict(row) for row in conn.execute(text(revoke), {"c": code}).mappings()]
        try:
            refused = get(old["year"])
            assert refused.status_code == status
            if status == 200:
                assert refused.json()["balancesShown"] is False
                assert not [row for row in refused.json()["classes"] if row["balances"]]
        finally:
            with imports.begin() as conn:
                for row in taken:
                    columns = ", ".join(row)
                    values = ", ".join(f":{name}" for name in row)
                    conn.execute(text(f"INSERT INTO role_permissions ({columns}) VALUES ({values})"), row)  # noqa: S608
