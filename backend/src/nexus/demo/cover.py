"""Who takes the lessons of a teacher who is on leave (M51, NEX-895)."""

import random
from collections import Counter, defaultdict
from datetime import date, timedelta

from nexus.demo.calendar import AcademicYear
from nexus.demo.institutions import Institution
from nexus.demo.people import Community, Staff
from nexus.demo.staff_leave import Leave, StaffLeave
from nexus.demo.structure import Row, Tables, group_id, subject_id
from nexus.demo.timetable import Slot

#: Cover of the last weeks was chosen from proposals; before that the office did it by hand.
PROPOSALS_FOR = timedelta(30)


class _Cover:
    def __init__(
        self,
        school: Institution,
        years: tuple[AcademicYear, ...],
        community: Community,
        plan: list[Slot],
        office: StaffLeave,
        today: date,
    ) -> None:
        self.school, self.years, self.staff, self.today = school, years, community.everyone, today
        self.random = random.Random(f"{school.key}:cover")  # noqa: S311
        self.away, self.deputy = office.away, office.deputy
        self.slots: dict[tuple[int, int, str], list[Slot]] = defaultdict(list)
        self.busy: dict[tuple[int, int, str], set[str]] = defaultdict(set)
        for slot in plan:
            key = (slot.taught.year, slot.weekday)
            self.slots[*key, slot.taught.teacher].append(slot)
            self.busy[*key, slot.start].add(slot.taught.teacher)
        self.knows = {(x.year, x.level.code, x.section, x.teacher) for x in community.teaching.lessons}
        self.covers: Counter[str] = Counter()
        #: Nobody covers two classes in the same period.
        self.taken: set[tuple[date, str, str]] = set()
        self.rows: dict[str, list[Row]] = {name: [] for name in ("requests", "proposals", "assignments")}
        for one in office.leave:
            if one.row["status"] == "approved" and one.row["cover_needed"]:
                for day in one.days:
                    self.cover(one, day)

    def cover(self, one: Leave, day: date) -> None:
        year = next(year for year in self.years if year.starts_on <= day <= year.ends_on)
        slots = sorted(self.slots[year.index, day.isoweekday(), one.staff.id], key=lambda slot: slot.start)
        if one.row["half_day"] != "none":
            slots = [slot for slot in slots if slot.start < "12:30"]
        if not slots:
            return
        request_id = f"cvr-{one.row['id'].removeprefix('slr-')}-{day:%m%d}"
        nth_today = sum(row["date"] == self.today for row in self.rows["requests"]) if day == self.today else 0
        open_from = {0: len(slots), 1: len(slots), 2: len(slots) // 2}.get(nth_today, 0)
        if day < self.today and self.random.random() < 0.02:
            open_from = len(slots) - 1
        covered = 0
        for number, slot in enumerate(slots):
            covered += self.give(one, day, request_id, slot, number < open_from)
        status = "covered" if covered == len(slots) else "partly_covered" if covered else "open"
        self.rows["requests"].append(
            {
                "id": request_id,
                "tenant_id": self.school.tenant_id,
                "institution_id": self.school.institution_id,
                "absent_staff_profile_id": one.staff.id,
                "staff_leave_request_id": one.row["id"],
                "date": day,
                "periods": [
                    {
                        "timetableSlotId": slot.id,
                        "classGroupId": group_id(self.school, year, slot.taught.level.code, slot.taught.section),
                        "subjectId": subject_id(self.school, slot.taught.lesson.subject),
                        "startsAt": slot.start,
                        "endsAt": slot.end,
                    }
                    for slot in slots
                ],
                "status": status,
                "created_at": one.row["decided_at"],
                "updated_at": one.row["decided_at"],
            }
        )

    def give(self, one: Leave, day: date, request_id: str, slot: Slot, wanted: bool) -> bool:
        """Proposes free teachers for a lesson and, if `wanted`, gives it to the first; False if nobody takes it."""
        taught = slot.taught
        busy = self.busy[taught.year, slot.weekday, slot.start]
        here = (taught.year, taught.level.code, taught.section)
        free = [
            member
            for member in self.staff
            if member.job.teaching and member.job.department != "Leadership" and member.is_here(day)
            if member.id not in busy and member.id not in self.away[day]
            if (day, slot.start, member.id) not in self.taken
        ]
        free.sort(key=lambda s: (s.job is not one.staff.job, (*here, s.id) not in self.knows, self.covers[s.id], s.id))
        first = f"{request_id}-{slot.start.replace(':', '')}"
        told = one.row["decided_at"] + timedelta(minutes=20)
        times = {"created_at": told, "updated_at": told}
        chosen = free[0] if wanted and free else None
        proposal = None
        if self.today - day < PROPOSALS_FOR:
            for rank, member in enumerate(free[:3], 1):
                proposal_id = f"{first}-p{rank}"
                accepted = member is chosen
                proposal = proposal_id if accepted else proposal
                self.rows["proposals"].append(
                    {
                        "id": proposal_id,
                        "tenant_id": self.school.tenant_id,
                        "cover_request_id": request_id,
                        "timetable_slot_id": slot.id,
                        "proposed_staff_profile_id": member.id,
                        "ai_generated": True,
                        "rank": rank,
                        "reasons": self.reasons(one, member, here),
                        "decision": "accepted" if accepted else "pending",
                        "decided_by_staff_profile_id": self.deputy.id if accepted else None,
                        "decided_at": told if accepted else None,
                        **times,
                    }
                )
        if chosen is None:
            return False
        self.covers[chosen.id] += 1
        self.rows["assignments"].append(
            {
                "id": f"{first}-a",
                "tenant_id": self.school.tenant_id,
                "cover_request_id": request_id,
                "timetable_slot_id": slot.id,
                "cover_staff_profile_id": chosen.id,
                "assigned_by_staff_profile_id": self.deputy.id,
                "source": "proposal" if proposal else "manual",
                "cover_proposal_id": proposal,
                "status": "done" if day < self.today else "assigned",
                "notified_at": told,
                **times,
            }
        )
        self.taken.add((day, slot.start, chosen.id))
        return True

    def reasons(self, one: Leave, member: Staff, here: tuple[int, str, str]) -> list[dict[str, str]]:
        found = [{"code": "free_period", "detail": "Free in this period."}]
        if (*here, member.id) in self.knows:
            found.append({"code": "knows_class", "detail": "Teaches this class."})
        if member.expert and member.expert == one.staff.expert:
            found.append({"code": "same_subject", "detail": "Teaches the same subject."})
        return found


def tables(
    school: Institution,
    years: tuple[AcademicYear, ...],
    community: Community,
    plan: list[Slot],
    office: StaffLeave,
    today: date,
) -> Tables:
    made = _Cover(school, years, community, plan, office, today)
    rule = {
        "id": f"cfr-{school.short}",
        "tenant_id": school.tenant_id,
        "institution_id": school.institution_id,
        "max_covers_per_week": 4,
        "max_covers_per_day": 2,
        "protected_free_periods_per_day": 1,
        "exclude_staff_profile_ids": [office.head.id, office.deputy.id],
        "active": True,
        "effective_from": years[0].starts_on,
    }
    return [
        ("cover_fairness_rules", [rule]),
        ("cover_requests", made.rows["requests"]),
        ("cover_proposals", made.rows["proposals"]),
        ("cover_assignments", made.rows["assignments"]),
    ]
