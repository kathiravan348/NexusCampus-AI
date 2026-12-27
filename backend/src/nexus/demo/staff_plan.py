"""What a demo institution says about its staff (NEX-910): shifts, posts that change hands, courses and texts."""

from dataclasses import dataclass


@dataclass(frozen=True)
class Shift:
    name: str
    start: str
    end: str
    break_minutes: int
    #: Monday is 1.
    weekdays: tuple[int, ...] = (1, 2, 3, 4, 5, 6)


@dataclass(frozen=True)
class Handover:
    """The nth person of a job (who are experts in `expert`) came in `year` and `term`, both counted from 0; somebody
    else had the post before. Teachers change at the start of a year, because classes keep their teacher till then."""

    job: str
    nth: int
    year: int
    term: int = 0
    expert: str = ""
    reason: str = "resigned"


@dataclass(frozen=True)
class Vacancy:
    """A post the school looks for. With `nth`, that person is on notice until the end of the year."""

    job: str
    title: str
    text: str
    #: How many weeks ago the post was published; 0: still a draft.
    weeks: int
    applicants: int = 0
    nth: int | None = None
    expert: str = ""


@dataclass(frozen=True)
class Course:
    title: str
    provider: str
    mode: str
    hours: int
    #: Year, counted from 0, and day of that year.
    year: int
    day: int
    #: Codes of the jobs that take part, and the share of them that does.
    jobs: tuple[str, ...]
    share: float
    #: The certificate is good for so many years; 0: for ever.
    good_for: int = 0


@dataclass(frozen=True)
class StaffPlan:
    shifts: dict[str, Shift]
    handovers: tuple[Handover, ...]
    vacancies: tuple[Vacancy, ...]
    courses: tuple[Course, ...]
    #: Goals of teachers and of everyone else.
    teacher_goals: tuple[str, ...]
    other_goals: tuple[str, ...]
    #: What a head looks at in a lesson, and what they write by the average of the marks (1 to 4), the best first.
    focus: tuple[str, ...]
    criteria: tuple[str, ...]
    observed: tuple[tuple[float, tuple[str, ...]], ...]
    self_reviews: tuple[str, ...]
    #: Overall rating (1 to 5) → what the head writes.
    reviews: dict[int, tuple[str, ...]]
