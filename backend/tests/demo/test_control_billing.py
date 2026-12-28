"""Two years of billing in the Nexus Control demo (NEX-926)."""

from collections import Counter, defaultdict
from datetime import date
from typing import Any

import pytest
from pydantic import BaseModel

from nexus.demo.control import billing, customers, usage
from nexus.demo.control.load import fixtures
from nexus.demo.control.plans import BEHIND, CUSTOMERS, tax

DAYS = [date(2026, 12, 28), date(2027, 1, 1), date(2027, 3, 16), date(2028, 2, 29)]


def _by_customer(rows: list[dict[str, Any]]) -> dict[str, list[dict[str, Any]]]:
    found = defaultdict(list)
    for row in rows:
        found[row["account_id"]].append(row)
    return found


@pytest.mark.parametrize("today", DAYS)
def test_invoices_add_up_and_run_on_without_a_gap(today: date) -> None:
    invoices = billing.rows(today)["invoices"]
    numbers = defaultdict(list)
    for row in invoices:
        assert row["subtotal_minor"] == sum(line["amount_minor"] for line in row["lines"])
        assert row["total_minor"] == row["subtotal_minor"] + tax(row["subtotal_minor"])
        assert row["issue_date"] <= today.isoformat()
        numbers[row["issue_date"][:4]].append(int(row["number"][-5:]))
    assert all(found == list(range(1, len(found) + 1)) for found in numbers.values())
    mine = _by_customer(invoices)
    for customer in CUSTOMERS:
        months = [row["issue_date"] for row in mine[customer.id]]
        assert months[0] == customer.since(today).isoformat()  # nothing before the contract
        assert (
            len(months)
            == len(set(months))
            == (len(customer.years(today)) if customer.period == "annual" else customer.months + 1)
        )


@pytest.mark.parametrize("today", DAYS)
def test_a_paid_invoice_has_one_good_payment(today: date) -> None:
    rows = billing.rows(today)
    good = {row["invoice_id"]: row for row in rows["payments"] if row["status"] == "succeeded"}
    assert len(good) == sum(row["status"] == "succeeded" for row in rows["payments"])
    late = 0
    for invoice in rows["invoices"]:
        assert (invoice["id"] in good) == (invoice["status"] == "paid")
        if payment := good.get(invoice["id"]):
            assert payment["amount_minor"] == invoice["total_minor"]
            assert invoice["issue_date"] <= invoice["paid_at"][:10] < today.isoformat()
            assert payment["method"] != "upi" or payment["amount_minor"] <= billing.UPI_LIMIT
            late += invoice["paid_at"][:10] > invoice["due_date"]
    assert 0.07 < late / len(good) < 0.23
    assert len({row["gateway_ref"] for row in rows["payments"]}) == len(rows["payments"])


@pytest.mark.parametrize("today", DAYS)
def test_one_customer_is_behind_and_the_reminder_names_the_sum(today: date) -> None:
    rows = billing.rows(today)
    overdue = [row for row in rows["invoices"] if row["status"] == "overdue"]
    assert [row["account_id"] for row in overdue] == [f"acc-tn-{BEHIND}"] * 2
    reminders = {row["account_id"]: row for row in rows["dunning"]}
    assert reminders[f"acc-tn-{BEHIND}"]["overdue_minor"] == sum(row["total_minor"] for row in overdue)
    assert Counter(row["stage"] for row in rows["dunning"]) == {"none": 9, "reminder_2": 1}
    subs = customers.rows(today)["subscriptions"]
    assert [row["account_id"] for row in subs if row["status"] == "past_due"] == [f"acc-tn-{BEHIND}"]
    renewed = next(c for c in CUSTOMERS if c.just_renewed)
    assert _by_customer(rows["invoices"])[renewed.id][-1]["status"] == "open"


@pytest.mark.parametrize("today", DAYS)
def test_credit_notes_are_smaller_than_their_invoice(today: date) -> None:
    rows = billing.rows(today)
    totals = {row["id"]: row for row in rows["invoices"]}
    assert len(rows["credit_notes"]) == 2
    for note in rows["credit_notes"]:
        assert 0 < note["amount_minor"] < totals[note["invoice_id"]]["total_minor"]
        assert totals[note["invoice_id"]]["issue_date"] < note["issued_at"][:10] < today.isoformat()


@pytest.mark.parametrize("today", DAYS)
def test_income_equals_the_active_plans(today: date) -> None:
    figures = usage.rows(today)["metrics"]
    assert len(figures) >= 25 and figures[-1]["month"] == f"{today:%Y-%m}"
    contracts = [row for row in customers.rows(today)["contracts"] if row["status"] == "active"]
    assert figures[-1]["mrr_minor"] == sum(row["value_minor"] for row in contracts) // 12
    assert sum(row["new_accounts"] for row in figures) == figures[-1]["active_accounts"] == len(CUSTOMERS)


@pytest.mark.parametrize("today", DAYS)
def test_use_covers_two_years_and_passes_a_limit_once(today: date) -> None:
    rows = usage.rows(today)["usage"]
    assert len(rows) >= len(CUSTOMERS) * 5 * 23
    assert len({row["id"] for row in rows}) == len(rows)
    over = [row for row in rows if row["cap"] is not None and row["quantity"] > row["cap"]]
    assert [(row["account_id"], row["metric"]) for row in over] == [("acc-tn-academy", "messages")]


@pytest.mark.parametrize("today", DAYS)
def test_every_row_fits_the_contracts_of_nexus_control(today: date) -> None:
    from nexus.control import accounts, analytics, commercial, support

    data = fixtures(today)
    models: dict[str, type[BaseModel]] = {"tickets": support.SupportTicket}
    models.update({key: model for key, _, model in accounts.SEED_TABLES})
    models.update({key: model for key, _, model, _ in commercial.SEED_TABLES})
    models.update({key: model for key, _, model, _ in analytics.SEED_TABLES})
    for key, model in models.items():
        for row in getattr(data, key):
            model.model_validate(row)
