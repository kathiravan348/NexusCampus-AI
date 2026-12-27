"""All other modules of the Matric school, from admissions to former students (NEX-912)."""

from collections import defaultdict
from datetime import date
from types import SimpleNamespace
from typing import Any

import pytest

from nexus.core.schemas import Contract
from nexus.demo import fees, transport
from nexus.demo.accounts import parent_of_two
from nexus.demo.attendance import Rolls
from nexus.demo.calendar import academic_years
from nexus.demo.chart import BANK, GIFTS
from nexus.demo.kit import Kit
from nexus.demo.matric import MATRIC
from nexus.demo.people import build
from nexus.demo.school_life import SchoolLife, together
from nexus.demo.shared import SHARED
from nexus.modules.m29 import schemas as m29
from nexus.modules.m30 import schemas as m30
from nexus.modules.m31 import schemas as m31
from nexus.modules.m33 import schemas as m33
from nexus.modules.m35 import schemas as m35
from nexus.modules.m36 import schemas as m36
from nexus.modules.m37 import schemas as m37
from nexus.modules.m38 import schemas as m38
from nexus.modules.m46 import schemas as m46
from nexus.modules.m63 import schemas as m63
from nexus.modules.m70 import schemas as m70
from nexus.modules.m74 import schemas as m74
from nexus.modules.m78 import schemas as m78
from nexus.modules.m80 import schemas as m80
from nexus.modules.m81 import schemas as m81
from nexus.modules.m86 import schemas as m86
from nexus.modules.m87 import schemas as m87
from nexus.modules.m89 import schemas as m89
from nexus.modules.m90 import schemas as m90
from nexus.modules.m91 import schemas as m91


class Case:
    def __init__(self, today: date) -> None:
        self.today, self.years = today, academic_years(today)
        self.people = build(MATRIC, self.years)
        elder = parent_of_two(self.people)[1]
        focus = (*elder.home.children, self.people.learners[-1])
        self.kit = Kit(MATRIC, self.years, self.people, today, focus)
        money = fees.plan(MATRIC, self.years, self.people, transport.rides(MATRIC, self.people), today, elder.home)
        self.life = SchoolLife(self.kit, money, Rolls())
        self.rows: dict[str, list[dict[str, Any]]] = defaultdict(list)
        for table, content in self.life.tables():
            assert table not in self.rows and content, table
            assert len({tuple(row) for row in content}) == 1, table
            self.rows[table] = content


@pytest.fixture(scope="module", params=[date(2026, 12, 28), date(2027, 2, 21), date(2027, 6, 3)], ids=str)
def case(request: pytest.FixtureRequest) -> Case:
    return Case(request.param)


SHAPES: dict[str, type[Contract]] = {
    "outcome_frameworks": m29.OutcomeFrameworkOut,
    "outcomes": m29.OutcomeOut,
    "syllabus_units": m29.SyllabusUnitOut,
    "lesson_plans": m29.LessonPlanOut,
    "coverage_entries": m29.CoverageEntryOut,
    "course_modules": m30.CourseModuleOut,
    "course_items": m30.CourseItemOut,
    "course_progress": m30.CourseProgressOut,
    "discussion_threads": m30.DiscussionThreadOut,
    "discussion_posts": m30.DiscussionPostOut,
    "content_items": m31.ContentItemOut,
    "content_attempts": m31.ContentAttemptOut,
    "question_banks": m33.QuestionBankOut,
    "question_items": m33.QuestionItemOut,
    "online_tests": m33.OnlineTestOut,
    "test_attempts": m33.TestAttemptOut,
    "test_responses": m33.TestResponseOut,
    "item_statistics": m33.ItemStatisticOut,
    "mastery_records": m35.MasteryRecordOut,
    "learning_paths": m35.LearningPathOut,
    "live_sessions": m36.LiveSessionOut,
    "live_joins": m36.LiveJoinOut,
    "diary_entries": m37.DiaryEntryOut,
    "observations": m37.ObservationOut,
    "milestone_progress": m37.MilestoneProgressOut,
    "pickup_checks": m37.PickupCheckOut,
    "ratio_snapshots": m37.RatioSnapshotOut,
    "support_plans": m38.SupportPlanOut,
    "support_goals": m38.SupportGoalOut,
    "support_accommodations": m38.AccommodationOut,
    "support_sessions": m38.SupportSessionOut,
    "support_goal_progress": m38.GoalProgressOut,
    "engagement_snapshots": m46.EngagementSnapshotOut,
    "risk_scores": m46.RiskScoreOut,
    "interventions": m46.InterventionOut,
    "service_catalogue_items": m63.ServiceCatalogueItemOut,
    "service_requests": m63.ServiceRequestOut,
    "service_request_events": m63.ServiceRequestEventOut,
    "alumni": m70.AlumnusOut,
    "alumni_events": m70.EventOut,
    "endowment_funds": m70.FundOut,
    "campaigns": m70.CampaignOut,
    "donations": m70.DonationOut,
    "report_definitions": m74.ReportOut,
    "website_pages": m78.PageOut,
    "iot_devices": m80.DeviceOut,
    "iot_readings": m80.ReadingOut,
    "iot_energy_meters": m80.MeterOut,
    "esg_resource_records": m81.RecordOut,
    "esg_emission_factors": m81.FactorOut,
    "esg_carbon_reports": m81.ReportOut,
    "promotion_decisions": m86.PromotionDecisionOut,
    "aid_sponsors": m87.AidSponsorOut,
    "aid_programmes": m87.AidProgrammeOut,
    "aid_applications": m87.AidApplicationOut,
    "aid_means_tests": m87.AidMeansTestOut,
    "aid_awards": m87.AidAwardOut,
    "aid_disbursements": m87.AidDisbursementOut,
    "aid_sponsor_reports": m87.AidSponsorReportOut,
    "lab_safety_log_entries": m89.LabSafetyLogEntryOut,
    "lab_risk_checks": m89.LabRiskCheckOut,
    "practical_competencies": m89.PracticalCompetencyOut,
    "practical_log_entries": m89.PracticalLogEntryOut,
    "governance_bodies": m90.GovernanceBodyOut,
    "governance_meetings": m90.GovernanceMeetingOut,
    "governance_resolutions": m90.GovernanceResolutionOut,
    "policies": m90.PolicyOut,
    "learner_media_consents": m91.LearnerMediaConsentOut,
    "portfolios": m91.PortfolioOut,
    "portfolio_entries": m91.PortfolioEntryOut,
}


@pytest.mark.parametrize("table", SHAPES)
def test_the_product_can_read_every_row(case: Case, table: str) -> None:
    made = case.years[0].starts_on
    empty: dict[str, Any] = dict.fromkeys(SHAPES[table].model_fields) | {"created_at": made, "updated_at": made}
    assert case.rows[table]
    for row in case.rows[table]:
        SHAPES[table].model_validate(SimpleNamespace(**{**empty, **row}), from_attributes=True)


def test_nothing_has_happened_yet_that_lies_ahead(case: Case) -> None:
    planned = {"scheduled_start", "scheduled_end", "starts_at", "ends_at", "due_by", "due_at", "closes_at",
               "valid_until", "expires_at", "computed_at", "opens_at"}  # fmt: skip
    late = {
        f"{table}.{name}"
        for table, content in case.rows.items()
        for row in content
        for name, value in row.items()
        if name.endswith("_at") and name not in planned and hasattr(value, "date") and value.date() >= case.today
    }
    assert late == set()


def test_everybody_had_a_decision_at_the_end_of_each_year(case: Case) -> None:
    runs = case.rows["rollover_runs"]
    decided: dict[str, set[str]] = defaultdict(set)
    for row in case.rows["promotion_decisions"]:
        assert row["learner_id"] not in decided[row["run_id"]]
        decided[row["run_id"]].add(row["learner_id"])
    assert len(runs) == 2
    for run, year in zip(runs, case.years, strict=False):
        assert decided[run["id"]] == {one.id for one, _ in case.kit.here[year.index]}


def test_gifts_reach_the_bank(case: Case) -> None:
    taken = case.life.takings()
    given = sum(row["amount"] for row in case.rows["donations"])
    assert given and sum(day[BANK] for day in taken.values()) == given == -sum(day[GIFTS] for day in taken.values())
    both = together(taken, taken)
    assert sum(day[BANK] for day in both.values()) == 2 * given
    assert all(sum(day.values()) == 0 for day in both.values())


def test_scores_fit_the_answers(case: Case) -> None:
    points: dict[str, int] = defaultdict(int)
    right = {row["id"]: {one["id"] for one in row["options"] if one["correct"]} for row in case.rows["question_items"]}
    assert all(len(one) == 1 for one in right.values())
    for row in case.rows["test_responses"]:
        assert row["auto_score"] == int(set(row["selected_option_ids"]) == right[row["item_id"]])
        points[row["attempt_id"]] += row["auto_score"]
    assert all(points[row["id"]] == row["score_points"] for row in case.rows["test_attempts"])


def test_aid_stays_inside_the_budget(case: Case) -> None:
    budget = {row["id"]: row["budget_amount"] for row in case.rows["aid_programmes"]}
    for award in case.rows["aid_awards"]:
        budget[award["programme_id"]] -= award["amount"]
    assert min(budget.values()) >= 0


def test_answers_of_surveys_carry_no_name(case: Case) -> None:
    for row in case.rows["survey_responses"]:
        assert row["anonymous"] and "respondent_profile_id" not in row
        assert row["submitted_at"].timestamp() % 86_400 == 0


def test_the_learners_of_the_accounts_have_something_everywhere(case: Case) -> None:
    learners = {one.id for one in case.kit.focus}
    for table in ("course_progress", "test_attempts", "mastery_records", "learning_paths", "engagement_snapshots",
                  "issued_credentials", "portfolios", "learner_media_consents", "issued_documents"):  # fmt: skip
        assert any(row["learner_id"] in learners for row in case.rows[table]), table


def test_rows_for_all_are_marked_as_made_up() -> None:
    for table, rows in SHARED:
        assert rows and all("tenant_id" not in row or row["tenant_id"] is None for row in rows)
        if table in ("accreditation_frameworks", "statutory_return_packs"):
            assert all(row["demo"] for row in rows)


def test_each_course_shows_what_its_learners_know(case: Case) -> None:
    known = {row["outcome_id"] for row in case.rows["mastery_records"]}
    parts: dict[str, set[str]] = {}
    for row in case.rows["course_modules"]:
        parts.setdefault(row["course_space_id"], set()).update(row["outcome_ids"])
    assert all(outcomes & known for outcomes in parts.values())
