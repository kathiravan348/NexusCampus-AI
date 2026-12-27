"""Rooms, bell times and the timetable of each year as table rows (M16, NEX-895)."""

from dataclasses import dataclass

from nexus.demo.calendar import AcademicYear
from nexus.demo.institutions import Institution
from nexus.demo.structure import Row, Tables, group_id, offering_id, year_id
from nexus.demo.teaching import Taught, Teaching
from nexus.demo.week import timetable


@dataclass(frozen=True)
class Slot:
    id: str
    taught: Taught
    weekday: int
    start: str
    end: str
    room: str


def _room_id(school: Institution, code: str) -> str:
    return f"room-{school.short}-{code}".lower()


def slots(school: Institution, years: tuple[AcademicYear, ...], teaching: Teaching) -> list[Slot]:
    result = []
    for year in years:
        for one in timetable(school, year.index, teaching.lessons):
            level, section = one.taught.level, one.taught.section
            bell = school.weeks[level.week].bells[one.period]
            group = group_id(school, year, level.code, section).removeprefix("clg-")
            slot = f"tts-{group}-{one.weekday}-{bell.start.replace(':', '')}"
            result.append(Slot(slot, one.taught, one.weekday, bell.start, bell.end, _room_id(school, one.room)))
    return result


def tables(school: Institution, years: tuple[AcademicYear, ...], plan: list[Slot]) -> Tables:
    base = {"tenant_id": school.tenant_id, "institution_id": school.institution_id}
    place = {**base, "campus_id": school.campus_id, "active": True}
    rooms: list[Row] = [
        {
            "id": _room_id(school, f"{level.code}-{section}"),
            **place,
            "code": f"{level.code}-{section}",
            "name": f"Classroom {level.code} {section}",
            "kind": "classroom",
            "capacity": level.size + 4,
        }
        for level in school.levels
        for section in level.sections
    ]
    rooms += [
        {"id": _room_id(school, code), **place, "code": code, "name": x.name, "kind": x.kind, "capacity": x.capacity}
        for code, x in school.rooms.items()
    ]
    bells = [
        {
            "id": f"bell-{school.short}-{key}",
            **base,
            "name": week.name,
            "periods": [
                {
                    "code": bell.label.replace(" ", "-").lower(),
                    "label": bell.label,
                    "start": bell.start,
                    "end": bell.end,
                    "isBreak": bell.is_break,
                }
                for bell in week.bells
            ],
        }
        for key, week in school.weeks.items()
    ]
    rows = [
        {
            "id": slot.id,
            "tenant_id": school.tenant_id,
            "academic_year_id": year_id(school, year),
            "period_id": None,
            "subject_offering_id": offering_id(school, year, slot.taught),
            "weekday": slot.weekday,
            "start": slot.start,
            "end": slot.end,
            "room_id": slot.room,
            "staff_profile_ids": [slot.taught.teacher],
            "effective_from": year.starts_on,
            "effective_to": year.ends_on,
            "published": True,
        }
        for slot in plan
        for year in (years[slot.taught.year],)
    ]
    return [("rooms", rooms), ("bell_schedules", bells), ("timetable_slots", rows)]
