"""School buses (M52, NEX-896): routes, stops, who rides, the trips of 24 months and the boardings of the last weeks."""

import random
from collections import Counter
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from uuid import NAMESPACE_URL, uuid5

from nexus.demo.attendance import Rolls, at, since
from nexus.demo.calendar import AcademicYear
from nexus.demo.college_life import lives_in
from nexus.demo.institutions import BusLine, Institution
from nexus.demo.people import Community, Learner, Staff
from nexus.demo.staff_leave import StaffLeave
from nexus.demo.structure import Row, Tables

#: Boardings of so many school days; the trips themselves go back 24 months.
DAYS_OF_BOARDING, MINUTES_BETWEEN = 20, 7
ARRIVES, LEAVES, LEAVES_SATURDAY = (8, 50), (16, 10), (12, 25)
SCHOOL_STOP, DELAYED = "School gate", 0.03
REASONS = ("of heavy traffic", "of a road closed for a festival", "of a flat tyre", "of heavy rain")


@dataclass(frozen=True)
class Ride:
    """A learner on a bus: the same stop for as long as they take the bus."""

    learner: Learner
    line: int
    stop: int
    years: tuple[int, ...]


def rides(school: Institution, community: Community) -> list[Ride]:
    """Whole homes ride or do not. A home that would fill a bus over its seats comes another way."""
    rng = random.Random(f"{school.key}:buses")  # noqa: S311
    buses, found = school.buses, list[Ride]()
    full: Counter[tuple[int, int]] = Counter()
    for home in community.homes:
        if not buses.lines or rng.random() >= buses.share:
            continue
        line = rng.randrange(len(buses.lines))
        stop = rng.randrange(len(buses.lines[line].stops))
        family = [
            Ride(child, line, stop, tuple(p.year for p in child.places if p.level.program in buses.programs))
            for child in home.children
        ]
        hostel = school.college.hostel if school.college else None
        family = [ride for ride in family if ride.years and not (hostel and lives_in(hostel, ride.learner))]
        more = Counter((line, year) for ride in family for year in ride.years)
        if all(full[key] + count <= buses.seats for key, count in more.items()):
            full += more
            found += family
    return found


def route_id(school: Institution, line: int, direction: str) -> str:
    return f"rte-{school.short}-{line + 1}-{'in' if direction == 'to_campus' else 'out'}"


def _stops(line: BusLine, direction: str) -> list[tuple[str, str, float, float, str]]:
    """Id, name, place and time of each stop. In the afternoon the bus drives the same way back."""
    places = [(f"s{n}", *stop) for n, stop in enumerate(line.stops, 1)]
    morning = direction == "to_campus"
    ordered = places if morning else places[::-1]
    minutes = ARRIVES[0] * 60 + ARRIVES[1] - MINUTES_BETWEEN * len(places) if morning else LEAVES[0] * 60 + LEAVES[1]
    school = [("school", SCHOOL_STOP, *line.school)]
    made = []
    for id_, name, latitude, longitude in [*ordered, *school] if morning else [*school, *ordered]:
        made.append((id_, name, latitude, longitude, f"{minutes // 60:02d}:{minutes % 60:02d}"))
        minutes += MINUTES_BETWEEN
    return made


class _Fleet:
    def __init__(
        self,
        school: Institution,
        years: tuple[AcademicYear, ...],
        community: Community,
        riders: list[Ride],
        rolls: Rolls,
        office: StaffLeave,
        today: date,
    ) -> None:
        self.school, self.years, self.riders, self.office, self.today = school, years, riders, office, today
        self.random = random.Random(f"{school.key}:trips")  # noqa: S311
        self.drivers = [member for member in community.staff if member.job.code == "DRIVER"]
        self.attendants = [member for member in community.staff if member.job.code == "ATT"]
        days = {row["id"]: row["date"] for row in rolls.sessions}
        self.away = {
            (row["learner_id"], days[row["session_id"]]) for row in rolls.exceptions if row["status"] != "late"
        }
        self.trips: list[Row] = []
        self.scans: list[Row] = []
        self.alerts: list[Row] = []

    def fixed(self) -> Tables:
        tenant, short = self.school.tenant_id, self.school.short
        routes, stops, vehicles, crews = list[Row](), list[Row](), list[Row](), list[Row]()
        for n, line in enumerate(self.school.buses.lines):
            for direction, word in (("to_campus", "morning"), ("from_campus", "afternoon")):
                route = route_id(self.school, n, direction)
                routes.append(
                    {
                        "id": route,
                        "tenant_id": tenant,
                        "campus_id": self.school.campus_id,
                        "code": f"BUS{n + 1}-{'AM' if direction == 'to_campus' else 'PM'}",
                        "name": f"Bus {n + 1}, {line.name}, {word}",
                        "direction": direction,
                        "active": True,
                    }
                )
                stops += [
                    {
                        "tenant_id": tenant,
                        "route_id": route,
                        "id": id_,
                        "name": name,
                        "stop_order": order,
                        "scheduled_time": time,
                        "latitude": latitude,
                        "longitude": longitude,
                    }
                    for order, (id_, name, latitude, longitude, time) in enumerate(_stops(line, direction), 1)
                ]
            vehicles.append(
                {
                    "id": f"veh-{short}-{n + 1}",
                    "tenant_id": tenant,
                    # No district has the number 00, so this plate belongs to nobody.
                    "plate": f"TN 00 MT {n + 1:04d}",
                    "seats": self.school.buses.seats,
                    "kind": "bus",
                    # One certificate runs out soon, so the office finds something to do.
                    "fitness_certificate_expires_on": self.today + timedelta(18 if n == 3 else 120 + 40 * n),
                    "active": True,
                }
            )
            crews.append(
                {
                    "id": f"dra-{short}-{n + 1}",
                    "tenant_id": tenant,
                    "vehicle_id": f"veh-{short}-{n + 1}",
                    "driver_staff_profile_id": self.drivers[n].id,
                    "attendant_staff_profile_id": self.attendants[n].id,
                    "valid_from": self.years[0].starts_on,
                }
            )
        return [
            ("transport_routes", routes),
            ("transport_route_stops", stops),
            ("vehicles", vehicles),
            ("driver_assignments", crews),
            ("stop_assignments", list(self.assignments())),
        ]

    def span(self, ride: Ride) -> tuple[date, date | None]:
        return self.years[ride.years[0]].starts_on, ride.learner.left_on

    def assignments(self) -> Iterator[Row]:
        for number, ride in enumerate(self.riders, 1):
            first, last = self.span(ride)
            for direction in ("to_campus", "from_campus"):
                yield {
                    "id": f"sta-{self.school.short}-{number:04d}-{'in' if direction == 'to_campus' else 'out'}",
                    "tenant_id": self.school.tenant_id,
                    "learner_id": ride.learner.id,
                    "route_id": route_id(self.school, ride.line, direction),
                    "stop_id": f"s{ride.stop + 1}",
                    "valid_from": first,
                    "valid_to": last,
                    "created_at": at(first, 9, 0),
                }

    def drive(self) -> None:
        start = since(self.years, self.today)
        days = [day for year in self.years for day in year.school_days(self.today) if day >= start]
        recent = set(days[-DAYS_OF_BOARDING:])
        for day in days:
            for line in range(len(self.school.buses.lines)):
                on_board = sorted(
                    (
                        ride
                        for ride in self.riders
                        if ride.line == line
                        and self.span(ride)[0] <= day
                        and ((left := self.span(ride)[1]) is None or day <= left)
                    ),
                    key=lambda ride: ride.learner.id,
                )
                for direction in ("to_campus", "from_campus"):
                    self.trip(day, line, direction, on_board, scans=day in recent)

    def trip(self, day: date, line: int, direction: str, riders: list[Ride], *, scans: bool) -> None:
        rng, morning = self.random, direction == "to_campus"
        id_ = f"trp-{self.school.short}-{line + 1}{'a' if morning else 'p'}-{day:%Y%m%d}"
        # Today the morning is over, the buses home have not left yet, and bus 3 came late.
        done = day < self.today or morning
        delay = rng.randint(10, 35) if rng.random() < DELAYED else rng.choice((0, 0, 0, 2, 3, 5))
        if day == self.today:
            delay = 25 if line == 2 else 0
        driver, attendant = self.drivers[line], self.attendants[line]
        if self.office.away_on(driver, [day]):
            driver = attendant
        times = [stop[4] for stop in _stops(self.school.buses.lines[line], direction)]
        early = 0 if morning or day.isoweekday() < 6 else (LEAVES[0] - LEAVES_SATURDAY[0]) * 60 - 15
        planned = [at(day, int(time[:2]), int(time[3:])) - timedelta(minutes=early) for time in times]
        ended = planned[-1] + timedelta(minutes=delay + rng.randint(0, 2))
        base = {"tenant_id": self.school.tenant_id}
        self.trips.append(
            {
                "id": id_,
                **base,
                "route_id": route_id(self.school, line, direction),
                "vehicle_id": f"veh-{self.school.short}-{line + 1}",
                "date": day,
                "status": "completed" if done else "scheduled",
                "started_at": planned[0] - timedelta(minutes=4) if done else None,
                "ended_at": ended if done else None,
                "delay_minutes": delay if done else None,
                "driver_staff_profile_id": driver.id,
                "scheduled_riders": [ride.learner.id for ride in riders],
                "started_client_id": uuid5(NAMESPACE_URL, f"{id_}:start") if done else None,
                "started_by_staff_profile_id": driver.id if done else None,
                "ended_client_id": uuid5(NAMESPACE_URL, f"{id_}:end") if done else None,
                "ended_by_staff_profile_id": driver.id if done else None,
            }
        )
        if done and delay >= 10:
            self.alerts.append(
                {
                    "id": f"dal-{id_.removeprefix('trp-')}",
                    **base,
                    "trip_id": id_,
                    "delay_minutes": delay,
                    "message": f"Bus {line + 1} is about {delay} minutes late because {rng.choice(REASONS)}.",
                    "sent_at": planned[0] + timedelta(minutes=5),
                    "sent_by_staff_profile_id": attendant.id,
                    "recipients": sum(len(ride.learner.home.guardians) for ride in riders),
                }
            )
        if done and scans:
            order = {stop[0]: planned[n] for n, stop in enumerate(_stops(self.school.buses.lines[line], direction))}
            for ride in riders:
                self.scan(id_, ride, day, morning, attendant, order, ended)

    def scan(
        self,
        trip: str,
        ride: Ride,
        day: date,
        morning: bool,
        attendant: Staff,
        order: dict[str, datetime],
        ended: datetime,
    ) -> None:
        home = f"s{ride.stop + 1}"
        board, leave = (home, "school") if morning else ("school", home)
        on = order[board] + timedelta(seconds=self.random.randint(0, 100))
        off = min(max(order[leave], on) + timedelta(seconds=self.random.randint(20, 110)), ended)
        away = (ride.learner.id, day) in self.away
        events = [("absent", board, on)] if away else [("boarded", board, on), ("alighted", leave, off)]
        for event, stop, when in events:
            id_ = f"bsc-{trip.removeprefix('trp-')}-{ride.learner.id[-5:]}-{event[0:2]}"
            self.scans.append(
                {
                    "id": id_,
                    "tenant_id": self.school.tenant_id,
                    "trip_id": trip,
                    "learner_id": ride.learner.id,
                    "stop_id": stop,
                    "event": event,
                    "method": "manual" if away or self.random.random() < 0.06 else "card",
                    "at": when,
                    "client_id": uuid5(NAMESPACE_URL, id_),
                    "recorded_by_staff_profile_id": attendant.id,
                }
            )


def tables(
    school: Institution,
    years: tuple[AcademicYear, ...],
    community: Community,
    riders: list[Ride],
    rolls: Rolls,
    office: StaffLeave,
    today: date,
) -> Tables:
    fleet = _Fleet(school, years, community, riders, rolls, office, today)
    fleet.drive()
    return [
        *fleet.fixed(),
        ("transport_trips", fleet.trips),
        ("boarding_scans", fleet.scans),
        ("delay_alerts", fleet.alerts),
    ]
