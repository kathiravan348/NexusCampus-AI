"""What holds for each institution of the demo but the Matric one, which other files look at (NEX-899)."""

import json
from collections import Counter, defaultdict
from datetime import date
from types import SimpleNamespace
from typing import Any

import pytest
from sqlalchemy import UniqueConstraint

from nexus.core.models import Base
from nexus.demo.calendar import academic_years
from nexus.demo.chart import BANK, CASH
from nexus.demo.institutions import Institution
from nexus.demo.load import plan_rows, tables_of
from tests.demo import test_campus, test_exams_and_news, test_house, test_school_life
from tests.demo.schools import TESTED

SHAPES = {**test_exams_and_news.SHAPES, **test_campus.SHAPES, **test_house.SHAPES, **test_school_life.SHAPES}
TODAY = date(2026, 12, 28)
#: Words of the Matric school that must not come along to another one.
MATRIC_WORDS = ("Madurai", "Vaigai Thendral", "vaigaithendral", "Matric", "Pandiya", "Meenambal")


class Case:
    def __init__(self, school: Institution) -> None:
        self.school, self.years = school, academic_years(TODAY)
        tables, _, self.house = plan_rows(school, TODAY)
        self.rows: dict[str, list[dict[str, Any]]] = defaultdict(list)
        self.blocks = tables
        for table, content in tables:
            self.rows[table] += content


@pytest.fixture(scope="module", params=[one for key, one in TESTED.items() if key != "matric"], ids=lambda x: x.key)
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


def test_all_rows_of_a_block_have_the_same_columns(case: Case) -> None:
    """The loader takes the columns from the first row; others would be lost without a word."""
    for table, content in case.blocks:
        assert len({frozenset(row) for row in content}) <= 1, table


def test_nobody_and_no_room_is_needed_twice(case: Case) -> None:
    slots = case.rows["timetable_slots"]
    who = [(x["staff_profile_ids"][0], x["weekday"], x["start"], x["academic_year_id"]) for x in slots]
    where = [(x["room_id"], x["weekday"], x["start"], x["academic_year_id"]) for x in slots]
    assert slots and len(set(who)) == len(set(where)) == len(slots)


def test_the_product_can_read_the_rows(case: Case) -> None:
    made, wrong = case.years[0].starts_on, {}
    for table, shape in SHAPES.items():
        found = case.rows.get(table, [])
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


def test_no_post_has_more_people_than_the_product_takes(case: Case) -> None:
    on = Counter(row["position_id"] for row in case.rows["staff_employments"] if row["status"] != "left")
    for row in case.rows["positions"]:
        assert on[row["id"]] == row["filled_count"] <= row["headcount"] <= 500


def test_no_words_of_another_institution(case: Case) -> None:
    found = {
        (table, word)
        for table, content in case.rows.items()
        for word in MATRIC_WORDS
        if word in json.dumps(content, default=str, ensure_ascii=False)
    }
    assert {pair for pair in found if pair[0] not in ("people", "alumni", "leads")} == set()


#: These fill while the product is used; see `tests/db/test_demo_load.py`.
FILLED_BY_USE = {"M10", "M11", "M28", "M82", "M83", "M84"}
#: Known here by the tenant only: its own rows come with provisioning, or it needs another system.
WRITTEN_WITH_THE_TENANT = {"M01", "M05", "M75", "M76", "M77", "M79", "M92"}


def test_no_area_that_is_switched_on_is_empty_and_none_that_is_off_is_filled(case: Case) -> None:
    filled = {table for table, content in case.rows.items() if content}
    for number in range(1, 93):
        module = f"M{number:02d}"
        own = tables_of(module)
        if module in case.school.without:
            assert not own & filled, module
        elif own and module not in FILLED_BY_USE | WRITTEN_WITH_THE_TENANT:
            assert own & filled, module


def test_the_database_rules_hold(case: Case) -> None:
    """Unique values, needed values and references as the tables ask for them; the rest is left to the database."""
    for number in range(1, 93):
        tables_of(f"M{number:02d}")
    known, wrong = Base.metadata.tables, set[str]()
    ids = {name: {row["id"] for row in content if "id" in row} for name, content in case.rows.items()}
    for name, content in case.rows.items():
        table = known.get(name)
        if table is None or not content:
            continue
        have = set(content[0])
        unique = [[x.name for x in rule.columns] for rule in table.constraints if isinstance(rule, UniqueConstraint)]
        for columns in [one for one in unique if set(one) <= have]:
            found = [tuple(row[x] for x in columns) for row in content]
            values = [str(one) for one in found if None not in one]
            if len(values) != len(set(values)):
                wrong.add(f"{name}: twice {columns}")
        for column in table.columns:
            given = column.name in have or column.server_default is not None or column.identity is not None
            if not given and not column.nullable:
                wrong.add(f"{name}: {column.name} is not given")
            if column.name in have and not column.nullable and any(row[column.name] is None for row in content):
                wrong.add(f"{name}: {column.name} is missing")
        for link in table.foreign_keys:
            of, there = link.parent.name, link.column.table.name
            # Some roles come with the tenant.
            if link.column.name != "id" or of not in have or of == "role_id" or not ids.get(there):
                continue
            if of.endswith("_id") and not {row[of] for row in content if row[of] is not None} <= ids[there]:
                wrong.add(f"{name}: {of} points nowhere")
    assert wrong == set()
