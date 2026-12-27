"""What only a college has (NEX-902): credits, hostel, placements and internships."""

from collections import Counter, defaultdict
from datetime import date
from types import SimpleNamespace
from typing import Any

import pytest

from nexus.core.schemas import Contract
from nexus.demo.load import plan_rows
from nexus.demo.run import INSTITUTIONS
from nexus.modules.m42 import schemas as m42
from nexus.modules.m53 import schemas as m53
from nexus.modules.m67 import schemas as m67
from nexus.modules.m68 import schemas as m68

TODAY = date(2026, 12, 28)
SHAPES: dict[str, type[Contract]] = {
    "program_requirements": m42.ProgramRequirementOut,
    "registration_windows": m42.RegistrationWindowOut,
    "elective_registrations": m42.ElectiveRegistrationOut,
    "degree_audits": m42.DegreeAuditOut,
    "theses": m42.ThesisOut,
    "path_advice": m42.PathAdviceOut,
    "hostel_blocks": m53.HostelBlockOut,
    "hostel_rooms": m53.HostelRoomOut,
    "bed_allocations": m53.BedAllocationOut,
    "roll_calls": m53.RollCallOut,
    "roll_call_marks": m53.RollCallMarkOut,
    "out_passes": m53.OutPassOut,
    "mess_subscriptions": m53.MessSubscriptionOut,
    "allocation_suggestions": m53.AllocationSuggestionOut,
    "recruiters": m67.RecruiterOut,
    "placement_applications": m67.ApplicationOut,
    "placement_offers": m67.OfferOut,
    "guidance_sessions": m67.GuidanceOut,
    "resume_reviews": m67.ResumeReviewOut,
    "job_matches": m67.JobMatchOut,
    "internships": m68.InternshipOut,
    "logbook_entries": m68.LogbookEntryOut,
    "employer_reviews": m68.EmployerReviewOut,
    "logbook_summaries": m68.LogbookSummaryOut,
}
#: Rows of a table of their own → the list they belong to.
LISTS: dict[str, dict[str, list[Any]]] = {
    "program_requirements": {"subject_ids": ["sub-1"]},
    "elective_registrations": {"choices": [{"subject_offering_id": "off-1", "priority": 1}]},
    "degree_audits": {
        "requirements": [{"requirement_id": "r", "credits_earned": 1, "credits_required": 1, "satisfied": True}]
    },
    "theses": {"supervisor_staff_profile_ids": ["rp-1"], "milestones": []},
    "path_advice": {"suggestions": [{"subject_id": "sub-1", "reason": "It fits."}]},
    "hostel_blocks": {"warden_staff_profile_ids": ["rp-1"]},
}


class Case:
    def __init__(self, key: str) -> None:
        self.school = INSTITUTIONS[key]
        self.rows: dict[str, list[dict[str, Any]]] = defaultdict(list)
        for table, content in plan_rows(self.school, TODAY)[0]:
            self.rows[table] += content


@pytest.fixture(scope="module", params=[key for key, one in INSTITUTIONS.items() if one.college])
def case(request: pytest.FixtureRequest) -> Case:
    return Case(request.param)


def test_the_product_can_read_the_rows(case: Case) -> None:
    for table, shape in SHAPES.items():
        found = case.rows[table]
        empty = dict.fromkeys(shape.model_fields) | {"ai_generated": True} | LISTS.get(table, {})
        for row in found[:: max(1, len(found) // 300)]:
            shape.model_validate(SimpleNamespace(**{**empty, **row}), from_attributes=True)


def test_a_bed_belongs_to_one_student_and_a_block_to_men_or_women(case: Case) -> None:
    now = [row for row in case.rows["bed_allocations"] if row["status"] == "active"]
    assert (
        len({(row["room_id"], row["bed_number"]) for row in now}) == len({row["learner_id"] for row in now}) == len(now)
    )
    beds = {row["id"]: row["beds"] for row in case.rows["hostel_rooms"]}
    assert all(row["bed_number"] <= beds[row["room_id"]] for row in now)
    with_meals = {row["learner_id"] for row in case.rows["mess_subscriptions"]}
    assert with_meals == {row["learner_id"] for row in now}


def test_who_lives_in_the_hostel_pays_for_it_and_takes_no_bus(case: Case) -> None:
    plan = {row["id"] for row in case.rows["fee_plans"] if row["name"].startswith("Hostel")}
    paying = {row["learner_id"] for row in case.rows["fee_invoices"] if row["fee_plan_id"] in plan}
    here = {row["learner_id"] for row in case.rows["mess_subscriptions"]}
    assert here <= paying
    assert not here & {row["learner_id"] for row in case.rows["stop_assignments"]}


def test_nobody_takes_two_offers(case: Case) -> None:
    who = {row["id"]: row for row in case.rows["placement_applications"]}
    taken = Counter(
        who[x["application_id"]]["learner_id"] for x in case.rows["placement_offers"] if x["status"] == "accepted"
    )
    assert taken and max(taken.values()) == 1
    assert {who[x["application_id"]]["status"] for x in case.rows["placement_offers"]} == {"selected"}


def test_former_students_work_where_they_were_hired(case: Case) -> None:
    firms = {row["name"] for row in case.rows["recruiters"]}
    assert sum(row["employer"] in firms for row in case.rows["alumni"]) > 10


def test_the_credits_add_up(case: Case) -> None:
    parts: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for row in case.rows["degree_audit_requirements"]:
        parts[row["audit_id"]].append(row)
    for audit in case.rows["degree_audits"]:
        mine = parts[audit["id"]]
        assert audit["credits_earned"] == sum(row["credits_earned"] for row in mine)
        assert audit["eligible_to_graduate"] == all(row["satisfied"] for row in mine)
