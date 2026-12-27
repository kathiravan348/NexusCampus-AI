"""What a demo institution says about its things and its money (NEX-919): stores, furniture, vendors, repairs, bills."""

from dataclasses import dataclass


@dataclass(frozen=True)
class Store:
    name: str
    #: Code of the job that looks after it, and of those who take things from it.
    keeper: str
    users: tuple[str, ...]


@dataclass(frozen=True)
class Item:
    sku: str
    name: str
    unit: str
    #: Rupees for one unit, and how many are used in a month.
    cost: int
    monthly: int
    store: str
    trade: str
    #: A third of it is handed on to the cupboard near the small children, and given out there.
    cupboard: bool = False


@dataclass(frozen=True)
class Vendor:
    name: str
    contact: str
    trade: str
    blocked: bool = False


@dataclass(frozen=True)
class Thing:
    """A kind of furniture or equipment. `places` are codes of rooms, `CLASSES` for every classroom, or free text."""

    code: str
    name: str
    category: str
    #: Rupees for one, and the months it lasts (0: it does not lose value).
    cost: int
    life: int
    places: tuple[str, ...]
    each: int = 1
    #: Age in years, in turns.
    ages: tuple[int, ...] = (6,)
    trade: str = ""
    #: The last ones were bought through an order: (days ago, how many).
    new: tuple[int, int] = (0, 0)
    #: Number of one, counted from 1 → what became of it.
    fates: tuple[tuple[int, str], ...] = ()


@dataclass(frozen=True)
class Extra:
    """A purchase outside the monthly round: days ago, lines of (text, quantity, rupees) and what happens to it:
    draft, asked (waits for the head), rejected, offers (nobody has chosen one yet), cancelled, short (comes in two
    parts), price (the bill asks for too much) or wait (nobody has accepted the bill yet)."""

    ago: int
    job: str
    trade: str
    purpose: str
    lines: tuple[tuple[str, int, int], ...]
    account: str
    fate: str = ""


@dataclass(frozen=True)
class Repair:
    category: str
    priority: str
    text: str
    #: Codes of rooms, `CLASSES`, or the code of a thing.
    place: str
    fix: str


@dataclass(frozen=True)
class Service:
    title: str
    every: int
    #: Code of a room or of a thing; each thing of that kind gets its own.
    place: str
    job: str
    #: Days from today to the next one; it is late when below 0. Things of one kind follow each other week by week.
    due: int


@dataclass(frozen=True)
class Booking:
    purpose: str
    room: str
    #: Monday is 1.
    weekday: int
    start: str
    end: str
    people: int
    job: str
    every_weeks: int


@dataclass(frozen=True)
class Bill:
    """Paid from the bank on a day of the month, in all months or in some: between two amounts in rupees."""

    account: str
    text: str
    day: int
    low: int
    high: int
    months: tuple[int, ...] = ()


@dataclass(frozen=True)
class HousePlan:
    stores: dict[str, Store]
    items: tuple[Item, ...]
    vendors: tuple[Vendor, ...]
    #: Trade → goods and services tax in percent.
    taxes: dict[str, int]
    things: tuple[Thing, ...]
    extras: tuple[Extra, ...]
    repairs: tuple[Repair, ...]
    services: tuple[Service, ...]
    bookings: tuple[Booking, ...]
    bills: tuple[Bill, ...]
    #: Money at the start of the time shown, in rupees; the loan goes down by `loan_part` a month.
    bank: int
    cash: int
    loan: int
    loan_part: int
    #: Account → rupees planned for this school year.
    budget: dict[str, int]
    #: Who repairs what: category → job; the entry "" is for all others.
    menders: dict[str, str]
