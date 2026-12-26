"""Frozen M25-M28 home and KPI wire shapes (`frontend/packages/contracts/src/homes.ts`).

Home cards and KPIs carry counts and aggregates only, never other people's personal data (G-6, V-7).
"""

from datetime import date, datetime
from typing import Annotated, Literal, Self

from pydantic import Field, StrictBool, StrictInt, StringConstraints, model_validator

from nexus.core.schemas import Contract
from nexus.modules.m15.schemas import Id

CardKind = Literal[
    "attendance",
    "fees",
    "results",
    "timetable",
    "messages",
    "notices",
    "consents",
    "pickups",
    "leave",
    "payslips",
    "tasks",
    "kpi",
    "alerts",
]
MessageKey = Annotated[
    str, StringConstraints(pattern=r"^(common|term|[mp]\d{2})\.[a-z][A-Za-z0-9]*(\.[a-z][A-Za-z0-9]*)*$")
]


class HomeCard(Contract):
    kind: CardKind
    title_key: MessageKey
    module_id: Annotated[str, StringConstraints(pattern=r"^[MP](0[1-9]|[1-9]\d)$")]
    count: Annotated[StrictInt, Field(ge=0)] | None
    severity: Literal["info", "warning", "critical"] | None
    href: Annotated[str, StringConstraints(max_length=200, pattern=r"^/[a-z0-9/-]*$")]


class RoleHomeOut(Contract):
    role: Literal["family", "learner", "staff", "leader"]
    person_id: Id
    learner_ids: Annotated[list[Id], Field(max_length=10)]
    cards: Annotated[list[HomeCard], Field(min_length=1, max_length=24)]
    generated_at: datetime

    @model_validator(mode="after")
    def rules(self) -> Self:
        if len(set(self.learner_ids)) != len(self.learner_ids):
            raise ValueError("learnerIds has duplicates")
        if self.role in {"staff", "leader"} and self.learner_ids:
            raise ValueError("learnerIds must be empty for staff and leader homes")
        if any(card.href.startswith("//") for card in self.cards):
            raise ValueError("href must be an app path")
        return self


class KpiOut(Contract):
    code: Annotated[str, StringConstraints(pattern=r"^[a-z][a-z0-9_]{2,39}$")]
    label_key: MessageKey
    value: float | int
    unit: Literal["count", "percent", "minor_units", "days"]
    currency: str | None
    trend: Literal["up", "down", "flat"] | None
    as_of: datetime

    @model_validator(mode="after")
    def rules(self) -> Self:
        if self.unit == "minor_units" and not float(self.value).is_integer():
            raise ValueError("value must be an integer when unit is minor_units")
        return self


AttentionCode = Literal[
    "boardersLate",
    "dataRequests",
    "registers",
    "learnerLeave",
    "marks",
    "reportCards",
    "lessonPlans",
    "applications",
    "overdueFees",
    "refunds",
    "staffLeave",
    "outPasses",
    "purchases",
    "repairs",
    "serviceRequests",
    "tripsNoTaker",
    "visitorsLate",
    "feesDue",
    "tripConsents",
    "assignmentsDue",
    "leaveWaiting",
]


class AttentionEntryOut(Contract):
    """One kind of work that waits (`contracts/src/attention.ts`): counts only, no name and no record id."""

    code: AttentionCode
    module_id: Annotated[str, StringConstraints(pattern=r"^[MP](0[1-9]|[1-9]\d)$")]
    count: Annotated[StrictInt, Field(ge=1)]
    late: Annotated[StrictInt, Field(ge=0)]
    oldest_on: date | None
    urgency: Literal["info", "warning", "critical"]
    href: Annotated[str, StringConstraints(max_length=200, pattern=r"^/[a-z0-9/-]*$")]


class AttentionOut(Contract):
    entries: Annotated[list[AttentionEntryOut], Field(max_length=40)]
    checked: Annotated[list[AttentionCode], Field(max_length=40)]
    generated_at: datetime


FigureCode = Literal[
    "attendance",
    "feesMonth",
    "feesOverdue",
    "applications",
    "lessonsToday",
    "ownAttendance",
    "toMark",
    "assessmentsWeek",
    "feesToday",
    "feesWeek",
    "tripsToday",
    "tripsRunning",
    "tripsDelayed",
    "tripsNoTaker",
    "visitorsInside",
    "visitorsExpected",
    "visitorsLate",
    "childrenCollected",
    "childAttendance",
    "feesOpen",
    "enquiriesOpen",
    "offersOpen",
    "learnersEnrolled",
    "learnersNew",
    "learnersNoClass",
    "registersOpen",
    "assessmentsDue",
    "marksWaiting",
    "papersSoon",
    "papersNoSeats",
    "coursesPublished",
    "coursesDraft",
    "discussionsWeek",
    "homeworkOpen",
    "homeworkDue",
    "homeworkToMark",
    "testsOpen",
    "testsSoon",
    "testsToMark",
    "loansOut",
    "loansOverdue",
    "holdsReady",
    "diaryToday",
    "summariesDraft",
    "staffActive",
    "positionsOpen",
    "joiningTasks",
    "contractsEnding",
    "payRunsOpen",
    "payRunsToPay",
    "leaveToDecide",
    "staffOnLeave",
    "staffAbsent",
    "stockLow",
    "stockOut",
    "assetsRepair",
    "requestsToDecide",
    "ordersWaiting",
    "invoicesToCheck",
    "invoicesToPay",
    "ticketsOpen",
    "ticketsLate",
    "ticketsNoOwner",
    "bedsInUse",
    "bedsFree",
    "outPassesToDecide",
    "boardersLate",
    "mealsOrdered",
    "canteenSales",
    "mealPlansActive",
    "shopToPrepare",
    "shopToCollect",
    "shopSales",
    "eventsSoon",
    "eventsDraft",
    "eventRegistrations",
    "outingsNow",
    "outingsSoon",
    "consentsOpen",
]
FigureUnit = Literal["count", "percent", "minor_units", "days"]
ModuleId = Annotated[str, StringConstraints(pattern=r"^[MP](0[1-9]|[1-9]\d)$")]


class FigureOut(Contract):
    """One figure of a role's home (`contracts/src/figures.ts`): a sum or a share, never a person."""

    code: FigureCode
    module_id: ModuleId
    value: float | int
    unit: FigureUnit
    currency: str | None
    previous: float | int | None
    on: date | None
    missing: Annotated[StrictInt, Field(ge=0)]
    href: Annotated[str, StringConstraints(max_length=200, pattern=r"^/[a-z0-9/-]*$")]


class FigurePointOut(Contract):
    on: date
    value: float | int


class FigureSeriesOut(Contract):
    code: Literal["attendanceDays", "feesMonths", "ownAttendanceDays"]
    module_id: ModuleId
    unit: FigureUnit
    currency: str | None
    points: Annotated[list[FigurePointOut], Field(min_length=1, max_length=31)]


class FigureHomeOut(Contract):
    home: Literal["leader", "teacher", "accounts", "transport", "gate"]
    figures: Annotated[list[FigureOut], Field(min_length=1, max_length=8)]
    series: Annotated[list[FigureSeriesOut], Field(max_length=4)]


class FiguresOut(Contract):
    homes: Annotated[list[FigureHomeOut], Field(max_length=8)]
    generated_at: datetime


class ModuleFiguresOut(Contract):
    """The dashboard of one module (D343); no figures when the person has none there."""

    module_id: ModuleId
    figures: Annotated[list[FigureOut], Field(max_length=8)]
    series: Annotated[list[FigureSeriesOut], Field(max_length=4)]
    generated_at: datetime


class NumberChoiceOut(Contract):
    code: FigureCode
    module_id: ModuleId


class WeekSummaryOut(Contract):
    """The chosen figures on the Monday of a week; `previous` is the Monday before."""

    starts_on: date
    figures: Annotated[list[FigureOut], Field(min_length=1, max_length=8)]


class MyNumbersIn(Contract):
    codes: Annotated[list[FigureCode], Field(max_length=8)]
    weekly: StrictBool

    @model_validator(mode="after")
    def fits(self) -> Self:
        if len(set(self.codes)) != len(self.codes):
            raise ValueError("codes must be unique")
        if self.weekly and not self.codes:
            raise ValueError("a weekly summary needs a figure")
        return self


class MyNumbersOut(Contract):
    """The person's own numbers (D344): what they may choose, what they chose, and the last weekly summary."""

    codes: Annotated[list[FigureCode], Field(max_length=8)]
    weekly: bool
    choices: Annotated[list[NumberChoiceOut], Field(max_length=100)]
    figures: Annotated[list[FigureOut], Field(max_length=8)]
    week: WeekSummaryOut | None
    generated_at: datetime


class ChildHomeOut(Contract):
    """One child of a guardian, or the learner's own entry (`contracts/src/children.ts`): no name and no reason."""

    learner_id: Id
    waiting: Annotated[list[AttentionEntryOut], Field(max_length=8)]
    checked: Annotated[list[AttentionCode], Field(max_length=8)]
    figures: Annotated[list[FigureOut], Field(max_length=8)]


class ChildrenOut(Contract):
    children: Annotated[list[ChildHomeOut], Field(max_length=10)]
    generated_at: datetime
