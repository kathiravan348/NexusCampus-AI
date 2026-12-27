"""Shifts, and when the staff came and went in the last 24 months (M49, NEX-910)."""

import random
import uuid
from collections import Counter
from datetime import date, datetime, timedelta

from nexus.demo.attendance import at, since
from nexus.demo.calendar import AcademicYear
from nexus.demo.institutions import Institution
from nexus.demo.people import Community, Staff
from nexus.demo.staff_leave import StaffLeave
from nexus.demo.structure import Row, Tables

GRACE = 10
LATE, ABSENT = 0.035, 0.0025
#: The single taps on the clock are kept for so long; the days they add up to stay.
TAPS_FOR = timedelta(60)
FORGOT = "Forgot to clock out, confirmed by the office."


class StaffClock:
    """`absent` counts the days without leave of each person and month; payroll does not pay them."""

    def __init__(
        self,
        school: Institution,
        years: tuple[AcademicYear, ...],
        community: Community,
        office: StaffLeave,
        today: date,
        demo_people: frozenset[str],
    ) -> None:
        self.school, self.community, self.today = school, community, today
        self.random = random.Random(f"{school.key}:clock")  # noqa: S311
        self.days: list[Row] = []
        self.taps: list[Row] = []
        self.absent: Counter[tuple[str, int, int]] = Counter()
        self.half = {(one.staff.id, one.days[0]) for one in office.leave if self._is_half(one.row)}
        start, self.deputy = since(years, today), office.deputy.id
        for year in years:
            for day in year.school_days(today):
                if day < start:
                    continue
                for member in community.everyone:
                    if member.is_here(day):
                        self.day(member, day, member.id in office.away[day], member.adult.id in demo_people)

    @staticmethod
    def _is_half(row: Row) -> bool:
        return bool(row["status"] == "approved" and row["half_day"] != "none")

    def shift_id(self, code: str) -> str:
        return f"shf-{self.school.short}-{code}"

    def day(self, member: Staff, day: date, away: bool, demo: bool) -> None:
        rng, shift = self.random, self.school.staff_plan.shifts[member.job.shift]
        begins, ends = (at(day, *map(int, clock.split(":"))) for clock in (shift.start, shift.end))
        half, dice = (member.id, day) in self.half, rng.random()
        came = went = None
        status, late, worked = "present", 0, 0
        if away and not half:
            status = "on_leave"
        elif dice < ABSENT and day < self.today and not demo:
            status = "absent"
            self.absent[member.id, day.year, day.month] += 1
        else:
            came = begins + timedelta(minutes=rng.randint(-20, 4))
            if half:
                # Half days of leave are in the morning.
                status, came = "half_day", at(day, 12, rng.randint(0, 20))
            elif dice < ABSENT + LATE and not demo:
                late = rng.randint(GRACE + 1, 55)
                status, came = "late", begins + timedelta(minutes=late)
            went = ends + timedelta(minutes=rng.randint(0, 35)) if day < self.today else None
            if went:
                worked = int((went - came).total_seconds() // 60) - (0 if half else shift.break_minutes)
        self.days.append(
            {
                "tenant_id": self.school.tenant_id,
                "staff_profile_id": member.id,
                "date": day,
                "shift_id": self.shift_id(member.job.shift),
                "status": status,
                "first_in_at": came,
                "last_out_at": went,
                "worked_minutes": worked,
                "late_minutes": late,
            }
        )
        if came and self.today - day < TAPS_FOR:
            self.tap(member, "in", came)
            if went:
                self.tap(member, "out", went)

    def tap(self, member: Staff, kind: str, when: datetime) -> None:
        by_hand = kind == "out" and self.random.random() < 0.01
        id_ = f"clk-{member.id.removeprefix('rp-')}-{when:%Y%m%d}-{kind}"
        self.taps.append(
            {
                "id": id_,
                "tenant_id": self.school.tenant_id,
                "client_id": str(uuid.uuid5(uuid.NAMESPACE_OID, id_)),
                "staff_profile_id": member.id,
                "kind": kind,
                "at": when,
                "method": "manual" if by_hand else "app",
                "device_id": None,
                "recorded_by_staff_profile_id": self.deputy if by_hand else None,
                "manual_reason": FORGOT if by_hand else None,
                "geofence": "not_checked",
                "created_at": when,
            }
        )

    def tables(self) -> Tables:
        tenant = self.school.tenant_id
        opened = at(self.community.staff[0].started_on, 9, 0)
        shifts = [
            {
                "id": self.shift_id(code),
                "tenant_id": tenant,
                "institution_id": self.school.institution_id,
                "campus_id": self.school.campus_id,
                "name": one.name,
                "starts_at": one.start,
                "ends_at": one.end,
                "break_minutes": one.break_minutes,
                "grace_minutes": GRACE,
                "weekdays": list(one.weekdays),
                "created_at": opened,
                "updated_at": opened,
            }
            for code, one in self.school.staff_plan.shifts.items()
        ]
        assigned = [
            {
                "id": member.id.replace("rp-", "sha-", 1),
                "tenant_id": tenant,
                "staff_profile_id": member.id,
                "shift_id": self.shift_id(member.job.shift),
                "effective_from": member.started_on,
                "effective_to": member.left_on,
            }
            for member in self.community.everyone
        ]
        return [
            ("shifts", shifts),
            ("shift_assignments", assigned),
            ("staff_attendance_days", self.days),
            ("staff_clock_events", self.taps),
        ]
