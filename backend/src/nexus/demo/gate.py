"""The gate (M60, NEX-911): visitors, who came in and went out, people who may not enter, and small learners handed
over at the end of the day."""

from datetime import datetime, timedelta

from nexus.demo.attendance import at
from nexus.demo.kit import Kit, clock, digits, stamp
from nexus.demo.names import MEN, WOMEN, with_initial
from nexus.demo.people import phone
from nexus.demo.structure import Tables

GATE = "gate-main"
#: School days of handovers that are shown.
HANDOVER_DAYS = 15


class Gate:
    def __init__(self, kit: Kit) -> None:
        self.kit, self.random = kit, kit.random("gate")
        self.visitors()
        self.expected()
        self.restrictions()
        self.handovers()

    def visitors(self) -> None:
        for _, day in self.kit.days:
            for _ in range(self.kit.school.times(self.random.choice((2, 3, 3, 4, 4, 5, 6)), self.random)):
                self.visitor(at(day, self.random.randint(9, 14), self.random.choice((0, 15, 30, 45))), 0)

    def expected(self) -> None:
        """Announced for the next days."""
        kit = self.kit
        for ahead in (0, 1, 1, 2, 3, 5):
            day = kit.duty.workday(kit.today + timedelta(ahead))
            self.visitor(at(day, self.random.randint(9, 14), 30), 1)

    def visitor(self, start: datetime, ahead: int) -> None:
        kit, rng = self.kit, self.random
        caller = rng.choices(kit.plan.callers, [one.share for one in kit.plan.callers])[0]
        day, id_ = start.date(), kit.next_id("vsp", "visitor_passes")
        name = with_initial(rng.choice((*MEN, *WOMEN)), rng.choice(MEN))
        made = start - timedelta(hours=rng.randint(17, 40)) if ahead or rng.random() < 0.4 else start
        made = min(made, at(kit.today - timedelta(1), 16, 0)) if ahead else made
        asked = min(day, kit.today)
        state = "pre_registered" if ahead else rng.choices(("checked_out", "cancelled", "denied"), (95, 4, 1))[0]
        came = start + timedelta(minutes=rng.randint(0, 15)) if state == "checked_out" else None
        left = came + timedelta(minutes=rng.randint(10, 95)) if came else None
        denied = start + timedelta(minutes=2) if state == "denied" else None
        keeper = kit.duty.one((kit.plan.gate,), asked, rng).id
        kit.add(
            "visitor_passes",
            id=id_,
            campus_id=kit.school.campus_id,
            visitor_name=name,
            visitor_phone=phone(500_000 + len(kit.rows["visitor_passes"])),
            organisation=rng.choice(caller.organisations) if caller.organisations else None,
            kind=caller.kind,
            purpose=rng.choice(caller.purposes),
            host_staff_profile_id=kit.duty.first(caller.host, asked).id,
            expected_from=start,
            expected_to=start + timedelta(hours=2),
            status=state,
            id_document_kind="driving_licence" if came and caller.kind == "contractor" else None,
            id_document_last4=digits(id_, 4) if came and caller.kind == "contractor" else None,
            badge_number=f"V{rng.randint(1, 60):02d}" if came else None,
            checked_in_at=came,
            checked_out_at=left,
            denied_reason="Could not say whom they came to see." if denied else None,
            denied_at=denied,
            created_by_staff_profile_id=kit.duty.first(kit.plan.office, asked).id,
            created_at=made,
            updated_at=left or denied or made,
        )
        for direction, when in (("in", came), ("out", left)):
            if when:
                self.log(when, direction, "visitor", id_, keeper, "badge")

    def log(self, when: datetime, direction: str, kind: str, ref: str, keeper: str, method: str) -> None:
        id_ = self.kit.next_id("gle", "gate_log_entries")
        self.kit.add(
            "gate_log_entries",
            id=id_,
            campus_id=self.kit.school.campus_id,
            gate_id=GATE,
            at=when,
            direction=direction,
            subject_kind=kind,
            subject_ref_id=ref,
            method=method,
            client_id=stamp(id_),
            device_id="tablet-gate",
            recorded_by_staff_profile_id=keeper,
        )

    def restrictions(self) -> None:
        kit, rng = self.kit, self.random
        small = [
            one
            for one in kit.of_age(kit.years[-1], 0, kit.plan.hand_over_until)
            if one.status == "enrolled" and len(one.home.guardians) == 2 and one not in kit.focus
        ]
        rows: list[tuple[str, str, str | None, str]] = [
            (
                "custody_limit",
                one.home.guardians[1].shown,
                one.id,
                "Court order: may visit, but not take the child home.",
            )
            for one in rng.sample(small, min(2, len(small)))
        ]
        if small:
            one = rng.choice(small)
            rows.append(("pickup_blocked", "Former van driver", one.id, "The family no longer uses this van."))
        rows.append(("deny_entry", "Street seller of tickets", None, "Sold tickets to learners in the yard."))
        for number, (kind, name, learner, note) in enumerate(rows, 1):
            kit.add(
                "gate_restrictions",
                id=f"gre-{kit.school.short}-{number:03d}",
                kind=kind,
                subject_name=name,
                learner_id=learner,
                note=note,
                active_from=kit.today - timedelta(30 * number),
                active_to=None,
                created_by_staff_profile_id=kit.duty.head.id,
                created_at=at(kit.today - timedelta(30 * number), 11, 0),
            )

    def handovers(self) -> None:
        kit, rng = self.kit, self.random
        for year, day in kit.days[-HANDOVER_DAYS:]:
            for one, place in kit.here[year.index]:
                week = kit.school.weeks[place.level.week]
                blocks = [n for block in week.blocks for weekday, n in block if weekday == day.isoweekday()]
                if place.level.age > kit.plan.hand_over_until or not blocks or rng.random() < 0.55:
                    continue
                over = week.bells[max(blocks)].end
                id_ = kit.next_id("gpu", "gate_pickups")
                kit.add(
                    "gate_pickups",
                    id=id_,
                    learner_id=one.id,
                    staff_id=kit.duty.one((kit.plan.gate,), day, rng).id,
                    guardian_id=one.home.guardians[0].id,
                    device_id="tablet-gate",
                    day=day,
                    dismissal=over,
                    client_id=stamp(id_),
                    at=clock(day, over, rng.randint(2, 25)),
                )

    def tables(self) -> Tables:
        return self.kit.tables("visitor_passes", "gate_log_entries", "gate_restrictions", "gate_pickups")
