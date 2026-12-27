"""Trips (M66, NEX-911): the plan, its risks, the consent of the families, payments and roll calls on the way."""

from datetime import date, timedelta

from nexus.demo.attendance import at
from nexus.demo.calendar import AcademicYear, add_years
from nexus.demo.campus_plan import Trip
from nexus.demo.kit import RUPEE, Kit, clock, instant, stamp
from nexus.demo.people import Learner
from nexus.demo.rows import learner_person
from nexus.demo.structure import Tables


class Outings:
    def __init__(self, kit: Kit) -> None:
        self.kit, self.random = kit, kit.random("trips")
        for year in kit.years:
            for one in kit.plan.trips:
                if (day := kit.nth_day(year, one.day)) is not None and (day - kit.today).days < 75:
                    self.trip(year, day, one)

    def trip(self, year: AcademicYear, day: date, one: Trip) -> None:
        kit, rng = self.kit, self.random
        ahead, over = (day - kit.today).days, kit.duty.past(day)
        group = [(who, place) for who, place in kit.here[year.index] if place.level.code == one.level]
        # Those whose family says no stay at school.
        going = [who for who, _ in group if who in kit.focus or rng.random() < 0.82][:200]
        teachers = list(dict.fromkeys(kit.teacher_of(year, place) for _, place in group))[:4]
        teachers += [s.id for s in kit.duty.staff(kit.plan.sports) if s.is_here(min(day, kit.today))][:2]
        teachers = list(dict.fromkeys(teachers))
        id_ = kit.next_id("trp", "trips")
        made = at(min(day - timedelta(40), kit.today - timedelta(8)), 11, 0)
        approved = made + timedelta(days=3)
        state = "completed" if over else "confirmed" if ahead < 10 else "open_for_consent" if ahead < 50 else "planning"
        kit.add(
            "trips",
            id=id_,
            campus_id=kit.school.campus_id,
            title=one.title,
            leader_staff_profile_id=teachers[0],
            current_version=1,
            status=state,
            created_at=made,
            updated_at=clock(day, one.end, 45) if over else approved,
            occasion_kind=one.kind,
        )
        version = f"{id_}-v1"
        kit.add(
            "trip_versions",
            id=version,
            trip_id=id_,
            version=1,
            departs_at=clock(day, one.start),
            returns_at=clock(day, one.end),
            destination=one.destination,
            itinerary=[
                {
                    "at": instant(clock(day, time)),
                    "place": place,
                    "activity": what,
                }
                for time, place, what in one.stops
            ],
            overnight=False,
            cost_per_learner=one.cost * RUPEE,
            currency="INR",
            change_summary=None,
            created_at=made,
        )
        for position, teacher in enumerate(teachers[1:]):
            kit.add("trip_staff", trip_id=id_, position=position, staff_profile_id=teacher)
        for position, who in enumerate(going):
            kit.add("trip_learners", trip_id=id_, position=position, learner_id=who.id)
        kit.add(
            "risk_assessments",
            id=f"{id_}-risk",
            trip_version_id=version,
            hazards=[
                {"hazard": what, "likelihood": often, "severity": bad, "controls": then}
                for what, often, bad, then in one.hazards
            ],
            approved_by_staff_profile_id=kit.duty.head.id if state != "planning" else None,
            approved_at=approved if state != "planning" else None,
            created_at=made + timedelta(days=1),
        )
        if state != "planning":
            for who in going:
                self.family(id_, who, day, approved.date(), state, one.cost * RUPEE)
        if over:
            for point in (one.stops[0], one.stops[len(one.stops) // 2], one.stops[-1]):
                self.roll_call(id_, day, point, going, teachers[0])

    def family(self, trip: str, who: Learner, day: date, first: date, state: str, cost: int) -> None:
        """The first guardian signs and pays. While consent is open, a third of the homes has not answered."""
        kit, rng = self.kit, self.random
        waiting = state == "open_for_consent"
        if waiting and (who in kit.focus or rng.random() < 0.35):
            return
        last = min(day, kit.today) - timedelta(1)
        signed = at(first + timedelta(rng.randint(0, max(0, min(14, (last - first).days)))), rng.randint(17, 21), 5)
        adult = add_years(who.born, 18) <= kit.today
        kit.add(
            "trip_consents",
            id=kit.next_id("trc", "trip_consents"),
            trip_id=trip,
            trip_version=1,
            learner_id=who.id,
            guardian_person_id=learner_person(who) if adult else who.home.guardians[0].id,
            decision="refused" if waiting and rng.random() < 0.06 else "given",
            medical_note_shared=rng.random() < 0.9,
            at=signed,
            signature_method="portal_click",
        )
        if kit.rows["trip_consents"][-1]["decision"] == "given" and not (waiting and rng.random() < 0.3):
            id_, free = kit.next_id("trm", "trip_payments"), rng.random() < 0.02
            kit.add(
                "trip_payments",
                id=id_,
                trip_id=trip,
                learner_id=who.id,
                amount=cost,
                currency="INR",
                method="waived" if free else "online",
                provider_reference=None if free else f"demo-trip-{id_[-6:]}",
                waived_by_staff_profile_id=kit.duty.head.id if free else None,
                at=signed + timedelta(minutes=2),
            )

    def roll_call(self, trip: str, day: date, point: tuple[str, str, str], going: list[Learner], teacher: str) -> None:
        kit, id_ = self.kit, self.kit.next_id("trr", "trip_roll_calls")
        kit.add(
            "trip_roll_calls",
            id=id_,
            trip_id=trip,
            point=point[1],
            taken_at=clock(day, point[0], 4),
            taken_by_staff_profile_id=teacher,
            client_id=stamp(id_),
        )
        for position, who in enumerate(going):
            kit.add("trip_roll_call_marks", roll_call_id=id_, position=position, learner_id=who.id, status="present")

    def tables(self) -> Tables:
        return self.kit.tables(
            "trips",
            "trip_staff",
            "trip_learners",
            "trip_versions",
            "risk_assessments",
            "trip_consents",
            "trip_payments",
            "trip_roll_calls",
            "trip_roll_call_marks",
        )
