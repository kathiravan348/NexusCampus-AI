"""Who teaches what in the Matric school: whole weeks, loads a teacher can carry, class teachers who teach the class."""

from collections import Counter
from datetime import date

import pytest

from nexus.demo.calendar import academic_years
from nexus.demo.matric import MATRIC
from nexus.demo.people import Community, build
from nexus.demo.teaching import _match

YEARS = academic_years(date(2026, 12, 28))
WEEK = 44


@pytest.fixture(scope="module")
def community() -> Community:
    return build(MATRIC, YEARS)


def test_every_class_has_a_full_week_and_no_subject_twice() -> None:
    for level in MATRIC.levels:
        for section in level.sections:
            lessons = level.lessons_of(section)
            assert sum(lesson.periods for lesson in lessons) == (25 if level.program == "KG" else WEEK)
            assert len({lesson.subject for lesson in lessons}) == len(lessons)
            assert {lesson.subject for lesson in lessons} <= MATRIC.subjects.keys()


def test_nobody_teaches_more_than_a_week_can_hold(community: Community) -> None:
    for year in YEARS:
        load = Counter[str]()
        for one in community.teaching.lessons:
            if one.year == year.index:
                load[one.teacher] += one.lesson.periods
        first = year.starts_on
        teachers = {
            s.id for s in community.everyone if s.job.teaching and s.job.department != "Leadership" and s.is_here(first)
        }
        assert len(teachers) == 73
        assert set(load) == teachers
        assert min(load.values()) >= 12 and max(load.values()) <= 34


def test_a_class_teacher_teaches_the_class_and_leads_no_other(community: Community) -> None:
    job = {member.id: member.job.code for member in community.everyone}
    for year in YEARS:
        leaders = {key[1:]: who for key, who in community.teaching.leaders.items() if key[0] == year.index}
        assert len(leaders) == len(set(leaders.values())) == 44
        for level in MATRIC.levels:
            for section in level.sections:
                who = leaders[level.code, section]
                assert job[who] == level.teachers
                subjects = {
                    x.lesson.subject
                    for x in community.teaching.of(year.index, who)
                    if (x.level.code, x.section) == (level.code, section)
                }
                assert len(subjects) >= (3 if level.program != "KG" else 4)


def test_a_teacher_gives_their_own_subject_and_new_classes_each_year(community: Community) -> None:
    expert = {member.id: member.expert for member in community.everyone}
    assert all(x.lesson.expert == expert[x.teacher] for x in community.teaching.lessons if x.lesson.by == "expert")
    leaders = community.teaching.leaders
    same = sum(
        leaders[1, level, section] == leaders[2, level, section] for year, level, section in leaders if year == 2
    )
    assert same < 5


def test_one_class_in_three_from_class_6_is_taught_in_tamil() -> None:
    titles = [level.title(section) for level in MATRIC.levels for section in level.sections]
    assert sum("Tamil medium" in title for title in titles) == 5
    assert "Class 6 C (Tamil medium)" in titles


def test_too_few_teachers_are_reported() -> None:
    assert _match({("1", "A"): ["x", "y"], ("1", "B"): ["x"]}) == {("1", "A"): "y", ("1", "B"): "x"}
    with pytest.raises(LookupError, match="no class teacher"):
        _match({("1", "A"): ["x"], ("1", "B"): ["x"]})
