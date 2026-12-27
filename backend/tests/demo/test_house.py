"""Stores, purchases, equipment, repairs and accounts of the Matric school (NEX-919): the same figures everywhere."""

from collections import Counter, defaultdict
from datetime import date
from types import SimpleNamespace
from typing import Any

import pytest

from nexus.core.schemas import Contract
from nexus.demo import fees, timetable, transport
from nexus.demo.accounts import parent_of_two
from nexus.demo.calendar import academic_years
from nexus.demo.chart import BANK, CASH, EQUIPMENT, LAND, OWED, RESULT, TO_PAY, WEAR
from nexus.demo.house import House
from nexus.demo.matric import MATRIC
from nexus.demo.payroll import Payroll
from nexus.demo.people import build
from nexus.demo.roles import OWN_ROLES
from nexus.demo.staff_clock import StaffClock
from nexus.demo.staff_leave import StaffLeave
from nexus.demo.things import worn
from nexus.modules.m19 import schemas as m19
from nexus.modules.m57 import audit_schemas as audit
from nexus.modules.m57 import schemas as m57
from nexus.modules.m58 import schemas as m58
from nexus.modules.m59 import schemas as m59

Rows = dict[str, list[dict[str, Any]]]


class Case:
    def __init__(self, today: date) -> None:
        self.today, years = today, academic_years(today)
        people = build(MATRIC, years)
        plan = timetable.slots(MATRIC, years, people.teaching)
        office = StaffLeave(MATRIC, years, people.staff, plan, today, people.staff[5].id, people.former)
        clock = StaffClock(MATRIC, years, people, office, today, frozenset())
        home = parent_of_two(people)[1].home
        self.fees = fees.plan(MATRIC, years, people, transport.rides(MATRIC, people), today, home)
        self.people = people
        self.house = House(MATRIC, years, people, self.fees, Payroll(MATRIC, years, people, clock, today), today)
        self.rows: Rows = defaultdict(list)
        for table, content in self.house.tables():
            assert table not in self.rows and content, table
            assert len({tuple(row) for row in content}) == 1, table
            self.rows[table] = content


#: In the middle of a term, just after the end of a financial year, and when the last one has just been closed.
@pytest.fixture(scope="module", params=[date(2026, 12, 28), date(2027, 4, 5), date(2027, 6, 3)], ids=str)
def case(request: pytest.FixtureRequest) -> Case:
    return Case(request.param)


def _hours(rows: Rows) -> list[tuple[str, Any]]:
    skipped = {"starts_at", "ends_at"}
    return [
        (f"{table}.{name}", value.date())
        for table, content in rows.items()
        for row in content
        for name, value in row.items()
        if name.endswith("_at") and name not in skipped and value is not None
    ]


def test_nothing_has_happened_yet_that_lies_ahead(case: Case) -> None:
    assert [name for name, day in _hours(case.rows) if day >= case.today] == []


SHAPES: dict[str, type[Contract]] = {
    "ledger_accounts": m19.LedgerAccountOut,
    "journal_entries": m19.JournalEntryOut,
    "budgets": m19.BudgetOut,
    "inventory_stores": m57.InventoryStoreOut,
    "stock_items": m57.StockItemOut,
    "stock_movements": m57.StockMovementOut,
    "assets": m57.AssetOut,
    "stock_counts": audit.StockCountOut,
    "stock_count_lines": audit.StockCountLineOut,
    "stock_reorder_suggestions": audit.StockReorderSuggestionOut,
    "asset_audits": audit.AssetAuditOut,
    "asset_audit_lines": audit.AssetAuditLineOut,
    "vendors": m58.VendorOut,
    "purchase_requisitions": m58.PurchaseRequisitionOut,
    "vendor_quotes": m58.VendorQuoteOut,
    "procurement_quote_comparisons": m58.ProcurementQuoteComparisonOut,
    "purchase_orders": m58.PurchaseOrderOut,
    "goods_receipts": m58.GoodsReceiptOut,
    "vendor_invoices": m58.VendorInvoiceOut,
    "purchase_three_way_matches": m58.PurchaseThreeWayMatchOut,
    "facility_bookings": m59.FacilityBookingOut,
    "maintenance_tickets": m59.MaintenanceTicketOut,
    "maintenance_plans": m59.MaintenancePlanOut,
    "maintenance_ai_triages": m59.MaintenanceAiTriageOut,
}


@pytest.mark.parametrize("table", SHAPES)
def test_the_product_can_read_every_row(case: Case, table: str) -> None:
    """The database lets through what an answer of the API refuses, such as a sum with decimals."""
    empty = {name: None for name in SHAPES[table].model_fields} | {"ai_generated": True}
    for row in case.rows[table]:
        SHAPES[table].model_validate(SimpleNamespace(**{**empty, **row}), from_attributes=True)


def test_no_store_gives_out_what_it_does_not_have(case: Case) -> None:
    level: Counter[tuple[str, str]] = Counter()
    order = {"adjustment": 0, "count_correction": 1}
    moves = sorted(case.rows["stock_movements"], key=lambda x: (x["occurred_at"], order.get(x["kind"], 2)))
    for row in moves:
        out = row["kind"] in ("issue", "transfer_out")
        key = row["store_id"], row["stock_item_id"]
        level[key] += -row["quantity"] if out else row["quantity"]
        assert level[key] >= 0
    now = {(row["store_id"], row["stock_item_id"]): row["on_hand"] for row in case.rows["stock_levels"]}
    assert now == {key: level[key] for key in now} and set(level) <= set(now)
    for line in case.rows["stock_count_lines"]:
        assert line["variance"] == line["counted_quantity"] - line["expected_quantity"]


def test_goods_come_from_an_order(case: Case) -> None:
    orders = {row["id"]: row for row in case.rows["purchase_orders"]}
    ordered = {
        (row["number"], line["stockItemId"]): line["quantity"] for row in orders.values() for line in row["lines"]
    }
    for row in case.rows["stock_movements"]:
        if row["kind"] == "receipt":
            assert row["quantity"] == ordered[row["reason"], row["stock_item_id"]]
    for order in orders.values():
        assert sum(x["quantity"] * x["unitPrice"] for x in order["lines"]) == order["total_amount"]
    for receipt in case.rows["goods_receipts"]:
        assert receipt["received_at"] > orders[receipt["purchase_order_id"]]["issued_at"]
    matches = {row["vendor_invoice_id"]: row for row in case.rows["purchase_three_way_matches"]}
    for bill in case.rows["vendor_invoices"]:
        same = matches[bill["id"]]["result"] == "match"
        assert same == (bill["status"] not in ("mismatch", "rejected"))
        assert bill["total_amount"] == bill["subtotal_amount"] + bill["tax_amount"]


def test_every_step_of_a_purchase_can_be_seen(case: Case) -> None:
    states = {table: {row["status"] for row in case.rows[table]} for table in case.rows if "purchase" in table[:9]
              and "status" in case.rows[table][0]}  # fmt: skip
    assert {"draft", "submitted", "approved", "rejected"} <= states["purchase_requisitions"]
    assert {"cancelled", "received", "closed"} <= states["purchase_orders"]
    assert {"matched", "mismatch", "rejected", "paid"} <= {row["status"] for row in case.rows["vendor_invoices"]}
    assert "pending" in {row["decision"] for row in case.rows["procurement_quote_comparisons"]}
    assert {"closed"} < {row["status"] for row in case.rows["maintenance_tickets"]}


def test_rooms_are_not_taken_twice_and_not_during_lessons(case: Case) -> None:
    taken = [
        (row["room_id"], row["starts_at"].date())
        for row in case.rows["facility_bookings"]
        if row["status"] == "confirmed"
    ]
    assert len(taken) == len(set(taken)) > 200
    ends = {5: "12:15"}
    for row in case.rows["facility_bookings"]:
        assert f"{row['starts_at']:%H:%M}" >= ends.get(row["starts_at"].weekday(), "16:15")


def test_the_books_balance_on_every_day(case: Case) -> None:
    books, held = case.house.books, Counter[str]()
    for entry in sorted(books.entries, key=lambda x: (x.day, x.opens is None)):
        assert sum(entry.sums.values()) == 0 and len(entry.sums) >= 2, entry.text
        if entry.opens:
            before = Counter({x: n for x, n in held.items() if n})
            if before:
                kinds = {code: kind for code, _, kind, _ in books.chart()}
                result = sum(n for x, n in before.items() if kinds[x] in ("income", "expense"))
                kept = {x: n for x, n in before.items() if kinds[x] not in ("income", "expense")}
                kept[RESULT] = kept.get(RESULT, 0) + result
                assert entry.sums == {x: n for x, n in kept.items() if n}
            held = Counter()
        for account, amount in entry.sums.items():
            held[account] += amount
        assert held[CASH] >= 0 and (held[BANK] > 0 or not entry.opens)
    states = [row["status"] for row in case.house.books.rows]
    assert states == sorted(states) and states[-1] == "open"


def test_the_balances_are_those_of_the_other_modules(case: Case) -> None:
    """What families owe, what vendors wait for, and what equipment cost: the same in the accounts and in the lists."""
    held: Counter[str] = Counter()
    for entry in case.house.books.entries:
        if entry.opens is None or entry is min(case.house.books.entries, key=lambda x: (x.day, x.opens is None)):
            held.update(entry.sums)
    owed = sum(row["total"] - row["paid"] for row in case.fees.invoices)
    today = sum(row["total"] for row in case.fees.invoices if row["issued_on"] >= case.today)
    late = sum(row["amount"] for row in case.fees.payments if row["received_at"].date() >= case.today)
    assert held[OWED] == owed - today + late
    waiting = sum(row["total_amount"] for row in case.rows["vendor_invoices"] if row["status"] == "approved")
    assert held[TO_PAY] == -waiting
    assets = [row for row in case.rows["assets"] if row["status"] != "disposed"]
    assert held[EQUIPMENT] + held[LAND] == sum(row["purchase_cost"] for row in assets)
    ended = max(row["ends_on"] for row in case.rows["financial_years"] if row["ends_on"] < case.today)
    assert held[WEAR] == -sum(worn(row, ended) for row in assets)


def test_staff_of_the_day_did_the_work(case: Case) -> None:
    member = {one.id: one for one in case.people.everyone}
    for row in case.rows["stock_movements"]:
        if to := row["issued_to_staff_profile_id"]:
            assert member[to].is_here(row["occurred_at"].date())
    names = " ".join(row["contact_email"] for row in case.rows["vendors"])
    assert names.count("@vendor.test") == len(case.rows["vendors"])
    assert "m57.inventory.read" in OWN_ROLES["office"][1] and "m58.procurement.manage" not in OWN_ROLES["office"][1]
