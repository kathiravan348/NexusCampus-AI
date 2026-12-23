"""M81 response and input contracts (`frontend/packages/contracts/src/esg.ts`)."""

from datetime import date, datetime, timedelta
from typing import Annotated, Literal, Self

from pydantic import BeforeValidator, Field, model_validator

from nexus.core.schemas import Contract
from nexus.modules.m60.write_router import Day, RecordId, WriteInput, _trimmed
from nexus.modules.m60.writes import invalid_field
from nexus.modules.m81.models import CATEGORY_OF

Category = Literal["energy", "water", "waste", "travel"]
Activity = Literal[
    "electricity", "gas", "diesel", "solar_generated", "mains", "borewell", "rainwater", "landfill", "recycled",
    "composted", "hazardous", "bus", "car", "two_wheeler", "rail", "air", "walk_cycle",
]  # fmt: skip
Unit = Literal["kwh", "litres", "kg", "km"]
ReportStatus = Literal["draft", "approved", "withdrawn"]
Decision = Literal["pending", "accepted", "dismissed"]
Text4000 = Annotated[str | None, BeforeValidator(_trimmed(4000))]
KgPerUnit = Annotated[float, Field(alias="kgCo2ePerUnit")]


class RecordOut(Contract):
    id: str
    tenant_id: str
    institution_id: str
    facility_id: str | None
    category: Category
    activity: Activity
    unit: Unit
    quantity: float
    source: Literal["meter", "manual", "import"]
    meter_id: str | None
    participant_count: int | None
    period_start: date
    period_end: date
    recorded_by_staff_profile_id: str | None
    created_at: datetime


class FactorOut(Contract):
    id: str
    tenant_id: str | None
    activity: Activity
    unit: Unit
    kg_co2e_per_unit: KgPerUnit
    source_label: str
    valid_from: date
    valid_to: date | None
    created_at: datetime


class LineOut(Contract):
    activity: Activity
    quantity: float
    unit: Unit
    factor_id: str
    kg_co2e: Annotated[float, Field(alias="kgCo2e")]


class ReportOut(Contract):
    id: str
    tenant_id: str
    institution_id: str | None
    period_start: date
    period_end: date
    lines: list[LineOut]
    total_kg_co2e: Annotated[float, Field(alias="totalKgCo2e")]
    narrative: str | None
    status: ReportStatus
    approved_by_staff_profile_id: str | None
    approved_at: datetime | None
    created_at: datetime


class DraftOut(Contract):
    id: str
    tenant_id: str
    report_id: str
    locale: str
    proposed_narrative: str
    highlights: list[str]
    reasons: list[str]
    decision: Decision
    decided_by_staff_profile_id: str | None
    decided_at: datetime | None
    created_at: datetime


def _check_period(start: date, end: date) -> list[str]:
    return [] if timedelta(0) <= end - start <= timedelta(days=366) else ["periodEnd"]


class RecordIn(WriteInput):
    institution_id: RecordId
    activity: Activity
    quantity: Annotated[float, Field(ge=0, le=1e12, allow_inf_nan=False)]
    participant_count: Annotated[int, Field(ge=5, le=1_000_000, strict=True)] | None
    period_start: Day
    period_end: Day

    @model_validator(mode="after")
    def _makes_sense(self) -> Self:
        wrong = _check_period(self.period_start, self.period_end)
        if (CATEGORY_OF[self.activity] == "travel") != (self.participant_count is not None):
            wrong.append("participantCount")
        if wrong:
            raise invalid_field(*wrong)
        return self


class FactorIn(WriteInput):
    activity: Activity
    kg_co2e_per_unit: Annotated[float, Field(alias="kgCo2ePerUnit", ge=0, le=10_000, allow_inf_nan=False)]
    source_label: Annotated[str, BeforeValidator(_trimmed(200))]
    valid_from: Day


class ReportIn(WriteInput):
    institution_id: RecordId | None
    period_start: Day
    period_end: Day

    @model_validator(mode="after")
    def _makes_sense(self) -> Self:
        if wrong := _check_period(self.period_start, self.period_end):
            raise invalid_field(*wrong)
        return self


class ReportTextIn(WriteInput):
    narrative: Text4000


class DecisionIn(WriteInput):
    decision: Literal["accepted", "dismissed"]
