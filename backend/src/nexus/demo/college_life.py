"""What only a college says about itself (NEX-902): credits, hostel, companies that recruit, and internships."""

from collections.abc import Mapping
from dataclasses import dataclass, field
from hashlib import sha256
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from nexus.demo.people import Learner

#: Kind of fee of the hostel.
HOSTEL = "HOST"


@dataclass(frozen=True)
class Hostel:
    #: Share of the students who live there, and rupees a year with food.
    share: float
    fee: int
    #: Name and `male` or `female`.
    blocks: tuple[tuple[str, str], ...]
    beds: int = 3
    floors: int = 4
    warden: str = "WARDEN"


@dataclass(frozen=True)
class Company:
    """Comes every season; no firm is real."""

    name: str
    sector: str
    #: Courses it looks at; empty: all.
    tracks: tuple[str, ...]
    roles: tuple[str, ...]
    #: Lowest and highest pay, in thousands of rupees a year.
    pay: tuple[int, int]
    #: Share of those who apply that gets an offer.
    takes: float
    #: Lowest average in percent.
    needs: int = 60


@dataclass(frozen=True)
class Placing:
    companies: tuple[Company, ...]
    #: Code of the job that looks after placements.
    officer: str = "PLACE"


@dataclass(frozen=True)
class Stay:
    """Weeks that all students of a level spend outside: `after` the year, in the holidays, or in its week `begins`."""

    levels: tuple[str, ...]
    kind: str
    weeks: int
    hours: int
    credits: float
    begins: int = 0
    #: Rupees a month; 0: none.
    stipend: int = 0
    share: float = 1


@dataclass(frozen=True)
class Interns:
    stays: tuple[Stay, ...]
    #: Department → hosts, roles, and pairs of work done and what was learnt.
    hosts: Mapping[str, tuple[str, ...]]
    roles: Mapping[str, tuple[str, ...]]
    weeks: Mapping[str, tuple[tuple[str, str], ...]]
    criteria: tuple[str, ...] = ("Comes on time", "Knows the basics", "Works in a team", "Writes clear reports")


@dataclass(frozen=True)
class Research:
    """What a university does research on (M71)."""

    #: Department → titles; after `|` stands who takes part: `people` or `children`.
    topics: Mapping[str, tuple[str, ...]]
    #: Department → courses whose students help.
    tracks: Mapping[str, tuple[str, ...]]
    sponsors: tuple[str, ...]
    venues: tuple[str, ...]
    guests: tuple[str, ...]


@dataclass(frozen=True)
class CollegeLife:
    hostel: Hostel | None = None
    placing: Placing | None = None
    interns: Interns | None = None
    #: Department → titles of theses.
    theses: Mapping[str, tuple[str, ...]] = field(default_factory=dict)
    research: Research | None = None
    #: Level of the student who signs in.
    shown: str = ""


def lives_in(hostel: Hostel, learner: "Learner") -> bool:
    """The same answer for the fee, the bus and the bed."""
    number = int(sha256(f"bed:{learner.id}".encode()).hexdigest()[:8], 16)
    return number / 0xFFFFFFFF < hostel.share
