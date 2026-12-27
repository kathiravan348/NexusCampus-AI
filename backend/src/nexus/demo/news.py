"""Notices, meetings with parents, and messages between parents and class teachers (M24, NEX-897)."""

import random
from datetime import date, datetime, timedelta

from nexus.demo.accounts import parent_of_two
from nexus.demo.attendance import at
from nexus.demo.calendar import AcademicYear
from nexus.demo.exams import Held, on_roll
from nexus.demo.institutions import Institution, News
from nexus.demo.people import Community, Learner
from nexus.demo.structure import Row, Tables, group_id

#: A meeting takes a quarter of an hour, from 9:30 on.
SLOTS = 12
BOOKED = {"past": 0.75, "ahead": 0.4}
MEETING_NOTES = (None, None, None, "I would like to talk about the maths marks.", "Can we meet in the library?")
TALKS_A_CLASS = 2
TALKS_OF_THE_DEMO = 9


def _audience(school: Institution, year: AcademicYear, to: str) -> Row:
    if not to:
        return {"kind": "everyone", "ids": []}
    if to in ("guardian", "teacher"):
        return {"kind": "roles", "ids": [to]}
    names = set(to.split())
    levels = [level for level in school.levels if level.program in names or level.code in names]
    ids = [group_id(school, year, level.code, section) for level in levels for section in level.sections]
    return {"kind": "class_groups", "ids": ids}


def _notices(
    school: Institution, years: tuple[AcademicYear, ...], community: Community, held: list[Held], today: date
) -> list[Row]:
    found: list[tuple[datetime, News, AcademicYear]] = []
    for year in years:
        for one in school.notices:
            found.append((at(year.starts_on + timedelta(one.day - 1), 16, 0), one, year))
        for day, name in year.holidays:
            text = f"School is closed on {day:%A, %d %B %Y} for {name}. Classes go on the next school day."
            found.append((at(day - timedelta(5), 16, 0), News(0, f"Holiday: {name}", text), year))
    for exam in held:
        if exam.exam.official:
            first, last = exam.days[0], exam.days[-1]
            text = (
                f"The {exam.exam.name.lower()} is from {first:%d %B} to {last:%d %B %Y}, {exam.exam.start} to "
                f"{exam.exam.end}. Hall tickets and the timetable are in the app. Please come 15 minutes early."
            )
            examined = " ".join(sorted(school.examined))
            news = News(0, f"{exam.exam.name}: dates", text, examined, acknowledge=True)
            found.append((min(at(first - timedelta(21), 16, 0), at(today - timedelta(3), 16, 0)), news, exam.year))
    now = at(today, 0, 0)
    # What goes out in the coming days is planned already; anything later nobody has written yet.
    found = sorted((one for one in found if one[0] < now + timedelta(10)), key=lambda one: (one[0], one[1].title))
    rows = []
    for n, (goes_out, one, year) in enumerate(found, 1):
        written = min(goes_out, now) - timedelta(hours=5)
        rows.append(
            {
                "id": f"ntc-{school.short}-{n:03d}",
                "tenant_id": school.tenant_id,
                "institution_id": school.institution_id,
                "title": one.title,
                "body": one.text,
                "audience": _audience(school, year, one.to),
                "channels": ["in_app"],
                "requires_acknowledgement": one.acknowledge,
                "publish_at": goes_out,
                "expires_at": goes_out + timedelta(45 if one.day else 21),
                "status": "published" if goes_out < now else "scheduled",
                "created_by_staff_profile_id": community.staff[n % 2].id,
                "created_at": written,
                "updated_at": written,
            }
        )
    return rows


def _saturday(year: AcademicYear, day: date, step: int) -> date:
    day += timedelta(step)
    while day.weekday() != 5 or any(day == holiday for holiday, _ in year.holidays):
        day += timedelta(step)
    return day


def _meetings(school: Institution, year: AcademicYear, community: Community, today: date) -> Tables:
    """Two Saturdays: the last one, and the next one, for which parents still book."""
    rng, classes = random.Random(f"{school.key}:meetings"), on_roll(community)  # noqa: S311
    parent, child = parent_of_two(community)
    slots: list[Row] = []
    bookings: list[Row] = []
    for when, day in (("past", _saturday(year, today, -1)), ("ahead", _saturday(year, today + timedelta(2), 1))):
        for (index, level, section), teacher in community.teaching.leaders.items():
            if index != year.index:
                continue
            learners = classes[index, level, section]
            guests = rng.sample(learners, SLOTS)
            if child in learners and child not in guests:
                guests[0] = child
            for n in range(SLOTS):
                minutes = 9 * 60 + 30 + 15 * n
                slot = f"mts-{school.short}-{level}{section}-{day:%m%d}-{n + 1:02d}".lower()
                slots.append(
                    {
                        "id": slot,
                        "tenant_id": school.tenant_id,
                        "staff_profile_id": teacher,
                        "date": day,
                        "start": f"{minutes // 60:02d}:{minutes % 60:02d}",
                        "end": f"{(minutes + 15) // 60:02d}:{(minutes + 15) % 60:02d}",
                        "mode": "in_person",
                        "location": f"Classroom {level} {section}",
                        "capacity": 1,
                    }
                )
                one = guests[n]
                if one is not child and rng.random() > BOOKED[when]:
                    continue
                asked = at(min(day, today) - timedelta(rng.randint(1, 6)), rng.randint(17, 20), rng.randint(0, 59))
                came = rng.choices(("attended", "no_show", "cancelled"), (88, 7, 5))[0]
                bookings.append(
                    {
                        "id": slot.replace("mts-", "mtb-", 1),
                        "tenant_id": school.tenant_id,
                        "slot_id": slot,
                        "guardian_person_id": parent.id if one is child else one.home.guardians[0].id,
                        "learner_id": one.id,
                        "status": "booked" if when == "ahead" else came,
                        "note": rng.choice(MEETING_NOTES),
                        "created_at": asked,
                        "updated_at": at(day, 13, 0) if when == "past" else asked,
                    }
                )
    bookings.sort(key=lambda row: (row["created_at"], row["id"]))
    return [("meeting_slots", slots), ("meeting_bookings", bookings)]


def _messages(school: Institution, year: AcademicYear, community: Community, today: date) -> Tables:
    rng, classes = random.Random(f"{school.key}:messages"), on_roll(community)  # noqa: S311
    person = {one.id: one.adult.id for one in community.staff}
    parent, child = parent_of_two(community)
    threads: list[Row] = []
    messages: list[Row] = []

    def talk(kind: str, subject: str, people: list[str], said: list[tuple[str, str]], group: str | None) -> None:
        id_ = f"mth-{school.short}-{len(threads) + 1:04d}"
        # One message an evening at most, the last one within the last two weeks.
        last = today - timedelta(rng.randint(1, 14))
        sent = [
            at(last - timedelta(len(said) - 1 - n), rng.randint(17, 20), rng.randint(0, 59)) for n in range(len(said))
        ]
        threads.append(
            {
                "id": id_,
                "tenant_id": school.tenant_id,
                "institution_id": school.institution_id,
                "kind": kind,
                "subject": subject,
                "participant_person_ids": people,
                "class_group_id": group,
                "last_message_at": sent[-1],
                "archived": False,
                "created_at": sent[0],
                "updated_at": sent[-1],
            }
        )
        for n, ((sender, body), when) in enumerate(zip(said, sent, strict=True), 1):
            # The last message of every third talk is still unread.
            unread = n == len(said) and len(threads) % 3 == 0
            messages.append(
                {
                    "id": f"{id_.replace('mth-', 'msg-', 1)}-{n}",
                    "tenant_id": school.tenant_id,
                    "thread_id": id_,
                    "sender_person_id": sender,
                    "body": body,
                    "attachment_ids": [],
                    "sent_at": when,
                    "read_by_person_ids": [sender] if unread else people,
                }
            )

    def direct(one: Learner, teacher: str, guardian: str, turn: int) -> None:
        chosen = school.talks[turn % len(school.talks)]
        lines = [line.format(child=one.name.latin) for line in chosen.lines]
        said = [(teacher if n % 2 else guardian, line) for n, line in enumerate(lines)]
        talk("direct", chosen.subject, [guardian, teacher], said, None)

    for (index, level, section), leader in community.teaching.leaders.items():
        if index != year.index:
            continue
        learners, teacher = classes[index, level, section], person[leader]
        own = child in learners
        for turn, one in enumerate(rng.sample(learners, TALKS_OF_THE_DEMO if own else TALKS_A_CLASS)):
            if one is not child:
                direct(one, teacher, one.home.guardians[0].id, turn + rng.randint(0, 6))
        if own:
            direct(child, teacher, parent.id, 3)
        homes = [parent.id if one.home is child.home else one.home.guardians[0].id for one in learners]
        said = [
            (teacher, "Good evening. The books for the next unit are in the school shop."),
            (teacher, "Please send a hat and a water bottle for the sports hour on Friday."),
        ]
        name = f"Parents of {next(one for one in school.levels if one.code == level).title(section)}"
        people = list(dict.fromkeys([teacher, *homes]))
        talk("class_group", name, people, said, group_id(school, year, level, section))
    return [("message_threads", threads), ("thread_messages", messages)]


def tables(
    school: Institution, years: tuple[AcademicYear, ...], community: Community, held: list[Held], today: date
) -> Tables:
    return [
        ("notices", _notices(school, years, community, held, today)),
        *_meetings(school, years[-1], community, today),
        *_messages(school, years[-1], community, today),
    ]
