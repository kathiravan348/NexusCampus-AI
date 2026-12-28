"""Use, support tickets, health and monthly figures of the Nexus Control demo (NEX-926)."""

import math
import random
from datetime import date, timedelta
from typing import Any

from nexus.demo.calendar import add_months
from nexus.demo.control.customers import Rows, stamp
from nexus.demo.control.plans import AI_PLUS, CUSTOMERS, MESSAGING, MESSAGING_MONTHS, Customer, price

MONTHS = 24
#: In the busiest month of the last mock tests the academy sent more than its limit.
BUSY, BUSY_MONTHS_AGO = "academy", 3
Ticket = tuple[str, str, str, str, str, int]
#: Customer, subject, summary, priority, state, days since it came.
TICKETS: tuple[Ticket, ...] = (
    ("university", "Hall tickets for two faculties", "Both faculties want their own heading.", "p2", "open", 1),
    ("wings", "Bus list in Tamil", "The printed list of stops shows some names in English.", "p3", "open", 2),
    ("nursing", "More time for payment", "The finance office asks to pay in January.", "p3", "waiting_customer", 5),
    ("cbse", "Second person for the fee desk", "Which role may take payments but not change plans?", "p4", "open", 3),
    ("matric", "Report cards for Class 10", "The school seal was missing on the first page.", "p3", "resolved", 12),
    ("arts", "Timetable of Shift II", "The last lesson ended five minutes late.", "p3", "resolved", 25),
    ("engineering", "Import of old marks", "Two columns of the file were not recognised.", "p2", "resolved", 40),
)
REASONS = {
    "nursery": ("steadyUsage",),
    "matric": ("steadyUsage", "growingUsage"),
    "cbse": ("steadyUsage",),
    "wings": ("growingUsage",),
    "polytechnic": ("lowUsage",),
    "arts": ("expansionWon", "steadyUsage"),
    "engineering": ("highAiUse", "growingUsage"),
    "nursing": ("overdueInvoice", "lowUsage"),
    "academy": ("growingUsage",),
    "university": ("growingUsage", "highAiUse"),
}


def learners_on(customer: Customer, day: date, today: date) -> int:
    return next((year.learners for year in reversed(customer.years(today)) if year.starts_on <= day), 0)


def _usage(today: date) -> list[dict[str, Any]]:
    rng = random.Random("control:usage")  # noqa: S311  (not a secret: the same figures on each run)
    rows = []
    for customer in CUSTOMERS:
        school = customer.school
        staff = sum(job.count for job in school.jobs)
        for ago in range(MONTHS, 0, -1):
            month, after = add_months(today, -ago), add_months(today, 1 - ago)
            learners = learners_on(customer, after - timedelta(1), today)
            if not learners:
                continue
            size = math.ceil(school.learners / 1000)
            ai_cap = 25_000 if AI_PLUS in customer.items else 5_000
            sent = round(learners * rng.uniform(4, 8))
            cap = size * 10_000
            if customer.key == BUSY and ago == BUSY_MONTHS_AGO:
                sent = round(cap * 1.08)
            figures = (
                ("learners", learners, None),
                ("staff", round(staff * (1 - 0.004 * ago)), None),
                ("storage_gb", round(learners * 0.09 * (1 - 0.02 * ago)) + 4, size * 100),
                ("ai_credits", round(ai_cap * rng.uniform(0.25, 0.85)), ai_cap),
                ("messages", sent, cap),
            )
            rows += [
                {
                    "id": f"use-{customer.key}-{month:%Y%m}-{metric}",
                    "account_id": customer.id,
                    "deployment_id": None,
                    "tenant_id": school.tenant_id,
                    "metric": metric,
                    "period_start": f"{month.isoformat()}T00:00:00Z",
                    "period_end": f"{after.isoformat()}T00:00:00Z",
                    "quantity": quantity,
                    "cap": limit,
                }
                for metric, quantity, limit in figures
            ]
    return rows


def _tickets(today: date) -> list[dict[str, Any]]:
    rows = []
    for n, (key, subject, summary, priority, status, days) in enumerate(sorted(TICKETS, key=lambda t: -t[5]), 1):
        came = today - timedelta(days)
        rows.append(
            {
                "id": f"tck-tn-{n}",
                "number": f"TCK-{came.year}-{n:04d}",
                "account_id": f"acc-tn-{key}",
                "subject": subject,
                "summary": summary,
                "priority": priority,
                "status": status,
                "channel": "email" if n % 2 else "phone",
                "assignee_staff_id": "stf-0042",
                "sla_due_at": stamp(max(came, today) + timedelta(2) if status != "resolved" else came + timedelta(3)),
                "breached": False,
                "access_request_id": None,
                "created_at": stamp(came, 10),
                "resolved_at": stamp(came + timedelta(1), 16) if status == "resolved" else None,
            }
        )
    return rows


def income(today: date, day: date) -> dict[str, int]:
    """Paise a month of each customer on this day, without tax."""
    found = {}
    for customer in CUSTOMERS:
        learners = learners_on(customer, day, today)
        if learners:
            found[customer.key] = customer.monthly(learners)
            if customer.messaging and day < add_months(customer.since(today), MESSAGING_MONTHS):
                found[customer.key] += price(MESSAGING)
    return found


def _figures(today: date, open_now: int) -> list[dict[str, Any]]:
    rng = random.Random("control:figures")  # noqa: S311  (not a secret)
    rows = []
    month = add_months(min(c.since(today) for c in CUSTOMERS), 0)
    before: set[str] = set()
    while month <= today:
        last = min(today, add_months(month, 1) - timedelta(1))
        now, year_ago = income(today, last), income(today, add_months(month, -11) - timedelta(1))
        kept = sum(amount for key, amount in now.items() if key in year_ago)
        rows.append(
            {
                "month": f"{month:%Y-%m}",
                "currency": "INR",
                "mrr_minor": sum(now.values()),
                "arr_minor": sum(now.values()) * 12,
                "active_accounts": len(now),
                "new_accounts": len(set(now) - before),
                "churned_accounts": 0,
                "gross_churn_pct": 0,
                "nrr_pct": round(100 * kept / sum(year_ago.values()), 1) if year_ago else 100,
                "open_tickets": open_now if last == today else rng.randint(1, 2 + len(now) // 2),
            }
        )
        before, month = set(now), add_months(month, 1)
    return rows


def _health(today: date) -> list[dict[str, Any]]:
    def risk(score: int) -> str:
        return "high" if score < 50 else "medium" if score < 75 else "low"

    return [
        {
            "account_id": customer.id,
            "score": customer.health,
            "churn_risk": risk(customer.health),
            "reasons": [f"p16.reason.{reason}" for reason in REASONS[customer.key]],
            "ai_generated": True,
            "computed_at": stamp(today, 5),
        }
        for customer in CUSTOMERS
    ]


def rows(today: date) -> Rows:
    tickets = _tickets(today)
    open_now = sum(row["status"] not in ("resolved", "closed") for row in tickets)
    return {
        "usage": _usage(today),
        "tickets": tickets,
        "metrics": _figures(today, open_now),
        "account_health": _health(today),
    }
