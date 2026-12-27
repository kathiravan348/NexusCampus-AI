"""What only a coaching academy has (NEX-906): its test series and what learners ask there."""

from collections.abc import Mapping
from dataclasses import dataclass


@dataclass(frozen=True)
class Series:
    """Mock tests that go with the lessons of some courses, every few weeks of the year."""

    code: str
    name: str
    exam: str
    #: Codes of the levels that write it.
    levels: tuple[str, ...]
    #: Name of each part of a test and the bank its questions come from.
    parts: tuple[tuple[str, str], ...]
    #: Marks for a right answer, and what a wrong one takes away.
    right: float
    wrong: float
    minutes: int
    #: Weeks between two tests.
    every: int = 3
    #: Parents get a report each month.
    reports: bool = True


@dataclass(frozen=True)
class Doubt:
    """Bank it belongs to, the question, a first answer of the assistant and the answer of a teacher."""

    bank: str
    text: str
    first: str
    teacher: str


@dataclass(frozen=True)
class Prep:
    series: tuple[Series, ...]
    #: Bank → its questions, the right answer first.
    questions: Mapping[str, tuple[str, ...]]
    doubts: tuple[Doubt, ...]
    comments: tuple[tuple[int, str], ...]
    #: Level of the learner who signs in.
    shown: str = ""
