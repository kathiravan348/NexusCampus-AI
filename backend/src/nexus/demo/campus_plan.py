"""What a demo institution says about its life outside lessons (NEX-911): library, canteen, health, clubs, trips."""

from dataclasses import dataclass


@dataclass(frozen=True)
class Dish:
    name: str
    category: str
    #: Rupees.
    price: int
    service: str
    allergens: tuple[str, ...] = ()
    diets: tuple[str, ...] = ("vegetarian",)


@dataclass(frozen=True)
class Product:
    name: str
    category: str
    #: Label, article number and rupees of each kind.
    kinds: tuple[tuple[str, str, int], ...]
    levels: tuple[str, ...] = ()


@dataclass(frozen=True)
class Caller:
    """A kind of visitor: what they come for, from where, and how often one of them comes compared with the others."""

    kind: str
    purposes: tuple[str, ...]
    organisations: tuple[str, ...] = ()
    share: int = 1
    #: Code of the job they come to see.
    host: str = "OFFICE"


@dataclass(frozen=True)
class Complaint:
    text: str
    assessment: str
    outcome: str
    share: int = 1


@dataclass(frozen=True)
class Medicine:
    name: str
    dose: str
    route: str
    schedule: str
    instructions: str


@dataclass(frozen=True)
class Allergy:
    allergen: str
    severity: str
    reaction: str
    tags: tuple[str, ...] = ()


@dataclass(frozen=True)
class Club:
    name: str
    category: str
    meets: str
    size: int
    job: str
    from_age: int


@dataclass(frozen=True)
class Occasion:
    """An event on the nth day of every school year (counted in school days from the start)."""

    day: int
    title: str
    kind: str
    venue: str
    start: str
    end: str
    audiences: tuple[str, ...]
    #: Share of the learners who sign up; 0: nobody has to.
    share: float = 0
    #: House points for the first three houses; empty: not a contest between houses.
    points: tuple[int, ...] = ()


@dataclass(frozen=True)
class Team:
    sport: str
    name: str
    age_group: str
    gender: str
    ages: tuple[int, int]
    size: int
    #: What a player adds to a match, as in M65, and a usual and a very good score.
    scores: str
    usual: int
    best: int
    places: tuple[str, ...]
    #: Weekdays of the training; Monday is 1.
    weekdays: tuple[int, ...]


@dataclass(frozen=True)
class Trip:
    title: str
    destination: str
    #: Code of the level that goes, and the day of the school year.
    level: str
    day: int
    start: str
    end: str
    #: Rupees for each learner.
    cost: int
    stops: tuple[tuple[str, str, str], ...]
    hazards: tuple[tuple[str, int, int, str], ...]
    kind: str = "trip"


@dataclass(frozen=True)
class Drill:
    day: int
    kind: str
    title: str
    #: Text that goes to the families, and the notes of the person in charge.
    message: str
    log: tuple[tuple[str, str], ...]
    mode: str = "drill"
    #: Everybody is counted at the assembly points.
    muster: bool = True


@dataclass(frozen=True)
class CampusPlan:
    #: Subject of books and its shelf mark; each subject has a book of each form.
    topics: tuple[tuple[str, str], ...]
    forms: tuple[str, ...]
    tamil_books: tuple[tuple[str, str, str], ...]
    #: Age from which learners borrow, and loans on a usual day.
    borrow_from: int
    loans_a_day: int
    dishes: tuple[Dish, ...]
    #: Sales in the canteen on a usual day.
    sales_a_day: int
    lunch_plans: int
    products: tuple[Product, ...]
    callers: tuple[Caller, ...]
    #: Up to this age a learner is handed over at the gate.
    hand_over_until: int
    complaints: tuple[Complaint, ...]
    medicines: tuple[Medicine, ...]
    allergies: tuple[Allergy, ...]
    vaccines: tuple[str, ...]
    #: Place, what happened, injury.
    accidents: tuple[tuple[str, str, str], ...]
    #: Category and note of good and of bad points.
    praise: tuple[tuple[str, str], ...]
    warnings: tuple[tuple[str, str], ...]
    #: Place, severity, what happened, what was done.
    incidents: tuple[tuple[str, str, str, str], ...]
    talks: tuple[str, ...]
    #: Category, level, and the notes in order: (kind, text).
    cases: tuple[tuple[str, str, tuple[tuple[str, str], ...]], ...]
    houses: tuple[tuple[str, str], ...]
    clubs: tuple[Club, ...]
    occasions: tuple[Occasion, ...]
    teams: tuple[Team, ...]
    rivals: tuple[str, ...]
    #: Name, unit, usual value and spread of each fitness test, and the ages that take them.
    fitness: tuple[tuple[str, str, float, float], ...]
    fitness_ages: tuple[int, int]
    trips: tuple[Trip, ...]
    drills: tuple[Drill, ...]
    assembly_points: tuple[str, ...]
    #: Jobs that do the work.
    nurse: str = "NURSE"
    canteen: str = "CANTEEN"
    counsellor: str = "COUNSEL"
    librarian: str = "LIB"
    gate: str = "CARE"
    sports: str = "PET"
    office: str = "OFFICE"
