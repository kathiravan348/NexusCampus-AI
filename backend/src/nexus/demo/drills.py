"""Fire drills and storm days (M85, NEX-911): the message, the count at the assembly points and the log."""

from datetime import date, datetime, timedelta

from nexus.demo.attendance import at
from nexus.demo.calendar import AcademicYear
from nexus.demo.campus_plan import Drill
from nexus.demo.kit import Kit, stamp
from nexus.demo.rows import learner_profile
from nexus.demo.structure import Tables


class Drills:
    def __init__(self, kit: Kit) -> None:
        self.kit, self.random = kit, kit.random("drills")
        for year in kit.years:
            for one in kit.plan.drills:
                if (day := kit.nth_day(year, one.day)) is not None and kit.duty.past(day):
                    self.drill(year, day, one)

    def drill(self, year: AcademicYear, day: date, one: Drill) -> None:
        kit, rng = self.kit, self.random
        head, id_ = kit.duty.head.id, kit.next_id("eme", "emergency_events")
        start = at(day, 11, rng.randint(0, 25))
        ended = start + timedelta(minutes=rng.randint(9, 16) if one.mode == "drill" else 170)
        kit.add(
            "emergency_events",
            id=id_,
            campus_id=kit.school.campus_id,
            kind=one.kind,
            mode=one.mode,
            title=one.title,
            status="ended",
            started_at=start,
            ended_at=ended,
            started_by_staff_profile_id=head,
            ended_by_staff_profile_id=head,
            client_id=stamp(id_),
            created_at=start,
            updated_at=ended,
        )
        families = sum(len(who.home.guardians) for who, _ in kit.here[year.index])
        failed = rng.randint(4, 30)
        kit.add(
            "emergency_broadcasts",
            id=f"{id_}-m1",
            event_id=id_,
            channels=["push"],
            audiences=["guardians", "staff"],
            message=one.message,
            sent_at=start + timedelta(minutes=5) if one.mode == "real" else ended,
            sent_by_staff_profile_id=head,
            queued=families,
            delivered=families - failed,
            failed=failed,
        )
        for number, (kind, text) in enumerate(one.log):
            kit.add(
                "crisis_log_entries",
                id=f"{id_}-l{number + 1}",
                event_id=id_,
                kind=kind,
                text=text,
                at=start + (ended - start) * (number + 1) / (len(one.log) + 1),
                author_staff_profile_id=head,
            )
        if one.muster:
            self.count(year, day, id_, start)

    def count(self, year: AcademicYear, day: date, event: str, start: datetime) -> None:
        kit, rng, points = self.kit, self.random, self.kit.plan.assembly_points
        people = [
            ("learner", learner_profile(who), points[place.level.order % len(points)], kit.teacher_of(year, place))
            for who, place in kit.here[year.index]
        ]
        people += [
            ("staff", one.id, points[n % len(points)], kit.duty.head.id)
            for n, one in enumerate(kit.community.everyone)
            if one.is_here(day)
        ]
        for kind, ref, point, teacher in people:
            id_ = kit.next_id("mus", "muster_entries")
            away = rng.random() < 0.05
            kit.add(
                "muster_entries",
                id=id_,
                event_id=event,
                person_kind=kind,
                person_ref_id=ref,
                status="off_site" if away else "safe",
                assembly_point=None if away else point,
                at=start + timedelta(seconds=rng.randint(130, 480)),
                client_id=stamp(id_),
                recorded_by_staff_profile_id=teacher,
            )

    def tables(self) -> Tables:
        return self.kit.tables("emergency_events", "emergency_broadcasts", "muster_entries", "crisis_log_entries")
