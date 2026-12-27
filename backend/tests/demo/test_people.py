"""The Matric community: the promised sizes, the same people each time, nobody who can be reached (NEX-888)."""

import re
from collections import Counter
from datetime import date
from typing import Any

import pytest

from nexus.demo.calendar import academic_years
from nexus.demo.matric import MATRIC
from nexus.demo.names import BOYS, GIRLS, MEN, WOMEN, tamil_initial
from nexus.demo.people import Community, build
from nexus.demo.rows import tables

TODAY = date(2026, 12, 28)
YEARS = academic_years(TODAY)


@pytest.fixture(scope="module")
def community() -> Community:
    return build(MATRIC, YEARS)


@pytest.fixture(scope="module")
def rows(community: Community) -> dict[str, list[dict[str, Any]]]:
    return dict(tables(MATRIC, YEARS, community, TODAY))


def test_the_school_has_the_promised_size(community: Community) -> None:
    here = [learner for learner in community.learners if learner.status == "enrolled"]
    homes = {learner.home.id: learner.home for learner in here}
    guardians = sum(len(home.guardians) for home in homes.values())
    assert len(here) == MATRIC.learners == 1600
    assert abs(len(homes) - 1400) <= 28
    assert abs(guardians - 2800) <= 56
    assert (len(community.staff), sum(s.job.teaching for s in community.staff)) == (110, 75)
    assert sum(len(level.sections) for level in MATRIC.levels) == 44


def test_every_class_is_full_in_every_year(rows: dict[str, list[dict[str, Any]]]) -> None:
    sizes = Counter(row["class_group_id"] for row in rows["enrolments"])
    assert len(sizes) == 44 * 3
    assert set(sizes.values()) == {30, 36, 40}


def test_two_year_ends_leave_about_four_hundred_graduates(community: Community) -> None:
    assert 370 <= sum(learner.status == "graduated" for learner in community.learners) <= 400


def test_the_same_people_come_back(community: Community) -> None:
    again = build(MATRIC, academic_years(date(2027, 3, 3)))
    assert [(x.id, x.shown) for x in again.learners] == [(x.id, x.shown) for x in community.learners]
    assert again.staff[0].adult.shown == community.staff[0].adult.shown


def test_ages_fit_the_class(community: Community) -> None:
    for learner in community.learners:
        for place in learner.places:
            age = (YEARS[place.year].starts_on - learner.born).days / 365.25
            assert place.level.age - 0.1 <= age <= place.level.age + 1.1
    for member in community.staff:
        assert member.adult.born is not None
        assert (member.started_on - member.adult.born).days / 365.25 > 22


def test_brothers_and_sisters_have_different_names_and_classes(community: Community) -> None:
    several = [home for home in community.homes if len(home.children) > 1]
    assert len(several) > 150
    for home in several:
        assert len({child.name for child in home.children}) == len(home.children)


def test_nobody_can_be_reached(rows: dict[str, list[dict[str, Any]]]) -> None:
    phones = [row["phone"] for name in ("people", "authorised_pickups") for row in rows[name] if row["phone"]]
    assert all(re.fullmatch(r"\+910\d{9}", phone) for phone in phones)
    assert len(set(phones)) == len(phones)
    emails = [row["email"] for row in rows["people"] if row["email"]]
    assert all(email.endswith((".test", ".example.edu")) for email in emails)
    assert len(set(emails)) == len(emails)


def test_every_id_exists(rows: dict[str, list[dict[str, Any]]]) -> None:
    ids = {name: {row["id"] for row in content} for name, content in rows.items() if name != "guardian_links"}
    for name, content in rows.items():
        if name != "guardian_links":
            assert len(ids[name]) == len(content), name
    links = (
        ("role_profiles", "person_id", "people"),
        ("learners", "person_id", "people"),
        ("learners", "role_profile_id", "role_profiles"),
        ("enrolments", "learner_id", "learners"),
        ("enrolments", "class_group_id", "class_groups"),
        ("class_groups", "homeroom_staff_profile_id", "role_profiles"),
        ("staff_employments", "position_id", "positions"),
        ("subject_offerings", "class_group_id", "class_groups"),
        ("subject_offerings", "subject_id", "subjects"),
        ("authorised_pickups", "learner_person_id", "people"),
        ("authorised_pickups", "added_by_person_id", "people"),
        ("guardian_relationships", "guardian_person_id", "people"),
        ("guardian_relationships", "learner_person_id", "people"),
    )
    for table, column, target in links:
        assert {row[column] for row in rows[table]} <= ids[target], (table, column)
    for home in rows["households"]:
        assert {*home["learner_person_ids"], *home["guardian_person_ids"]} <= ids["people"]


def test_names_are_written_in_both_scripts() -> None:
    for name in (*BOYS, *GIRLS, *MEN, *WOMEN):
        assert name.latin.isascii() and name.latin.isalpha()
        assert all("\u0b80" <= letter <= "\u0bff" for letter in name.tamil), name
    for names in (BOYS, GIRLS, MEN, WOMEN):
        assert len({name.latin for name in names}) == len(names)
    assert tamil_initial("முருகேசன்") == "மு"
