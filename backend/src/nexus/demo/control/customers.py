"""Customers, contacts, notes, contracts, subscriptions and quotes of the Nexus Control demo (NEX-925)."""

import random
from collections.abc import Iterable
from datetime import date, datetime, time, timedelta
from typing import Any

from nexus.control.staff import utc_text
from nexus.demo.calendar import INDIA, add_months
from nexus.demo.control.plans import AI_PLUS, BEHIND, CUSTOMERS, LEADS, SLA, Customer, Lead, price, tax
from nexus.demo.names import MEN, WOMEN, with_initial
from nexus.demo.people import phone

Rows = dict[str, list[dict[str, Any]]]
SALES, SETUP, BILLING = "stf-0011", "stf-0023", "stf-0013"
CONTACTS = {
    "ey": (("executive", "correspondent"), ("billing", "accounts.office")),
    "": (("executive", "correspondent"), ("billing", "accounts.office"), ("technical", "it")),
    "he": (("executive", "registrar"), ("billing", "finance.office"), ("technical", "it"), ("dpo", "privacy")),
}
NOTES = {
    "nursery": "Pays by UPI on the first days of the month. Asked for the diary in Tamil only.",
    "matric": "The Correspondent would recommend us to two other Matric schools in Madurai.",
    "cbse": "Wants one invoice a year in the month of the fee collection.",
    "wings": "Four wings on one contract. The office prefers a call before any change to the bus module.",
    "polytechnic": "Uses few modules so far; a training for the workshop staff is planned.",
    "arts": "Renewed for a third year. Shift II will use the timetable from next term.",
    "engineering": "Uses AI Plus for placement letters. Interested in more credits before the season.",
    "nursing": "Two months are not paid. The finance office waits for a grant and asked for time.",
    "academy": "Message volume is high in the weeks of the mock tests.",
    "university": "All four faculties are live. Asks for a yearly review with the Registrar.",
}


def stamp(day: date, hour: int = 11, minute: int = 0) -> str:
    """A moment in India as the contracts write it."""
    return utc_text(datetime.combine(day, time(hour, minute), INDIA))


def account(customer: Customer, today: date) -> dict[str, Any]:
    years = customer.years(today)
    return {
        "id": customer.id,
        "name": customer.school.name,
        "institution_type": customer.school.type,
        "country": "IN",
        "region": "in",
        "delivery_model": "saas_shared",
        "stage": "customer",
        "owner_staff_id": SALES,
        "partner_id": None,
        "tenant_ids": [customer.school.tenant_id],
        "learner_count": customer.school.learners,
        "health_score": customer.health,
        "renewal_date": years[-1].ends_on.isoformat(),
        "created_at": stamp(years[0].starts_on - timedelta(45)),
    }


def lead_account(lead: Lead, today: date) -> dict[str, Any]:
    return {
        "id": f"acc-tn-{lead.key}",
        "name": lead.name,
        "institution_type": lead.type,
        "country": "IN",
        "region": "in",
        "delivery_model": "saas_shared",
        "stage": "lead",
        "owner_staff_id": SALES,
        "partner_id": None,
        "tenant_ids": [],
        "learner_count": lead.learners,
        "health_score": 50,
        "renewal_date": None,
        "created_at": stamp(today - timedelta(lead.days_ago)),
    }


def _contacts() -> list[dict[str, Any]]:
    rng = random.Random("control:contacts")  # noqa: S311  (not a secret: the same people on each run)
    places = [(c.id, c.school.type, c.school.domain) for c in CUSTOMERS]
    places += [(f"acc-tn-{lead.key}", "ey", f"{lead.key}.example.edu") for lead in LEADS]
    rows: list[dict[str, Any]] = []
    for account_id, kind, domain in places:
        for role, mailbox in CONTACTS.get(kind, CONTACTS[""]):
            rows.append(
                {
                    "id": f"con-{account_id[4:]}-{role}",
                    "account_id": account_id,
                    "name": with_initial(rng.choice((*MEN, *WOMEN)), rng.choice(MEN)),
                    "work_email": f"{mailbox}@{domain}",
                    "phone": phone(900_000 + len(rows)),
                    "kind": role,
                }
            )
    return rows


def _contracts(customer: Customer, today: date) -> Iterable[dict[str, Any]]:
    years = customer.years(today)
    for year in years:
        yield {
            "id": f"ctr-{customer.id[4:]}-{year.index + 1}",
            "account_id": customer.id,
            "kind": "saas_subscription",
            "start_date": year.starts_on.isoformat(),
            "end_date": year.ends_on.isoformat(),
            "auto_renew": True,
            "value_minor": customer.monthly(year.learners) * 12,
            "currency": "INR",
            "sla_tier": SLA[customer.plan],
            "status": "active" if year is years[-1] else "ended",
        }


def subscription(customer: Customer, today: date) -> dict[str, Any]:
    year = customer.years(today)[-1]
    start, end = year.starts_on, year.ends_on
    if customer.period == "monthly":
        start, end = add_months(today, 0), add_months(today, 1) - timedelta(1)
    return {
        "id": f"sub-{customer.id[4:]}",
        "account_id": customer.id,
        "tenant_id": customer.school.tenant_id,
        "plan_item_id": customer.plan,
        "addon_item_ids": list(customer.addons),
        "status": "past_due" if customer.key == BEHIND else "active",
        "period": customer.period,
        "learners": year.learners,
        "current_period_start": start.isoformat(),
        "current_period_end": end.isoformat(),
        "trial_ends_at": None,
    }


def _quote(account_id: str, items: Iterable[tuple[str, int]], status: str, day: date, **more: Any) -> dict[str, Any]:
    lines: list[dict[str, Any]] = [
        {
            "item_id": item,
            "quantity": quantity,
            "unit_amount_minor": price(item),
            "discount_pct": 0,
            "amount_minor": price(item) * quantity,
        }
        for item, quantity in items
    ]
    subtotal = sum(int(line["amount_minor"]) for line in lines)
    return {
        "account_id": account_id,
        "status": status,
        "currency": "INR",
        "lines": lines,
        "subtotal_minor": subtotal,
        "tax_minor": tax(subtotal),
        "total_minor": subtotal + tax(subtotal),
        "valid_until": (day + timedelta(45)).isoformat(),
        "ai_drafted": False,
        "created_by_staff_id": SALES,
        "created_at": stamp(day),
        **more,
    }


def _quotes(today: date) -> list[dict[str, Any]]:
    rows = []
    for customer in CUSTOMERS:
        year = customer.years(today)[0]
        items = [(item, year.learners * 12) for item in customer.items]
        rows.append(_quote(customer.id, items, "accepted", year.starts_on - timedelta(30)))
    by_key = {customer.key: customer for customer in CUSTOMERS}
    learners = by_key["matric"].school.learners
    rows.append(_quote(by_key["matric"].id, [(AI_PLUS, learners * 12)], "sent", today - timedelta(9)))
    more = [("cat-ai-50k", 4)]
    rows.append(_quote(by_key["engineering"].id, more, "draft", today - timedelta(2), ai_drafted=True))
    for lead in LEADS[:2]:
        items = [(lead.plan, lead.learners * 12)]
        rows.append(_quote(f"acc-tn-{lead.key}", items, "sent", today - timedelta(lead.days_ago // 3)))
    rows.sort(key=lambda row: row["created_at"])
    return [
        {"id": f"quo-tn-{n}", "number": f"QUO-{row['created_at'][:4]}-{n:05d}", **row} for n, row in enumerate(rows, 1)
    ]


def _opportunities(quotes: list[dict[str, Any]], today: date) -> list[dict[str, Any]]:
    """What may still be sold: the open quotes and the schools that have asked."""
    open_quotes = {row["account_id"]: row for row in quotes if row["status"] in ("draft", "sent")}
    titles = {"acc-tn-matric": "AI Plus for the whole school", "acc-tn-engineering": "AI credits before placements"}
    rows = [
        (account_id, title, "proposal", open_quotes[account_id]["subtotal_minor"], 30)
        for account_id, title in titles.items()
    ]
    for lead in LEADS:
        value = price(lead.plan) * lead.learners * 12
        rows.append((f"acc-tn-{lead.key}", "First contract", lead.stage, value, 60 - lead.days_ago // 2))
    return [
        {
            "id": f"opp-{account_id[4:]}",
            "account_id": account_id,
            "title": title,
            "stage": stage,
            "value_minor": value,
            "currency": "INR",
            "close_date": (today + timedelta(days)).isoformat(),
            "owner_staff_id": SALES,
        }
        for account_id, title, stage, value, days in rows
    ]


def _notes(today: date) -> list[dict[str, Any]]:
    return [
        {
            "id": f"note-tn-{key}",
            "account_id": f"acc-tn-{key}",
            "author_staff_id": BILLING if key == "nursing" else SETUP if key == "polytechnic" else SALES,
            "body": body,
            "created_at": stamp(today - timedelta(4 + 5 * n), 15),
        }
        for n, (key, body) in enumerate(NOTES.items())
    ]


def rows(today: date) -> Rows:
    quotes = _quotes(today)
    return {
        "accounts": [account(c, today) for c in CUSTOMERS] + [lead_account(lead, today) for lead in LEADS],
        "contacts": _contacts(),
        "contracts": [row for customer in CUSTOMERS for row in _contracts(customer, today)],
        "notes": _notes(today),
        "opportunities": _opportunities(quotes, today),
        "quotes": quotes,
        "subscriptions": [subscription(customer, today) for customer in CUSTOMERS],
    }
