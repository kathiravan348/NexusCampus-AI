"""Report cards of each finished term and year, worked out by the product's own `result_of` (M22, NEX-897)."""

from collections import defaultdict
from datetime import date, timedelta
from decimal import Decimal

from nexus.demo.attendance import at
from nexus.demo.calendar import AcademicYear
from nexus.demo.exams import Exams, Paper, on_roll, subject_of
from nexus.demo.institutions import Institution
from nexus.demo.people import Community
from nexus.demo.structure import Row, Tables, group_id, year_id
from nexus.modules.m20.models import Assessment
from nexus.modules.m20.results import Cell, result_of
from nexus.modules.m20.schemas import GradeBand

#: From this mean of all subjects on; the few sentences are the same for many, as in life.
REMARKS = (
    (90, "Outstanding work in every subject. Keep it up."),
    (80, "Very good results. A little more care in the longer answers will bring full marks."),
    (70, "Good and steady work. Revise a little every day."),
    (60, "Good effort. Practise more sums and read aloud at home."),
    (50, "Can do better. Finish the homework on time and ask in class when something is not clear."),
    (0, "Needs regular help. Parents are asked to meet the class teacher."),
)


def _remark(percents: list[float]) -> str:
    mean = sum(percents) / len(percents)
    return next(text for lowest, text in REMARKS if mean >= lowest)


def _periods(year: AcademicYear, key: str, today: date) -> list[tuple[str | None, date, date]]:
    """Every term that is over with its marks in, and the whole year."""
    spans: list[tuple[str | None, date, date]] = [
        (f"{key}-t{n}", term.starts_on, term.ends_on) for n, term in enumerate(year.terms, 1)
    ]
    return [span for span in [*spans, (None, year.starts_on, year.ends_on)] if span[2] + timedelta(12) < today]


def tables(
    school: Institution, years: tuple[AcademicYear, ...], community: Community, exams: Exams, today: date
) -> Tables:
    bands = [GradeBand.model_validate(band) for band in school.bands]
    by_class: dict[tuple[int, str, str], list[Paper]] = defaultdict(list)
    for paper in exams.papers:
        if paper.status == "published":
            by_class[paper.taught.year, paper.taught.level.code, paper.taught.section].append(paper)
    rows: list[Row] = []
    for (index, level, section), learners in on_roll(community).items():
        year = years[index]
        # By name, as the product orders the lines of a card.
        papers = sorted(by_class[index, level, section], key=lambda one: subject_of(school, one)[1].lower())
        for period, first, last in _periods(year, year_id(school, year), today):
            own = [one for one in papers if first <= one.day <= last]
            if not own:
                continue
            found = {one.id: Assessment(id=one.id, max_marks=Decimal(one.held.exam.marks)) for one in own}
            weights = {one.id: Decimal(one.held.exam.weight) for one in own}
            subjects = list(dict.fromkeys(subject_of(school, one)[0] for one in own))
            made = at(last + timedelta(9), 11, 0)
            for learner in learners:
                lines: list[Row] = []
                percents: list[float] = []
                for subject in subjects:
                    cells = {}
                    for one in own:
                        if subject_of(school, one)[0] == subject:
                            marks = exams.marks[one.id][learner.id]
                            state = Cell("absent", None) if marks is None else Cell("marked", Decimal(marks))
                            cells[one.id] = state
                    result = result_of(cells, found, weights, bands)
                    percents.append(result.percent or 0.0)
                    lines.append({"subjectId": subject, "grade": result.grade, "marksPercent": result.percent})
                name = "year" if period is None else period.rsplit("-", 1)[-1]
                rows.append(
                    {
                        "id": f"rpc-{learner.id.removeprefix('lrn-')}-{year.starts_on.year}-{name}",
                        "tenant_id": school.tenant_id,
                        "learner_id": learner.id,
                        "academic_year_id": year_id(school, year),
                        "period_id": period,
                        "class_group_id": group_id(school, year, level, section),
                        "template_id": "standard",
                        "lines": lines,
                        "overall_remark": _remark(percents),
                        "status": "published",
                        "published_at": made + timedelta(2),
                        "created_at": made,
                        "updated_at": made + timedelta(2),
                    }
                )
    return [("report_cards", rows)]
