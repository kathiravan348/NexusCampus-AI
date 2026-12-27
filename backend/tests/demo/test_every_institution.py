"""What holds for each institution of the demo but the Matric one, which other files look at (NEX-899)."""

import json
from collections import Counter, defaultdict
from datetime import date
from types import SimpleNamespace
from typing import Any

import pytest

from nexus.demo.calendar import academic_years
from nexus.demo.chart import BANK, CASH
from nexus.demo.institutions import Institution
from nexus.demo.load import plan_rows
from nexus.demo.run import INSTITUTIONS
from tests.demo import test_campus, test_exams_and_news, test_house, test_school_life

SHAPES = {**test_exams_and_news.SHAPES, **test_campus.SHAPES, **test_house.SHAPES, **test_school_life.SHAPES}
TODAY = date(2026, 12, 28)
#: Words of the Matric school that must not come along to another one.
MATRIC_WORDS = ("Madurai", "Vaigai Thendral", "vaigaithendral", "Matric", "Pandiya", "Meenambal")


class Case:
    def __init__(self, school: Institution) -> None:
        self.school, self.years = school, academic_years(TODAY)
        tables, _, self.house = plan_rows(school, TODAY)
        self.rows: dict[str, list[dict[str, Any]]] = defaultdict(list)
        for table, content in tables:
            self.rows[table] += content


@pytest.fixture(
    scope="module", params=[one for key, one in INSTITUTIONS.items() if key != "matric"], ids=lambda x: x.key
)
def case(request: pytest.FixtureRequest) -> Case:
    return Case(request.param)


def test_every_class_is_full_in_every_year(case: Case) -> None:
    size = Counter(row["class_group_id"] for row in case.rows["enrolments"])
    planned = [level.size for _ in case.years for level in case.school.levels for _ in level.sections]
    assert sorted(size.values()) == sorted(planned)


def test_ids_are_unique(case: Case) -> None:
    for table, content in case.rows.items():
        ids = [row["id"] for row in content if "id" in row]
        # A stop has its number inside its route.
        assert len(ids) == len(set(ids)) or table == "transport_route_stops", table


def test_nobody_and_no_room_is_needed_twice(case: Case) -> None:
    slots = case.rows["timetable_slots"]
    for of in (lambda row: row["staff_profile_ids"][0], lambda row: row["room_id"]):
        used = [(of(row), row["weekday"], row["start"], row["academic_year_id"]) for row in slots]
        assert used and len(used) == len(set(used))


def test_the_product_can_read_the_rows(case: Case) -> None:
    made, wrong = case.years[0].starts_on, {}
    for table, shape in SHAPES.items():
        found = case.rows[table]
        lists: dict[str, Any] = {name: [] for name in test_campus.JOINED if name in shape.model_fields}
        empty = dict.fromkeys(shape.model_fields) | lists
        empty |= {"created_at": made, "updated_at": made, "balance": 0, "ai_generated": True}
        for row in found[:: max(1, len(found) // 300)]:
            if table == "report_cards":
                row = {**row, "lines": [{**line, "remark": None} for line in row["lines"]]}
            try:
                shape.model_validate(SimpleNamespace(**{**empty, **row}), from_attributes=True)
            except ValueError as error:
                wrong[table] = str(error)[:300]
                break
    assert wrong == {}


def test_the_books_balance_and_the_bank_is_never_empty(case: Case) -> None:
    held = Counter[str]()
    for entry in sorted(case.house.books.entries, key=lambda x: (x.day, x.opens is None)):
        assert sum(entry.sums.values()) == 0, entry.text
        if entry.opens:
            held = Counter()
        held.update(entry.sums)
        assert held[CASH] >= 0 and (held[BANK] > 0 or not entry.opens), (entry.day, entry.text, held[BANK])


def test_no_words_of_another_institution(case: Case) -> None:
    found = {
        (table, word)
        for table, content in case.rows.items()
        for word in MATRIC_WORDS
        if word in json.dumps(content, default=str, ensure_ascii=False)
    }
    assert {pair for pair in found if pair[0] not in ("people", "alumni", "leads")} == set()
