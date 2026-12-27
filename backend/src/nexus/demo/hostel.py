"""Life in the hostel (M53), NEX-902: rooms, beds, the evening roll call, weekends at home and meals."""

from collections import defaultdict
from datetime import date, timedelta

from nexus.demo.attendance import at
from nexus.demo.calendar import AcademicYear
from nexus.demo.college_life import Hostel, lives_in
from nexus.demo.kit import Kit, stamp
from nexus.demo.names import GIRLS
from nexus.demo.people import Learner
from nexus.demo.structure import Tables

#: Evenings for which the roll call is kept, and share of the students who go home on a weekend.
NIGHTS, GO_HOME = 45, 0.11
REASONS = ("Home for the weekend", "Wedding in the family", "Temple festival at home", "Doctor's appointment at home",
           "Birthday of my grandmother", "Home for the weekend", "Home for the weekend")  # fmt: skip
WANTS = ("Both asked for the ground floor.", "Same course and same year.", "Quiet room asked for.")


class Life:
    def __init__(self, kit: Kit, plan: Hostel) -> None:
        self.kit, self.plan, self.random = kit, plan, kit.random("hostel")
        self.room_ids: dict[int, list[str]] = {}
        #: Student → block of this year, and student → when they are away.
        self.block_of: dict[str, int] = {}
        self.away: dict[str, list[tuple[date, date]]] = defaultdict(list)
        self.bed: dict[str, tuple[str, int]] = {}
        self.build()
        for year in kit.years:
            self.move_in(year)
        self.weekends()
        self.roll_calls()
        self.meals()
        self.suggest()

    def boarders(self, year: AcademicYear, gender: str) -> list[Learner]:
        found = [learner for learner, _ in self.kit.here[year.index] if lives_in(self.plan, learner)]
        return [one for one in found if ("female" if one.name in GIRLS else "male") == gender]

    def warden(self, block: int, day: date) -> str:
        people = [one for one in self.kit.duty.staff(self.plan.warden) if one.is_here(day)]
        return people[block % len(people)].id

    def build(self) -> None:
        kit, plan = self.kit, self.plan
        today = kit.years[-1].starts_on
        for nth, (name, gender) in enumerate(plan.blocks):
            alike = sum(one == gender for _, one in plan.blocks)
            most = max(len(self.boarders(year, gender)) for year in kit.years)
            each = -(-most * 21 // (20 * alike * plan.beds * plan.floors))
            id_ = f"hbl-{kit.school.short}-{nth + 1}"
            kit.add("hostel_blocks", id=id_, campus_id=kit.school.campus_id, name=name, gender=gender, active=True)
            kit.add("hostel_block_wardens", block_id=id_, position=0, staff_profile_id=self.warden(nth, today))
            self.room_ids[nth] = []
            for floor in range(plan.floors):
                for number in range(1, each + 1):
                    room = f"hrm-{kit.school.short}-{nth + 1}{floor}{number:02d}"
                    self.room_ids[nth].append(room)
                    kit.add(
                        "hostel_rooms", id=room, block_id=id_, number=f"{'GABCDEF'[floor]}{number:02d}", floor=floor,
                            beds=plan.beds, accessible=floor == 0 and number <= 2, active=True)  # fmt: skip

    def move_in(self, year: AcademicYear) -> None:
        kit, this = self.kit, year is self.kit.years[-1]
        for gender in ("male", "female"):
            blocks = [nth for nth, (_, one) in enumerate(self.plan.blocks) if one == gender]
            beds = [(nth, room, bed) for nth in blocks for room in self.room_ids[nth]
                    for bed in range(1, self.plan.beds + 1)]  # fmt: skip
            for learner, (nth, room, bed) in zip(self.boarders(year, gender), beds, strict=False):
                first = max(year.starts_on - timedelta(1), kit.start)
                if this:
                    self.block_of[learner.id], self.bed[learner.id] = nth, (room, bed)
                kit.add("bed_allocations", id=kit.next_id("bed", "bed_allocations"), room_id=room, bed_number=bed,
                        learner_id=learner.id, from_date=first, to_date=None if this else year.ends_on,
                        status="active" if this else "ended", ended_reason=None if this else "End of the year",
                        allocated_by_staff_profile_id=self.warden(nth, first),
                        created_at=at(first - timedelta(3), 11))  # fmt: skip

    def weekends(self) -> None:
        kit, rng = self.kit, self.random
        this = kit.years[-1]
        people = [one for one, _ in kit.here[this.index] if one.id in self.block_of]
        fridays = [day for year, day in kit.days if year is this and day.isoweekday() == 5]
        for friday in fridays:
            back = friday + timedelta(2)
            for one in people:
                if rng.random() >= GO_HOME and not (one in kit.focus and friday == fridays[-2]):
                    continue
                left, asked = at(friday, 16, rng.randint(20, 59)), at(friday - timedelta(rng.randint(1, 3)), 19)
                decided = asked + timedelta(hours=14)
                late = rng.random() < 0.03
                returned = at(back, 20 if late else rng.randint(16, 18), rng.randint(0, 59))
                over = back < kit.today
                state = "returned" if over else "out"
                if rng.random() < 0.02:
                    state = "rejected"
                gone = state in ("out", "returned")
                if gone:
                    self.away[one.id].append((friday, back if over else kit.today))
                # Who is still away has until the next morning.
                by = at(back, 19) if over else at(kit.today + timedelta(1), 9)
                self.pass_(one, state, left, by, asked, decided, returned if state == "returned" else None)
        tomorrow = kit.duty.workday(kit.today + timedelta(1))
        for one in rng.sample(people, min(len(people), 7)):
            asked = at(kit.back(1), 19, rng.randint(0, 59))
            self.pass_(one, "requested", at(tomorrow, 17), at(tomorrow + timedelta(3), 19), asked, None, None)

    def pass_(self, one: Learner, state: str, left: object, by: object, asked: object, decided: object | None,
              returned: object | None) -> None:  # fmt: skip
        kit, gone = self.kit, state in ("out", "returned")
        warden = self.warden(self.block_of[one.id], kit.today)
        kit.add("out_passes", id=kit.next_id("opa", "out_passes"), learner_id=one.id, leave_at=left, return_by=by,
                reason=self.random.choice(REASONS), collector_kind="transport", collector_ref_id=None, status=state,
                guardian_approved_at=decided if gone else None, decided_by_staff_profile_id=warden if decided else None,
                decided_at=decided, left_at=left if gone else None, returned_at=returned, created_at=asked,
                updated_at=returned or (left if gone else decided or asked))  # fmt: skip

    def roll_calls(self) -> None:
        kit, rng = self.kit, self.random
        this = kit.years[-1]
        nights = [day for year, day in kit.days if year is this][-NIGHTS:]
        people: dict[int, list[str]] = defaultdict(list)
        for learner, block in self.block_of.items():
            people[block].append(learner)
        for day in nights:
            for block, here in people.items():
                id_ = kit.next_id("hrc", "roll_calls")
                taken = at(day, 21, rng.randint(0, 20))
                kit.add("roll_calls", id=id_, block_id=f"hbl-{kit.school.short}-{block + 1}", kind="night",
                        taken_at=taken, taken_by_staff_profile_id=self.warden(block, day), client_id=stamp(id_),
                        device_id=None)  # fmt: skip
                for learner in here:
                    away = any(first <= day < last for first, last in self.away[learner])
                    draw = rng.random()
                    state = (
                        "on_leave" if away else "sick_bay" if draw < 0.004 else "absent" if draw < 0.007 else "present"
                    )
                    mark = kit.next_id("hrm", "roll_call_marks")
                    kit.add("roll_call_marks", id=mark, roll_call_id=id_, learner_id=learner, status=state,
                            at=taken + timedelta(seconds=rng.randint(5, 900)), client_id=stamp(mark),
                            device_id=None)  # fmt: skip

    def meals(self) -> None:
        kit, rng = self.kit, self.random
        this = kit.years[-1]
        for learner, block in self.block_of.items():
            all_ = ["breakfast", "lunch", "snack", "dinner"]
            kit.add("mess_subscriptions", id=kit.next_id("mes", "mess_subscriptions"), learner_id=learner,
                    block_id=f"hbl-{kit.school.short}-{block + 1}", services=all_ if rng.random() < 0.8 else
                    ["breakfast", "dinner"], from_date=this.starts_on, to_date=this.ends_on,
                    diet_tags=["vegetarian"] if rng.random() < 0.42 else [])  # fmt: skip

    def suggest(self) -> None:
        """The assistant proposes free beds; a warden decides."""
        kit, rng = self.kit, self.random
        taken = set(self.bed.values())
        for nth, rooms in self.room_ids.items():
            free = [(room, bed) for room in rooms for bed in range(1, self.plan.beds + 1) if (room, bed) not in taken]
            here = [learner for learner, block in self.block_of.items() if block == nth]
            if len(free) < 2 or len(here) < 2:
                continue
            day, waits = kit.back(rng.randint(2, 12)), nth % 2 == 0
            pairs = zip(rng.sample(here, 2), rng.sample(free, 2), strict=True)
            kit.add("allocation_suggestions", id=kit.next_id("als", "allocation_suggestions"),
                    block_id=f"hbl-{kit.school.short}-{nth + 1}",
                    proposals=[{"learnerId": who, "roomId": room, "bedNumber": bed} for who, (room, bed) in pairs],
                    reasons=[rng.choice(WANTS)], decision="pending" if waits else "rejected",
                    decided_by_staff_profile_id=None if waits else self.warden(nth, day),
                    decided_at=None if waits else at(day, 17), created_at=at(day, 10))  # fmt: skip

    def tables(self) -> Tables:
        return self.kit.tables(
            "hostel_blocks", "hostel_block_wardens", "hostel_rooms", "bed_allocations", "roll_calls", "roll_call_marks",
            "out_passes", "mess_subscriptions", "allocation_suggestions",
        )  # fmt: skip
