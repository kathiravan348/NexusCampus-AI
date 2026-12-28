"""The institutions as customers of Nexus Control (NEX-925)."""

from datetime import date

import pytest

from nexus.control.settings import ControlSettings
from nexus.demo.control import customers
from nexus.demo.control.load import fixtures
from nexus.demo.control.plans import CATALOGUE, CUSTOMERS, LEADS, price, tax
from nexus.demo.run import INSTITUTIONS
from nexus.devtools import control_demo
from nexus.devtools.demo_stack import DemoRefused

DAYS = [date(2026, 12, 28), date(2027, 1, 1), date(2028, 2, 29), date(2027, 3, 31)]


def _settings(
    database: str = "nexus_control_demo", host: str = "127.0.0.1", environment: str = "dev"
) -> ControlSettings:
    address = f"postgresql+psycopg://someone:x@{host}:5432/{database}"
    return ControlSettings.model_validate(
        {"environment": environment, "database_url": address, "migrate_database_url": address}
    )


def test_the_guard_lets_only_the_demo_through() -> None:
    control_demo.guard(_settings())
    for refused in (
        _settings(database="nexus_control"),
        _settings(database="nexus_demo"),
        _settings(host="db.example.org"),
        _settings(environment="prod"),
    ):
        with pytest.raises(DemoRefused):
            control_demo.guard(refused)


def test_nothing_of_the_demo_can_leave_the_machine() -> None:
    env = control_demo.demo_environment(_settings(database="nexus_control"))
    for name in (
        "LAGO_API_KEY",
        "LAGO_WEBHOOK_KEY",
        "RAZORPAY_KEY_ID",
        "RAZORPAY_KEY_SECRET",
        "RAZORPAY_WEBHOOK_SECRET",
    ):
        assert env[f"NEXUS_CONTROL_{name}"] == ""
    assert env["NEXUS_VAULT_TOKEN"] == ""
    assert env["NEXUS_CONTROL_DATABASE_URL"].endswith("/nexus_control_demo")
    assert env["NEXUS_CONTROL_MIGRATE_DATABASE_URL"].endswith("/nexus_control_demo")


@pytest.mark.parametrize("today", DAYS)
def test_every_institution_is_a_customer_with_two_years(today: date) -> None:
    assert {c.key for c in CUSTOMERS} == set(INSTITUTIONS)
    rows = customers.rows(today)
    accounts = {row["id"]: row for row in rows["accounts"]}
    assert len(accounts) == len(CUSTOMERS) + len(LEADS)
    for customer in CUSTOMERS:
        years = customer.years(today)
        assert len(years) >= 2
        assert years[-1].starts_on <= today <= years[-1].ends_on
        assert (today - years[0].starts_on).days >= 729
        assert years[-1].learners == accounts[customer.id]["learner_count"] == INSTITUTIONS[customer.key].learners
        assert [y.learners for y in years] == sorted(y.learners for y in years)
        mine = [row for row in rows["contracts"] if row["account_id"] == customer.id]
        assert [row["status"] for row in mine] == ["ended"] * (len(years) - 1) + ["active"]
        sub = next(row for row in rows["subscriptions"] if row["account_id"] == customer.id)
        assert sub["current_period_start"] <= today.isoformat() <= sub["current_period_end"]
    assert {row["account_id"] for row in rows["contacts"]} == set(accounts)
    assert all(row["work_email"].endswith(".example.edu") for row in rows["contacts"])
    assert all(row["phone"].startswith("+910") for row in rows["contacts"])  # no number that can ring


@pytest.mark.parametrize("today", DAYS)
def test_quotes_add_up_and_use_the_price_list(today: date) -> None:
    quotes = customers.rows(today)["quotes"]
    assert len({row["number"] for row in quotes}) == len(quotes)
    for quote in quotes:
        assert quote["created_at"][:10] <= today.isoformat()
        assert quote["subtotal_minor"] == sum(line["amount_minor"] for line in quote["lines"])
        assert quote["total_minor"] == quote["subtotal_minor"] + tax(quote["subtotal_minor"])
        for line in quote["lines"]:
            assert line["item_id"] in CATALOGUE and line["unit_amount_minor"] == price(line["item_id"])
        if quote["status"] in ("draft", "sent"):
            assert quote["valid_until"] > today.isoformat()


def test_no_sample_customer_comes_along() -> None:
    data = fixtures(DAYS[0])
    assert {row["id"][:7] for row in data.accounts} == {"acc-tn-"}
    assert data.tickets == data.licences == data.commissions == data.offboarding_jobs == []
    assert [row["tenantCount"] for row in data.deployments] == [len(CUSTOMERS)]
