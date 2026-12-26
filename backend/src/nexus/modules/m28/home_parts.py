"""The parts a home is made of (NEX-853): figures and series with the right that opens each of them."""

from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import date

from nexus.modules.m28.viewer import Viewer


@dataclass(frozen=True)
class Found:
    value: float
    #: The same figure for the period before, and the day this one is about.
    previous: float | None = None
    on: date | None = None
    #: Registers of that day that are not handed in yet.
    missing: int = 0


@dataclass(frozen=True)
class Figure:
    code: str
    module: str
    right: str
    unit: str
    href: str
    find: Callable[[Viewer, str], Awaitable[Found | None]]


@dataclass(frozen=True)
class Series:
    code: str
    module: str
    right: str
    unit: str
    find: Callable[[Viewer, str], Awaitable[list[tuple[date, float]]]]


@dataclass(frozen=True)
class Dashboard:
    """What the page of one module shows first; the figures check their own rights."""

    figures: tuple[Figure, ...]
    series: tuple[Series, ...] = ()


@dataclass(frozen=True)
class Home:
    code: str
    #: Whether this home is for this person; the figures check their own rights.
    fits: Callable[[Viewer], Awaitable[bool]]
    figures: tuple[Figure, ...]
    series: tuple[Series, ...] = ()
