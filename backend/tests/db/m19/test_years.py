"""Financial years (NEX-808): accounts, years, opening balances, closing and the lock on the books."""

import json
from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, text
from sqlalchemy.exc import DBAPIError

from nexus.modules.m19.closing import carried
from nexus.modules.m19.schemas import AccountBalance, ClosingCurrency
from tests.db.auth_fixtures import sign_in
from tests.db.conftest import DbUrls
from tests.db.m18.test_setup import Api
from tests.db.m19.test_accounting import API, ENTRY, TEACHER
from tests.db.m19.test_accounting import ledger as ledger
from tests.fake_keycloak import FakeKeycloak

YEAR = {"institutionId": "ins-ls", "name": "2026-27", "startsOn": "2026-04-01", "endsOn": "2026-10-31"}
NEXT = {**YEAR, "name": "2027-28", "startsOn": "2026-11-01", "endsOn": "2027-10-31"}
ACCOUNT = {
    "institutionId": "ins-ls",
    "code": "3001",
    "name": "Reserves",
    "kind": "equity",
    "parentId": None,
    "active": True,
}


@pytest.fixture
def campus_only(ledger: Engine) -> Iterator[None]:
    """Priya's rights reach one campus, not the books of the institution."""
    ask = text("SELECT id, scope_kind, scope_target_id FROM role_assignments WHERE user_id = 'usr-ls-priya'")
    put = text("UPDATE role_assignments SET scope_kind = :k, scope_target_id = :t WHERE id = :id")
    with ledger.begin() as conn:
        before = conn.execute(ask).all()
        for row in before:
            conn.execute(put, {"k": "campus", "t": "cmp-ls-main", "id": row.id})
    try:
        yield
    finally:
        with ledger.begin() as conn:
            for row in before:
                conn.execute(put, {"k": row.scope_kind, "t": row.scope_target_id, "id": row.id})


def lines(*rows: tuple[str, int]) -> list[dict[str, Any]]:
    return [{"accountId": account, "debit": max(value, 0), "credit": max(-value, 0)} for account, value in rows]


def test_accounts(client: TestClient, kc: FakeKeycloak, ledger: Engine) -> None:
    sign_in(client, kc)
    api = Api(client)
    top = api("POST", "ledger-accounts", ACCOUNT, 201)
    assert api.refused("POST", "ledger-accounts", ACCOUNT, 409) == "code"
    child = api("POST", "ledger-accounts", {**ACCOUNT, "code": "3002", "parentId": top["id"]}, 201)
    path = f"ledger-accounts/{top['id']}"
    assert api.refused("PUT", path, {**ACCOUNT, "parentId": child["id"]}, 400) == "parentId"  # a circle
    assert api.refused("PUT", path, {**ACCOUNT, "parentId": "m19-cash"}, 400) == "parentId"  # another kind
    assert api.refused("PUT", path, {**ACCOUNT, "kind": "asset"}, 409) == "kind"  # has an account below
    assert api.refused("PUT", path, {**ACCOUNT, "institutionId": "ins-rv"}, 400) == "institutionId"
    assert api("PUT", path, {**ACCOUNT, "name": "Funds", "active": False}, 200)["name"] == "Funds"
    cash = {**ACCOUNT, "code": "1001", "name": "Cash", "kind": "expense"}
    assert api.refused("PUT", "ledger-accounts/m19-cash", cash, 409) == "kind"  # used by an entry
    api("PUT", "ledger-accounts/nope", ACCOUNT, 404)


def test_years_and_opening(client: TestClient, kc: FakeKeycloak, ledger: Engine) -> None:
    sign_in(client, kc)
    api = Api(client)
    api("POST", "journal-entries", {**ENTRY, "postedOn": "2020-01-01"}, 201)  # no years yet: as before
    for change in ({"endsOn": "2026-04-01"}, {"endsOn": "2028-03-31"}):
        assert api.refused("POST", "financial-years", {**YEAR, **change}, 400) == "endsOn"
    assert api.refused("POST", "financial-years", {**YEAR, "institutionId": "ins-rv"}, 400) == "institutionId"
    year = api("POST", "financial-years", YEAR, 201)
    assert (year["status"], year["openingCurrencies"], year["closedAt"]) == ("open", [], None)
    assert api.refused("POST", "financial-years", {**NEXT, "startsOn": "2026-10-31"}, 409) == "startsOn"
    assert api.refused("POST", "journal-entries", {**ENTRY, "postedOn": "2020-01-01"}, 409) == "postedOn"
    api("POST", "journal-entries", ENTRY, 201)

    equity = api("POST", "ledger-accounts", ACCOUNT, 201)["id"]
    path = f"financial-years/{year['id']}"
    body = {"currency": "INR", "lines": lines(("m19-cash", 1000), (equity, -1000))}
    for bad, field in (
        ({"lines": lines(("m19-cash", 1000), (equity, -900))}, "lines"),
        ({"lines": lines(("m19-cash", 1000), ("m19-cash", -1000))}, "lines"),
        ({"lines": lines(("m19-cash", 1000), ("m19-fees", -1000))}, "lines.1.accountId"),
    ):
        assert api.refused("POST", f"{path}/opening-balances", {**body, **bad}, 400) == field
    entry = api("POST", f"{path}/opening-balances", body, 201)
    assert (entry["postedOn"], entry["reference"]) == ("2026-04-01", "OPENING 2026-27")
    assert api.refused("POST", f"{path}/opening-balances", body, 409) == "currency"
    assert api.refused("PUT", path, {**YEAR, "startsOn": "2026-04-02"}, 409) == "startsOn"
    assert api("PUT", path, {**YEAR, "name": "FY 27"}, 200)["openingCurrencies"] == ["INR"]
    assert [row["name"] for row in client.get(API + "financial-years").json()["items"]] == ["FY 27"]


def test_close_carries_forward_and_locks(client: TestClient, kc: FakeKeycloak, ledger: Engine, test_db: DbUrls) -> None:
    sign_in(client, kc)
    api = Api(client)
    equity = api("POST", "ledger-accounts", ACCOUNT, 201)["id"]
    year = api("POST", "financial-years", YEAR, 201)["id"]
    api(
        "POST",
        f"financial-years/{year}/opening-balances",
        {"currency": "INR", "lines": lines(("m19-cash", 1000), (equity, -1000))},
        201,
    )
    api("POST", "journal-entries", ENTRY, 201)
    api("POST", "journal-entries", {**ENTRY, "currency": "USD"}, 201)
    path = f"financial-years/{year}"
    seen = api("GET", f"{path}/closing", None, 200)
    assert (seen["entryCount"], seen["nextYearId"], seen["earlierYearOpen"]) == (4, None, False)
    by_currency = {row["currency"]: row for row in seen["currencies"]}
    inr = by_currency["INR"]
    # The seeded entry of 1 May adds 1 to cash and income.
    assert (inr["debit"], inr["credit"], inr["income"], inr["result"]) == (1501, 1501, 501, 501)
    assert {r["accountId"]: r["balance"] for r in inr["accounts"]} == {"m19-cash": 1501, equity: -1000}

    body = {"entryCount": 4, "resultAccountId": equity}
    assert api.refused("POST", f"{path}/close", body, 409) == "nextYearId"
    following = api("POST", "financial-years", NEXT, 201)["id"]
    assert api.refused("POST", f"financial-years/{following}/close", body, 409) == "earlierYearOpen"
    assert api.refused("POST", f"{path}/close", {**body, "entryCount": 3}, 409) == "entryCount"
    assert api.refused("POST", f"{path}/close", {**body, "resultAccountId": None}, 400) == "resultAccountId"
    assert api.refused("POST", f"{path}/close", {**body, "resultAccountId": "m19-cash"}, 400) == "resultAccountId"
    # Opening balances that are there already must be the same as the closing.
    wrong = {"currency": "USD", "lines": lines(("m19-cash", 400), (equity, -400))}
    api("POST", f"financial-years/{following}/opening-balances", wrong, 201)
    assert api.refused("POST", f"{path}/close", body, 409) == "currencies"
    with ledger.begin() as conn:
        conn.execute(text("DELETE FROM journal_entries WHERE opening_year_id = :y"), {"y": following})
    right = {"currency": "USD", "lines": lines(("m19-cash", 500), (equity, -500))}
    api("POST", f"financial-years/{following}/opening-balances", right, 201)

    with ledger.begin() as conn:  # a year that still runs
        conn.execute(text("UPDATE financial_years SET ends_on = '2027-08-31' WHERE id = :y"), {"y": year})
    assert api("GET", f"{path}/closing", None, 200)["ended"] is False
    assert api.refused("POST", f"{path}/close", body, 409) == "ended"
    with ledger.begin() as conn:
        conn.execute(text("UPDATE financial_years SET ends_on = '2026-10-31' WHERE id = :y"), {"y": year})

    closed = api("POST", f"{path}/close", body, 200)
    assert closed["status"] == "closed" and closed["closedAt"]
    after = api("GET", f"financial-years/{following}/closing", None, 200)
    opened = {row["currency"]: {r["accountId"]: r["balance"] for r in row["accounts"]} for row in after["currencies"]}
    assert opened == {"INR": {"m19-cash": 1501, equity: -1501}, "USD": {"m19-cash": 500, equity: -500}}

    assert api.refused("POST", "journal-entries", ENTRY, 409) == "postedOn"
    assert api.refused("POST", f"{path}/close", body, 409) == "status"
    assert api.refused("GET", f"{path}/closing", None, 409) == "status"
    assert api.refused("PUT", path, {**YEAR, "endsOn": "2026-10-30"}, 409) == "status"
    before = {**YEAR, "startsOn": "2025-04-01", "endsOn": "2026-03-31"}
    assert api.refused("POST", "financial-years", before, 409) == "startsOn"
    app = create_engine(test_db.app_url)
    insert = (
        "INSERT INTO journal_entries (id, tenant_id, institution_id, posted_on, reference, currency, lines, source) "
        "VALUES ('m19-late', 'ten-ls', 'ins-ls', '2026-06-01', 'X', 'INR', CAST(:l AS jsonb), 'fees')"
    )
    try:
        with pytest.raises(DBAPIError, match="closed"), app.begin() as conn:
            conn.execute(text("SELECT set_config('app.tenant_id', 'ten-ls', true)"))
            conn.execute(text(insert), {"l": json.dumps(ENTRY["lines"])})
        with pytest.raises(DBAPIError), app.begin() as conn:
            conn.execute(text("SELECT set_config('app.tenant_id', 'ten-ls', true)"))
            conn.execute(text("UPDATE financial_years SET institution_id = 'ins-rv'"))
    finally:
        app.dispose()


def test_other_places_and_people(client: TestClient, kc: FakeKeycloak, ledger: Engine, campus_only: None) -> None:
    sign_in(client, kc)
    api = Api(client)
    assert api.refused("POST", "financial-years", YEAR, 400) == "institutionId"
    assert api.refused("POST", "ledger-accounts", ACCOUNT, 400) == "institutionId"
    assert api.refused("POST", "journal-entries", ENTRY, 400) == "institutionId"
    api("PUT", "ledger-accounts/m19-cash", ACCOUNT, 404)
    assert client.get(API + "financial-years").json()["total"] == 0
    sign_in(client, kc, **TEACHER)
    api("POST", "financial-years", YEAR, 403)
    api("GET", "financial-years", None, 403)


def test_a_result_that_empties_an_account() -> None:
    row = ClosingCurrency(
        currency="INR",
        debit=5,
        credit=5,
        income=0,
        expense=5,
        result=-5,
        accounts=[AccountBalance(account_id="cash", balance=0), AccountBalance(account_id="own", balance=-5)],
        next_year_has_opening=False,
    )
    assert carried(row, "own") == {}
