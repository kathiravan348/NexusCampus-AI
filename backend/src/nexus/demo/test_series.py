"""Mock tests of an academy with ranks, doubts, plans for weak topics and reports to parents (M40), NEX-906.

Ranks follow from the attempts: the same score is the same rank, and the percentile says how many did not do better."""

from bisect import bisect_right
from collections import defaultdict
from datetime import date, timedelta
from decimal import Decimal
from typing import NamedTuple

from nexus.demo.attendance import Rolls, at
from nexus.demo.calendar import AcademicYear
from nexus.demo.kit import Kit, stamp
from nexus.demo.online_tests import LETTERS
from nexus.demo.people import Learner, Place
from nexus.demo.prep_plan import Doubt, Prep, Series
from nexus.demo.structure import Tables, group_id, subject_id
from nexus.demo.syllabus import Syllabus

#: Questions of each part of a test.
PER_PART = 8
WRITES, SKIPS = 0.93, 0.14


class Item(NamedTuple):
    id: str
    right: str


class Mock(NamedTuple):
    id: str
    year: AcademicYear
    day: date


class TestSeries:
    def __init__(self, kit: Kit, prep: Prep, syllabus: Syllabus, rolls: Rolls) -> None:
        self.kit, self.prep, self.syllabus, self.random = kit, prep, syllabus, kit.random("test series")
        self.short = kit.school.short
        #: (bank, marks) → items; a bank is a subject's own.
        self.banks: dict[tuple[str, str], list[Item]] = {}
        #: Learner → (day of the test, percentile) of everything written.
        self.results: dict[str, list[tuple[str, date, int]]] = defaultdict(list)
        self.away: dict[tuple[str, int, int], int] = defaultdict(int)
        for row in rolls.exceptions:
            if row["status"] in ("absent", "on_leave"):
                month, day = row["session_id"][-4:-2], row["session_id"]
                self.away[row["learner_id"], self._year_of(day), int(month)] += 1
        for series in prep.series:
            for year in kit.years:
                self.season(series, year)
        self.doubts()

    def _year_of(self, session: str) -> int:
        """`ats-<class>-<year>-…-MMDD`: only the month counts, the year is that of its school year."""
        return next((year.index for year in self.kit.years if f"-{year.starts_on.year}-" in session), 0)

    def bank(self, series: Series, name: str) -> list[Item]:
        marks = f"{series.right:g}-{series.wrong:g}"
        if (name, marks) in self.banks:
            return self.banks[name, marks]
        kit, code = self.kit, f"{self.short}-mock-{name}-{marks}".lower().replace(".", "")
        made, author = at(kit.years[0].starts_on, 12, 0), kit.duty.head.id
        stamps = {"created_at": made, "updated_at": made}
        subject = self.subject(name)
        bank = kit.add("question_banks", id=f"qbk-{code}", institution_id=kit.school.institution_id,
                       code=f"MOCK-{name}-{marks}".replace(".", ""),
                       name=f"{kit.school.subjects[subject].name}: mock tests, {series.exam}",
                       subject_ids=[subject_id(kit.school, subject)], editor_staff_profile_ids=[author],
                       **stamps)  # fmt: skip
        found = self.banks[name, marks] = []
        for nth, text in enumerate(self.prep.questions[name], 1):
            stem, *answers = text.split("|")
            right = answers[0]
            self.random.shuffle(answers)
            options = [{"id": letter, "text": answer, "correct": answer == right}
                       for letter, answer in zip(LETTERS, answers, strict=True)]  # fmt: skip
            id_ = kit.add(
                "question_items", id=f"qit-{code}-{nth}", bank_id=bank, kind="single_choice", stem=stem,
                language="ta-IN" if name == "TAM" else "en-IN", options=options, accepted_answers=[],
                max_points=series.right, negative_points=series.wrong, difficulty=("easy", "medium", "hard")[nth % 3],
                outcome_ids=[], qti_identifier=f"qti-{code}-{nth}", source="manual", status="approved", version=1,
                created_by_profile_id=author, **stamps,
            )  # fmt: skip
            found.append(Item(id_, LETTERS[answers.index(right)]))
        return found

    def subject(self, bank: str) -> str:
        """The subject of the timetable that a bank belongs to: its code starts with that of the bank."""
        return next(code for code in self.kit.school.subjects if code.startswith(bank))

    def season(self, series: Series, year: AcademicYear) -> None:
        """The tests of one school year, as far as they lie behind us."""
        kit = self.kit
        days = [day for day in year.school_days() if day >= kit.start]
        held = [day for day in days[12 :: series.every * 6] if day < kit.today - timedelta(2)]
        if not held:
            return
        name = f"{series.code}-{year.starts_on.year}"
        id_ = f"tsr-{self.short}-{name}".lower()
        begun = at(days[0] - timedelta(3), 11, 0)
        now = year.index == kit.years[-1].index
        kit.add("test_series", id=id_, institution_id=kit.school.institution_id, code=name,
                name=f"{series.name} {year.starts_on.year}-{(year.starts_on.year + 1) % 100}", target_exam=series.exam,
                status="active" if now else "completed", created_at=begun,
                updated_at=begun if now else at(held[-1] + timedelta(1), 9, 0))  # fmt: skip
        levels = [level for level in kit.school.levels if level.code in series.levels]
        groups = [group_id(kit.school, year, level.code, section) for level in levels for section in level.sections]
        for nth, group in enumerate(groups, 1):
            kit.add("test_series_class_groups", series_id=id_, position=nth, class_group_id=group)
        people = [(one, place) for one, place in kit.here[year.index] if place.level.code in series.levels]
        for nth, day in enumerate(held, 1):
            mock = Mock(f"tst-{name}-{self.short}-{nth}".lower(), year, day)
            self.mock(series, id_, mock, nth, people, answers=now and nth == len(held))
        if now:
            self.weak(series, id_, people)
        if series.reports:
            self.reports(id_, year, held, [one for one, _ in people])

    def mock(self, series: Series, id_: str, mock: Mock, nth: int, people: list[tuple[Learner, Place]], *,
             answers: bool) -> None:  # fmt: skip
        """One test: everyone writes it on the same day. The single answers are kept for the newest one."""
        kit, rng = self.kit, self.random
        opens = at(mock.day, 6, 0)
        chosen = [(f"{mock.id}-{part}", rng.sample(self.bank(series, bank), PER_PART))
                  for part, (_, bank) in enumerate(series.parts, 1)]  # fmt: skip
        kit.add(
            "online_tests", id=mock.id, course_space_id=None, title=f"{series.name}: test {nth}", mode="graded",
            sections=[{"id": key, "title": title, "itemIds": [item.id for item in items], "pool": None}
                      for (key, items), (title, _) in zip(chosen, series.parts, strict=True)],
            time_limit_minutes=series.minutes, opens_at=opens, closes_at=at(mock.day, 21, 0), attempts_allowed=1,
            shuffle_options=True, show_results="after_close", pass_mark_bps=None, proctored=False, status="closed",
            created_at=opens - timedelta(days=7), updated_at=opens,
        )  # fmt: skip
        kit.add("test_series_tests", series_id=id_, position=nth, test_id=mock.id)
        full = Decimal(str(series.right)) * PER_PART * len(chosen)
        scores: dict[str, tuple[Decimal, list[Decimal]]] = {}
        for learner, _ in people:
            if learner not in kit.focus and rng.random() > WRITES:
                continue
            # Practice helps: a little more is known with each test.
            skill = min(0.97, max(0.2, kit.average(learner) / 100 - 0.08 + nth * 0.008 + rng.gauss(0, 0.05)))
            started = at(mock.day, 9 if rng.random() < 0.5 else 17, rng.randint(0, 9))
            attempt = f"tat-{mock.id[4:]}-{learner.id.removeprefix('lrn-')}"
            keep = answers or learner in kit.focus
            parts, order = list[Decimal](), 0
            for _, items in chosen:
                points = Decimal(0)
                for item in items:
                    order += 1
                    if rng.random() < SKIPS * (1.3 - skill):
                        continue
                    right = rng.random() < skill
                    gained = Decimal(str(series.right if right else -series.wrong))
                    points += gained
                    if keep:
                        letter = item.right if right else rng.choice([x for x in LETTERS if x != item.right])
                        kit.add("test_responses", id=f"trp-{attempt[4:]}-{order}", attempt_id=attempt, item_id=item.id,
                                selected_option_ids=[letter], flagged=False, auto_score=gained,
                                answered_at=started + timedelta(minutes=order))  # fmt: skip
                parts.append(points)
            total = sum(parts, Decimal(0))
            scores[learner.id] = total, parts
            kit.add("test_attempts", id=attempt, test_id=mock.id, learner_id=learner.id, attempt_number=1,
                    status="released", started_at=started,
                    submitted_at=started + timedelta(minutes=series.minutes - rng.randint(0, 25)), score_points=total,
                    max_points=full, client_id=stamp(attempt))  # fmt: skip
        self.ranks(id_, mock, full, [key for key, _ in chosen], scores)

    def ranks(self, id_: str, mock: Mock, full: Decimal, keys: list[str],
              scores: dict[str, tuple[Decimal, list[Decimal]]]) -> None:  # fmt: skip
        order = sorted(total for total, _ in scores.values())
        each = full / len(keys)
        for learner, (total, parts) in scores.items():
            not_better = bisect_right(order, total)
            share = not_better * 10_000 // len(order)
            self.results[learner].append((id_, mock.day, share))
            self.kit.add(
                "test_ranks", id=f"trk-{mock.id[4:]}-{learner[4:]}", series_id=id_, test_id=mock.id, learner_id=learner,
                score_points=total, max_points=full,
                participants=len(order), rank=len(order) - not_better + 1, percentile_bps=share,
                section_scores=[{"sectionId": key, "scorePoints": float(points), "maxPoints": float(each)}
                                for key, points in zip(keys, parts, strict=True)],
                published_at=at(mock.day + timedelta(1), 10, 0),
            )  # fmt: skip

    def weak(self, series: Series, id_: str, people: list[tuple[Learner, Place]]) -> None:
        """What the assistant suggests to practise; a teacher shares it or leaves it a draft."""
        kit, rng = self.kit, self.random
        low = [x for x in people if x[0].status == "enrolled" and (x[0] in kit.focus or kit.average(x[0]) < 58)]
        for nth, (learner, place) in enumerate(low[:30]):
            known = [out for (program, _), found in self.syllabus.outcomes.items()
                     if program == place.level.program for out in found]  # fmt: skip
            plan = f"wtp-{self.short}-{series.code}-{nth + 1:03d}".lower()
            made = at(kit.today - timedelta(rng.randint(3, 16)), 7, 30)
            shared = learner in kit.focus or rng.random() < 0.7
            kit.add(
                "weak_topic_plans", id=plan, learner_id=learner.id, series_id=id_, ai_generated=True, tier="balanced",
                    status="shared" if shared else "draft",
                    shared_by_staff_profile_id=kit.teacher_of(kit.years[-1], place) if shared else None,
                    shared_at=made + timedelta(hours=9) if shared else None, created_at=made)  # fmt: skip
            for position, outcome in enumerate(rng.sample(known, 3), 1):
                kit.add("weak_topic_plan_topics", plan_id=plan, position=position, outcome_id=outcome,
                        reason=("Few right answers in the last two tests.", "Often left open.",
                                "Right in class, wrong under time.")[position - 1],
                        suggested_item_count=(20, 15, 10)[position - 1])  # fmt: skip

    def reports(self, id_: str, year: AcademicYear, held: list[date], people: list[Learner]) -> None:
        """One report for each finished month of the last three; those of the newest month wait to be sent."""
        kit, rng = self.kit, self.random
        months = sorted(
            {(day.year, day.month) for day in held if (day.year, day.month) < (kit.today.year, kit.today.month)}
        )
        for month in months[-3:]:
            first = date(*month, 1)
            last = (first + timedelta(days=31)).replace(day=1) - timedelta(1)
            days = sum(first <= day <= last for day in year.school_days())
            newest = year is kit.years[-1] and month == months[-1]
            for learner in people:
                mine = [
                    share for series, day, share in self.results[learner.id] if series == id_ and first <= day <= last
                ]
                average = sum(mine) // len(mine) if mine else None
                here = days - self.away[learner.id, year.index, month[1]]
                sent = at(last + timedelta(rng.randint(2, 4)), 17, 0) if not newest or rng.random() < 0.9 else None
                kit.add(
                    "parent_reports", id=f"prp-{id_[4:]}-{first:%y%m}-{learner.id.removeprefix('lrn-')}",
                    learner_id=learner.id, series_id=id_, period_start=first, period_end=last, tests_taken=len(mine),
                    average_percentile_bps=average, attendance_bps=max(0, here) * 10_000 // days if days else None,
                    teacher_comment=next(text for least, text in self.prep.comments if (average or 0) >= least * 100),
                    status="sent" if sent else "draft", sent_by_staff_profile_id=kit.duty.head.id if sent else None,
                    sent_at=sent,
                )  # fmt: skip

    def doubts(self) -> None:
        """Questions of the last weeks: some wait, some have a first answer of the assistant, most one of a teacher."""
        kit, rng, year = self.kit, self.random, self.kit.years[-1]
        here = [x for x in kit.here[year.index] if x[0].status == "enrolled"]
        for nth in range(kit.school.sized(140)):
            asked: Doubt = self.prep.doubts[nth % len(self.prep.doubts)]
            fits = [x for x in here if any(asked.bank == bank for one in self.prep.series
                                           if x[1].level.code in one.levels for _, bank in one.parts)]  # fmt: skip
            learner, place = next((x for x in fits if x[0] in kit.focus and nth in (2, 15, 16)), None) or rng.choice(
                fits
            )
            made = at(
                kit.today - timedelta(1 + nth * 45 // kit.school.sized(140)), rng.randint(17, 21), rng.randint(0, 59)
            )
            state = rng.choice(("open", "ai_answered")) if nth < 14 else rng.choice(("answered", "answered", "closed"))
            subject = self.subject(asked.bank)
            id_ = kit.add("doubts", id=f"dbt-{self.short}-{nth + 1:04d}", learner_id=learner.id,
                          subject_id=subject_id(kit.school, subject), text=asked.text, attachment_count=0, status=state,
                          client_id=stamp(f"doubt-{self.short}-{nth}"), created_at=made)  # fmt: skip
            teachers = [one.teacher for one in kit.community.teaching.lessons
                        if one.year == year.index and one.lesson.subject == subject]  # fmt: skip
            helper = rng.choice(teachers) if teachers else kit.teacher_of(year, place)
            assistant = state == "ai_answered" or (state != "open" and nth % 3 == 0)
            if assistant:
                lesson = next(iter(self.syllabus.lessons[place.level.program, subject]))
                kit.add("doubt_answers", id=f"dba-{id_[4:]}-1", doubt_id=id_, kind="ai", text=asked.first,
                        ai_generated=True, tier="balanced",
                        sources=[{"moduleId": "M30", "recordType": "contentItem", "recordId": lesson,
                                  "label": kit.school.subjects[subject].name}],
                        answered_by_staff_profile_id=None,
                        verified_by_staff_profile_id=helper if state != "ai_answered" else None,
                        created_at=made + timedelta(minutes=1))  # fmt: skip
            if state in ("answered", "closed"):
                kit.add("doubt_answers", id=f"dba-{id_[4:]}-2", doubt_id=id_, kind="staff", text=asked.teacher,
                        ai_generated=False, tier=None, sources=[], verified_by_staff_profile_id=None,
                        answered_by_staff_profile_id=helper,
                        created_at=made + timedelta(hours=rng.randint(10, 13)))  # fmt: skip

    def tables(self) -> Tables:
        return self.kit.tables("test_series", "test_series_class_groups", "test_series_tests", "test_ranks", "doubts",
                               "doubt_answers", "weak_topic_plans", "weak_topic_plan_topics",
                               "parent_reports")  # fmt: skip
