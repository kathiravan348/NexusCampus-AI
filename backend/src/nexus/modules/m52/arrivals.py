"""Arrival times from the timetable and the bus's own progress (NEX-847, D336). No outside routing service."""

import math
from collections.abc import Sequence
from datetime import datetime, timedelta
from typing import NamedTuple

REACHED_METRES = 150
LATE_MINUTES = 10


class Point(NamedTuple):
    at: datetime
    latitude: float
    longitude: float


class Planned(NamedTuple):
    at: datetime
    latitude: float
    longitude: float


class Progress(NamedTuple):
    passed: int
    """How many of the planned stops the bus has reached or gone past."""
    arrivals: list[datetime | None]
    delay: int | None


def _flat(place: Point | Planned, origin: Point | Planned) -> tuple[float, float]:
    """Metres east and north of the origin; exact enough over a bus route."""
    turn = (place.longitude - origin.longitude + 180) % 360 - 180
    return turn * 111_320 * math.cos(math.radians(origin.latitude)), (place.latitude - origin.latitude) * 110_574


def _gap(stop: Planned, start: Point, end: Point) -> float:
    """The shortest distance from the stop to the straight line between two positions."""
    (ax, ay), (bx, by) = _flat(start, stop), _flat(end, stop)
    dx, dy = bx - ax, by - ay
    length = dx * dx + dy * dy
    part = 0.0 if not length else min(1.0, max(0.0, -(ax * dx + ay * dy) / length))
    return math.hypot(ax + part * dx, ay + part * dy)


def progress(stops: Sequence[Planned], points: Sequence[Point]) -> Progress:
    """Stops with a place in route order, and positions in time order.

    A stop counts as reached within REACHED_METRES. One stop may be skipped, never more, so a bus that crosses its own
    route is not moved ahead. The next arrival is the planned time between two stops, cut by the distance covered.
    """
    if not stops or not points:
        return Progress(0, [None] * len(stops), None)
    passed, before = 0, points[0]
    for point in points:
        moving = True
        while moving:
            moving = False
            for ahead in (0, 1):
                if passed + ahead < len(stops) and _gap(stops[passed + ahead], before, point) <= REACHED_METRES:
                    passed += ahead + 1
                    reached, moving = point.at, True
                    break
        before = point
    last = points[-1]
    if passed == len(stops):
        return Progress(passed, [None] * passed, _minutes(reached - stops[-1].at))
    target = stops[passed]
    if passed == 0:
        first = max(target.at, last.at)
    else:
        done, left = math.hypot(*_flat(last, stops[passed - 1])), math.hypot(*_flat(last, target))
        share = left / (done + left) if done + left else 0.0
        first = last.at + share * (target.at - stops[passed - 1].at)
    shift = first - target.at
    return Progress(passed, [None] * passed + [stop.at + shift for stop in stops[passed:]], _minutes(shift))


def _minutes(shift: timedelta) -> int:
    return max(0, int(shift.total_seconds() // 60))
