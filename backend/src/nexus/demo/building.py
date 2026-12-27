"""Sensors and meters (M80), use of power, water and buses (M81) and the laboratories (M89), NEX-912."""

from calendar import monthrange
from collections.abc import Iterator
from datetime import date, timedelta
from math import cos, pi

from nexus.demo.attendance import at
from nexus.demo.kit import Kit, stamp
from nexus.demo.people import Learner
from nexus.demo.structure import Tables
from nexus.demo.things import room_id

PROVIDER = "demo_iot"
METERS = (
    ("electricity", "kwh", "energy_kwh", "Power meter, main board"),
    ("water", "litres", "water_litres", "Water meter, bore well"),
)
#: Activity, category, unit, kg of CO2 for one unit (made up for the demo), a usual school month for each learner.
USES = (
    ("electricity", "energy", "kwh", 0.7, 6.5),
    ("borewell", "water", "litres", 0.0004, 520.0),
    ("diesel", "energy", "kwh", 0.3, 0.6),
    ("landfill", "waste", "kg", 0.5, 0.35),
    ("recycled", "waste", "kg", 0.1, 0.2),
    ("composted", "waste", "kg", 0.1, 0.25),
    ("bus", "travel", "km", 0.8, 5.0),
)
CHECKS = (
    ("exits_clear", "Both doors are free"),
    ("gas_closed", "Gas taps are closed"),
    ("first_aid", "First-aid box is full"),
    ("extinguisher", "Fire extinguisher is in its place"),
)
PRACTICALS = (
    ("TITRATION", "Titration of an acid with a base", 2),
    ("MICROSCOPE", "Focus a slide under the microscope", 2),
    ("CIRCUIT", "Build a circuit and measure it", 2),
)
SENSOR_DAYS = 30


def months(first: date, before: date) -> Iterator[date]:
    """The first day of each full month."""
    day = first.replace(day=1)
    if day < first:
        day = (day + timedelta(32)).replace(day=1)
    while (following := (day + timedelta(32)).replace(day=1)) <= before.replace(day=1):
        yield day
        day = following


class Building:
    def __init__(self, kit: Kit) -> None:
        self.kit, self.random, self.short = kit, kit.random("building"), kit.school.short
        self.uses = USES if kit.school.buses.lines else USES[:-1]
        self.begun = at(kit.years[0].starts_on - timedelta(20), 10)
        self.labs = [code for code, room in kit.school.rooms.items() if room.kind == "lab"]
        self.head = kit.duty.head.id
        self.sensors()
        self.used()
        if self.labs:
            self.laboratories()

    def device(self, code: str, name: str, kind: str, room: str | None, status: str = "active") -> str:
        return self.kit.add(
            "iot_devices",
            id=f"iod-{self.short}-{code}",
            name=name,
            kind=kind,
            provider_key=PROVIDER,
            external_id=f"{self.short}-{code}",
            facility_id=room and room_id(self.kit.school, room),
            status=status,
            installed_at=self.begun,
            created_at=self.begun,
        )

    def sensors(self) -> None:
        kit, rng = self.kit, self.random
        for nth, room in enumerate(self.labs or list(kit.school.rooms)[:1]):
            id_ = self.device(
                f"air-{room.lower()}",
                f"Air sensor {room}",
                "environment_sensor",
                room,
                "faulty" if nth == 4 else "active",
            )
            for back in range(SENSOR_DAYS if nth != 4 else 0):
                day = kit.today - timedelta(back + 1)
                busy = day in {one for _, one in kit.days[-SENSOR_DAYS:]}
                for hour in range(6, 22, 3):
                    warm = 24 + 6 * cos((hour - 14) * pi / 12)
                    for metric, value in (
                        ("temperature_c", warm),
                        ("humidity_percent", 95 - warm),
                        ("co2_ppm", 420 + (rng.randint(150, 700) if busy and 9 <= hour <= 15 else 0)),
                    ):
                        self.reading(id_, metric, round(value + rng.random(), 1), day, hour)

    def reading(self, device: str, metric: str, value: float, day: date, hour: int) -> None:
        when = at(day, hour)
        self.kit.add(
            "iot_readings",
            id=self.kit.next_id("ior", "iot_readings"),
            device_id=device,
            metric=metric,
            value=value,
            recorded_at=when,
            received_at=when + timedelta(seconds=4),
        )

    def used(self) -> None:
        """Meters count on each day; a month of the environment page is what they counted."""
        kit, rng, size = self.kit, self.random, self.kit.school.learners
        busy = {day for _, day in kit.days}
        amounts: dict[tuple[date, str], float] = {}
        first = kit.years[0].starts_on
        for (utility, unit, metric, name), (activity, *_, month) in zip(METERS, self.uses, strict=False):
            device, total = self.device(utility, name, "energy_meter", None), 10_000.0
            day = first
            while day < kit.today:
                spent = size * month / 25 * (rng.uniform(0.85, 1.15) if day in busy else rng.uniform(0.1, 0.2))
                total += spent
                key = day.replace(day=1), activity
                amounts[key] = amounts.get(key, 0) + spent
                self.reading(device, metric, round(total, 1), day, 23)
                day += timedelta(1)
            kit.add("iot_energy_meters", id=f"iom-{self.short}-{utility}", device_id=device, utility=utility, unit=unit,
                    last_reading_at=at(kit.today - timedelta(1), 23))  # fmt: skip
        for activity, _, unit, factor, _ in self.uses:
            kit.add("esg_emission_factors", id=f"esf-{self.short}-{activity}", activity=activity, unit=unit,
                    kg_co2e_per_unit=factor, source_label="Demo factor, not for reporting", valid_from=first,
                    created_at=self.begun)  # fmt: skip
        full = list(months(first, kit.today))
        for begin in full:
            end = begin.replace(day=monthrange(begin.year, begin.month)[1])
            part = sum(begin <= day <= end for day in busy) / 25
            for activity, category, unit, _, month in self.uses:
                meter = {"electricity": "electricity", "borewell": "water"}.get(activity)
                if not meter:
                    amounts[begin, activity] = size * month * part * rng.uniform(0.85, 1.15) + 1
                amounts[begin, activity] = round(amounts[begin, activity], 1)
                kit.add(
                    "esg_resource_records",
                    id=f"esr-{self.short}-{begin:%Y%m}-{activity}",
                    institution_id=kit.school.institution_id,
                    category=category,
                    activity=activity,
                    unit=unit,
                    quantity=amounts[begin, activity],
                    source="meter" if meter else "manual",
                    meter_id=meter and f"iom-{self.short}-{meter}",
                    participant_count=round(size * 0.2) if category == "travel" else None,
                    period_start=begin,
                    period_end=end,
                    recorded_by_staff_profile_id=None if meter else self.head,
                    created_at=at(end + timedelta(1), 9),
                )
        for nth, begin in enumerate(full):
            self.report(begin, amounts, approved=nth < len(full) - 1)

    def report(self, begin: date, amounts: dict[tuple[date, str], float], *, approved: bool) -> None:
        end = begin.replace(day=monthrange(begin.year, begin.month)[1])
        lines = [{"activity": activity, "quantity": amounts[begin, activity], "unit": unit,
                  "factorId": f"esf-{self.short}-{activity}", "kgCo2e": round(amounts[begin, activity] * factor, 2)}
                 for activity, _, unit, factor, _ in self.uses]  # fmt: skip
        made = at(end + timedelta(1), 15)
        self.kit.add(
            "esg_carbon_reports",
            id=f"esc-{self.short}-{begin:%Y%m}",
            institution_id=self.kit.school.institution_id,
            period_start=begin,
            period_end=end,
            lines=lines,
            total_kg_co2e=round(sum(float(str(x["kgCo2e"])) for x in lines), 2),
            status="approved" if approved else "draft",
            approved_by_staff_profile_id=self.head if approved else None,
            approved_at=made + timedelta(hours=1) if approved else None,
            created_at=made,
        )

    def laboratories(self) -> None:
        kit, rng, plan = self.kit, self.random, self.kit.duty
        helper = plan.first("LAB", kit.today).id
        weeks = [day for _, day in kit.days if day.isoweekday() == 1]
        for nth, day in enumerate(weeks):
            for room in self.labs:
                key, when = f"{self.short}-{room.lower()}-{day:%Y%m%d}", at(day, 8, 30)
                bad = nth % 23 == 7 and room == self.labs[-1]
                items = [
                    {"key": code, "label": text, "result": "fail" if bad and code == "first_aid" else "pass"}
                    for code, text in CHECKS
                ]
                kit.add(
                    "lab_risk_checks",
                    id=f"lrk-{key}",
                    room_id=room_id(kit.school, room),
                    session_label="Check of the week",
                    items=items,
                    outcome="blocked" if bad else "cleared",
                    checked_by_staff_profile_id=helper,
                    checked_at=when,
                    block_note="Closed until the first-aid box is filled." if bad else None,
                    created_at=when,
                )
                if rng.random() < 0.25:
                    spill = rng.random() < 0.15
                    kit.add(
                        "lab_safety_log_entries",
                        id=f"lsl-{key}",
                        client_id=stamp(f"lsl:{key}"),
                        institution_id=kit.school.institution_id,
                        room_id=room_id(kit.school, room),
                        kind="spill" if spill else "inspection",
                        note="A little water with salt was spilt and wiped away."
                        if spill
                        else "Shelves and labels checked.",
                        logged_by_staff_profile_id=helper,
                        occurred_at=at(day, 11),
                        created_at=at(day, 11, 5),
                    )
        for code, title, signs in PRACTICALS:
            kit.add(
                "practical_competencies",
                id=f"pcm-{self.short}-{code.lower()}",
                institution_id=kit.school.institution_id,
                code=code,
                title=title,
                kind="practical",
                required_signoffs=signs,
                active=True,
                created_at=self.begun,
                updated_at=self.begun,
            )
        year = kit.years[-1]
        oldest = max(place.level.age for _, place in kit.here[year.index])
        for learner, place in kit.here[year.index]:
            if place.level.age == oldest and learner.status == "enrolled":
                self.practise(learner, kit.teacher_of(year, place))

    def practise(self, learner: Learner, teacher: str) -> None:
        kit, rng = self.kit, self.random
        for nth, (code, _, _) in enumerate(PRACTICALS):
            for turn in range(rng.randint(1, 2)):
                key = f"{learner.id.removeprefix('lrn-')}-{nth}-{turn}"
                begin = at(kit.back(rng.randint(2, 90)), 13, 30)
                end, waits = begin + timedelta(minutes=80), rng.random() < 0.08
                seen = None if waits else end + timedelta(minutes=30)
                kit.add(
                    "practical_log_entries",
                    id=f"plg-{key}",
                    client_id=stamp(f"plg:{key}"),
                    learner_id=learner.id,
                    competency_id=f"pcm-{self.short}-{code.lower()}",
                    started_at=begin,
                    ended_at=end,
                    supervisor_staff_profile_id=teacher,
                    note="Done alone, with the values written down.",
                    evidence_file_ids=[],
                    status="submitted" if waits else "signed_off",
                    decided_at=seen,
                    created_at=end,
                    updated_at=seen or end,
                )

    def tables(self) -> Tables:
        return self.kit.tables(
            "iot_devices",
            "iot_energy_meters",
            "iot_readings",
            "esg_emission_factors",
            "esg_resource_records",
            "esg_carbon_reports",
            "lab_risk_checks",
            "lab_safety_log_entries",
            "practical_competencies",
            "practical_log_entries",
        )
