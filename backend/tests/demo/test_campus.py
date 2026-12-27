"""Library, canteen, gate, health, clubs, sports, trips and drills of the Matric school (NEX-911)."""

from collections import Counter, defaultdict
from datetime import date
from itertools import pairwise
from types import SimpleNamespace
from typing import Any

import pytest

from nexus.core.schemas import Contract
from nexus.demo.accounts import parent_of_two
from nexus.demo.calendar import academic_years
from nexus.demo.campus import Campus
from nexus.demo.chart import ON_CARDS
from nexus.demo.matric import MATRIC
from nexus.demo.people import build
from nexus.demo.roles import OWN_ROLES
from nexus.demo.rows import learner_profile
from nexus.modules.m39 import schemas as m39
from nexus.modules.m54 import schemas as m54
from nexus.modules.m55 import schemas as m55
from nexus.modules.m56 import schemas as m56
from nexus.modules.m60 import schemas as m60
from nexus.modules.m61 import schemas as m61
from nexus.modules.m62 import schemas as m62
from nexus.modules.m64 import schemas as m64
from nexus.modules.m65 import schemas as m65
from nexus.modules.m66 import schemas as m66
from nexus.modules.m85 import schemas as m85


class Case:
    def __init__(self, today: date) -> None:
        self.today, self.years = today, academic_years(today)
        self.people = build(MATRIC, self.years)
        elder = parent_of_two(self.people)[1]
        self.focus = (*elder.home.children, self.people.learners[-1])
        self.campus = Campus(MATRIC, self.years, self.people, today, self.focus)
        self.rows: dict[str, list[dict[str, Any]]] = defaultdict(list)
        for table, content in self.campus.tables():
            assert table not in self.rows and content, table
            assert len({tuple(row) for row in content}) == 1, table
            self.rows[table] = content


#: In the middle of a term, on a Sunday, and in the first days of a month.
@pytest.fixture(scope="module", params=[date(2026, 12, 28), date(2027, 2, 21), date(2027, 6, 3)], ids=str)
def case(request: pytest.FixtureRequest) -> Case:
    return Case(request.param)


SHAPES: dict[str, type[Contract]] = {
    "catalogue_records": m39.CatalogueRecordOut,
    "library_copies": m39.LibraryCopyOut,
    "loans": m39.LoanOut,
    "holds": m39.HoldOut,
    "library_fines": m39.LibraryFineOut,
    "menu_items": m54.MenuItemOut,
    "daily_menus": m54.DailyMenuOut,
    "meal_plans": m54.MealPlanOut,
    "pre_orders": m54.PreOrderOut,
    "pos_sales": m54.PosSaleOut,
    "shop_products": m55.ProductOut,
    "shop_variants": m55.VariantOut,
    "shop_orders": m55.OrderOut,
    "shop_sales": m55.SaleOut,
    "campus_cards": m56.CampusCardOut,
    "wallets": m56.WalletOut,
    "wallet_entries": m56.WalletEntryOut,
    "top_ups": m56.TopUpOut,
    "spending_limits": m56.SpendingLimitOut,
    "access_taps": m56.AccessTapOut,
    "visitor_passes": m60.VisitorPassOut,
    "gate_log_entries": m60.GateLogEntryOut,
    "gate_restrictions": m60.GateRestrictionOut,
    "clinic_visits": m61.ClinicVisitOut,
    "allergies": m61.AllergyOut,
    "immunisations": m61.ImmunisationOut,
    "health_incidents": m61.HealthIncidentOut,
    "medication_orders": m61.MedicationOrderOut,
    "medication_administrations": m61.MedicationAdministrationOut,
    "behaviour_points": m62.PointOut,
    "behaviour_incidents": m62.IncidentOut,
    "counselling_sessions": m62.SessionOut,
    "safeguarding_cases": m62.CaseOut,
    "safeguarding_chronology_entries": m62.ChronologyOut,
    "houses": m64.HouseOut,
    "clubs": m64.ClubOut,
    "club_memberships": m64.ClubMembershipOut,
    "campus_events": m64.CampusEventOut,
    "event_registrations": m64.EventRegistrationOut,
    "house_points": m64.HousePointOut,
    "sport_teams": m65.SportTeamOut,
    "sport_fixtures": m65.SportFixtureOut,
    "match_contributions": m65.MatchContributionOut,
    "training_sessions": m65.TrainingSessionOut,
    "training_attendance": m65.TrainingAttendanceOut,
    "fitness_records": m65.FitnessRecordOut,
    "trips": m66.TripOut,
    "trip_versions": m66.TripVersionOut,
    "risk_assessments": m66.RiskAssessmentOut,
    "trip_consents": m66.TripConsentOut,
    "trip_payments": m66.TripPaymentOut,
    "trip_roll_calls": m66.TripRollCallOut,
    "emergency_events": m85.EmergencyEventOut,
    "emergency_broadcasts": m85.EmergencyBroadcastOut,
    "muster_entries": m85.MusterEntryOut,
    "crisis_log_entries": m85.CrisisLogEntryOut,
}
#: Lists that the API puts together from other tables.
JOINED = ("lines", "item_ids", "learner_ids", "leader_staff_profile_ids", "coach_staff_profile_ids", "squad", "marks",
          "staff_staff_profile_ids", "consent_learner_ids")  # fmt: skip


@pytest.mark.parametrize("table", SHAPES)
def test_the_product_can_read_every_row(case: Case, table: str) -> None:
    fields = SHAPES[table].model_fields
    made = case.years[0].starts_on
    empty: dict[str, Any] = {name: [] if name in JOINED else None for name in fields} | {
        "created_at": made,
        "updated_at": made,
    }
    for row in case.rows[table]:
        SHAPES[table].model_validate(SimpleNamespace(**{**empty, "balance": 0, **row}), from_attributes=True)


def test_nothing_has_happened_yet_that_lies_ahead(case: Case) -> None:
    planned = {"ready_until", "starts_at", "ends_at", "departs_at", "returns_at", "published_at"}
    late = [
        f"{table}.{name}"
        for table, content in case.rows.items()
        for row in content
        for name, value in row.items()
        if name.endswith(("_at", "at")) and name not in planned and hasattr(value, "date")
        if value.date() >= case.today
    ]
    assert late == []


def test_a_copy_is_with_one_reader_at_a_time(case: Case) -> None:
    by_copy: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for loan in case.rows["loans"]:
        by_copy[loan["copy_id"]].append(loan)
    for loans in by_copy.values():
        for before, after in pairwise(loans):
            assert before["returned_at"] and before["returned_at"].date() <= after["issued_at"].date()
    state = {copy["id"]: copy["status"] for copy in case.rows["library_copies"]}
    out = {loan["copy_id"] for loan in case.rows["loans"] if loan["status"] in ("active", "overdue")}
    assert out == {id_ for id_, status in state.items() if status == "on_loan"}
    assert {"active", "overdue", "returned"} <= {loan["status"] for loan in case.rows["loans"]}


def test_every_wallet_adds_up_and_never_runs_empty(case: Case) -> None:
    held: Counter[str] = Counter()
    last: dict[str, Any] = {}
    for entry in case.rows["wallet_entries"]:
        wallet = entry["wallet_id"]
        held[wallet] += entry["amount"]
        assert held[wallet] == entry["balance_after"] >= 0
        assert wallet not in last or last[wallet] <= entry["at"]
        last[wallet] = entry["at"]
    amounts = {entry["id"]: entry["amount"] for entry in case.rows["wallet_entries"]}
    for sale in (*case.rows["pos_sales"], *case.rows["shop_sales"]):
        assert amounts[sale["wallet_entry_id"]] == -sale["total"]
    # The accounts owe the families what is still on the cards.
    assert -sum(day.get(ON_CARDS, 0) for day in case.campus.takings().values()) == sum(held.values())


def test_nobody_is_sold_what_they_must_not_eat(case: Case) -> None:
    tags = {item["id"]: set(item["allergen_tags"]) for item in case.rows["menu_items"]}
    buyer = {sale["id"]: sale["buyer_ref_id"] for sale in case.rows["pos_sales"]}
    people = {one.id: learner_profile(one) for one in case.people.learners}
    never = {people[row["learner_id"]]: set(row["allergen_tags"]) for row in case.rows["allergies"]}
    assert all(
        not tags[line["item_id"]] & never.get(buyer[line["pos_sale_id"]], set()) for line in case.rows["pos_sale_lines"]
    )


def test_people_take_part_only_while_they_are_here(case: Case) -> None:
    learner = {one.id: one for one in case.people.learners}
    staff = {one.id: one for one in case.people.everyone}
    for table in ("behaviour_points", "club_memberships", "event_registrations", "trip_payments"):
        assert case.rows[table]
    for row in case.rows["behaviour_points"]:
        assert learner[row["learner_id"]].joined_on <= row["awarded_at"].date()
    for row in case.rows["pos_sales"]:
        assert staff[row["recorded_by_staff_profile_id"]].is_here(row["at"].date())
    for match in case.rows["sport_fixtures"]:
        parts = [x["value"] for x in case.rows["match_contributions"] if x["fixture_id"] == match["id"]]
        assert sum(parts) == (match["our_score"] or 0)


def test_the_accounts_of_the_demo_have_something_to_see(case: Case) -> None:
    for one in case.focus:
        mine = {learner_profile(one), one.id}
        found = {
            table
            for table, content in case.rows.items()
            for row in content
            if mine & {row.get("learner_id"), row.get("borrower_profile_id"), row.get("buyer_ref_id")}
        }
        reads = one.places[-1].level.age >= MATRIC.campus.borrow_from
        assert {"pos_sales", "behaviour_points", *(["loans"] if reads else [])} <= found, one.number
    assert {"open_for_consent", "completed"} <= {row["status"] for row in case.rows["trips"]}


def test_the_leader_of_a_trip_is_not_listed_twice(case: Case) -> None:
    leaders = {(row["id"], row["leader_staff_profile_id"]) for row in case.rows["trips"]}
    assert not leaders & {(row["trip_id"], row["staff_profile_id"]) for row in case.rows["trip_staff"]}


def test_only_some_jobs_read_what_is_private() -> None:
    for right in ("m61.health.read", "m62.safeguarding.manage", "m62.counselling.manage"):
        assert len([name for name, (_, rights) in OWN_ROLES.items() if right in rights]) == 1
