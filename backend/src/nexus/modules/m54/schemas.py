"""M54 request and response contracts."""

from datetime import date, datetime
from typing import Annotated, Any, Literal, Self
from uuid import UUID

from pydantic import BeforeValidator, Field, model_validator

from nexus.core.schemas import Contract
from nexus.modules.m54.models import DemandForecast
from nexus.modules.m60.write_router import Day
from nexus.modules.m60.writes import invalid_field
from nexus.modules.m85.write_router import ClientId, RecordId, UtcInstant, WriteInput, _trimmed

type Category = Literal["main", "side", "snack", "drink", "dessert"]
type Service = Literal["breakfast", "lunch", "snack", "dinner"]
type PlanStatus = Literal["active", "paused", "ended"]
type OrderStatus = Literal["placed", "collected", "cancelled", "refused_allergy"]
type Payment = Literal["wallet", "cash", "meal_plan"]
type Buyer = Literal["learner", "staff", "guest"]
type RefundKind = Literal["refund", "void"]
type RefundReason = Literal["wrong_item", "quality", "duplicate", "other"]
type Decision = Literal["pending", "accepted", "edited", "rejected"]
type Price = Annotated[int, Field(ge=0, le=9007199254740991)]
type Currency = Annotated[str, Field(pattern=r"^[A-Z]{3}$")]
type Allergen = Literal[
    "gluten",
    "crustaceans",
    "eggs",
    "fish",
    "peanuts",
    "soy",
    "milk",
    "tree_nuts",
    "celery",
    "mustard",
    "sesame",
    "sulphites",
    "lupin",
    "molluscs",
]
type Diet = Literal["vegetarian", "vegan", "halal", "kosher", "jain", "no_onion_garlic"]


class MenuItemIn(WriteInput):
    name: Annotated[str, BeforeValidator(_trimmed(120))]
    category: Category
    price: Price
    currency: Currency
    allergen_tags: Annotated[list[Allergen], Field(max_length=14)]
    diet_tags: Annotated[list[Diet], Field(max_length=6)]
    active: bool

    @model_validator(mode="after")
    def rules(self) -> Self:
        if len(set(self.allergen_tags)) != len(self.allergen_tags):
            raise invalid_field("allergenTags")
        if len(set(self.diet_tags)) != len(self.diet_tags):
            raise invalid_field("dietTags")
        return self


class DailyMenuIn(WriteInput):
    campus_id: RecordId
    date: Day
    service: Service
    item_ids: Annotated[list[RecordId], Field(min_length=1, max_length=40)]

    @model_validator(mode="after")
    def rules(self) -> Self:
        if len(set(self.item_ids)) != len(self.item_ids):
            raise invalid_field("itemIds")
        return self


class MealPlanIn(WriteInput):
    learner_id: RecordId
    name: Annotated[str, BeforeValidator(_trimmed(80))]
    services: Annotated[list[Service], Field(min_length=1, max_length=4)]
    starts_on: Day
    ends_on: Day
    price: Price
    currency: Currency

    @model_validator(mode="after")
    def rules(self) -> Self:
        if len(set(self.services)) != len(self.services):
            raise invalid_field("services")
        if self.ends_on < self.starts_on:
            raise invalid_field("endsOn")
        return self


class MealPlanStatusIn(WriteInput):
    status: PlanStatus


class PreOrderIn(WriteInput):
    learner_id: RecordId
    daily_menu_id: RecordId
    item_ids: Annotated[list[RecordId], Field(min_length=1, max_length=10)]


class SaleLine(WriteInput):
    item_id: RecordId
    quantity: Annotated[int, Field(ge=1, le=20)]
    unit_price: Price


class PosSaleIn(WriteInput):
    campus_id: RecordId
    buyer_kind: Buyer
    buyer_ref_id: RecordId | None
    lines: Annotated[list[SaleLine], Field(min_length=1, max_length=20)]
    total: Price
    currency: Currency
    payment: Payment
    at: UtcInstant
    client_id: ClientId
    device_id: RecordId
    override_reason: Annotated[str, BeforeValidator(_trimmed(300))] | None
    pre_order_id: RecordId | None = None

    @model_validator(mode="after")
    def rules(self) -> Self:
        if (self.buyer_kind == "guest") != (self.buyer_ref_id is None):
            raise invalid_field("buyerRefId")
        if self.pre_order_id is not None and self.buyer_kind != "learner":
            raise invalid_field("preOrderId")
        if self.total != sum(line.quantity * line.unit_price for line in self.lines):
            raise invalid_field("total")
        return self


class ForecastLine(WriteInput):
    item_id: RecordId
    expected_portions: Annotated[int, Field(ge=0, le=5000)]


class ForecastDecisionIn(WriteInput):
    decision: Literal["accepted", "edited", "rejected"]
    lines: Annotated[list[ForecastLine], Field(min_length=1, max_length=40)] | None = None

    @model_validator(mode="after")
    def rules(self) -> Self:
        if self.decision == "edited" and self.lines is None:
            raise invalid_field("lines")
        if self.decision != "edited" and "lines" in self.model_fields_set:
            raise invalid_field("body")
        return self


class PosSaleRefundIn(WriteInput):
    """The reason is a fixed list: free text could hold health data (V-2)."""

    kind: RefundKind
    reason: RefundReason
    lines: Annotated[list[SaleLine], Field(min_length=1, max_length=20)] | None = None

    @model_validator(mode="after")
    def rules(self) -> Self:
        if self.kind == "void":
            if "lines" in self.model_fields_set:
                raise invalid_field("body")
        elif self.lines is None or len({(row.item_id, row.unit_price) for row in self.lines}) != len(self.lines):
            raise invalid_field("lines")
        return self


class RowOut(Contract):
    id: str
    tenant_id: str


class MenuItemOut(RowOut):
    name: str
    category: Category
    price: int
    currency: str
    allergen_tags: list[Allergen]
    diet_tags: list[Diet]
    active: bool
    created_at: datetime
    updated_at: datetime


class DailyMenuOut(RowOut):
    campus_id: str
    date: date
    service: Service
    item_ids: list[str]
    published_at: datetime | None


class MealPlanOut(RowOut):
    learner_id: str
    name: str
    services: list[Service]
    starts_on: date
    ends_on: date
    price: int
    currency: str
    status: PlanStatus


class PreOrderOut(RowOut):
    learner_id: str
    daily_menu_id: str
    item_ids: list[str]
    status: OrderStatus
    placed_by_person_id: str
    created_at: datetime
    updated_at: datetime


class SaleLineOut(Contract):
    item_id: str
    quantity: int
    unit_price: int


class AllergyOverride(Contract):
    reason: Annotated[str, BeforeValidator(_trimmed(300))]
    by_staff_profile_id: str


class PosSaleOut(RowOut):
    campus_id: str
    buyer_kind: Buyer
    buyer_ref_id: str | None
    lines: list[SaleLineOut]
    total: int
    currency: str
    payment: Payment
    wallet_entry_id: str | None
    allergy_override: AllergyOverride | None
    at: datetime
    client_id: UUID
    device_id: str | None
    recorded_by_staff_profile_id: str


class PosSaleRefundOut(RowOut):
    sale_id: str
    kind: RefundKind
    lines: list[SaleLineOut]
    total: int
    currency: str
    reason: RefundReason
    wallet_entry_id: str | None
    recorded_by_staff_profile_id: str
    at: datetime


class ForecastLineOut(Contract):
    item_id: str
    expected_portions: int


class DemandForecastOut(RowOut):
    daily_menu_id: str
    ai_generated: Literal[True]
    lines: list[ForecastLineOut]
    expected_waste_portions: int
    reasons: list[str]
    decision: Decision
    decided_by_staff_profile_id: str | None
    decided_at: datetime | None
    created_at: datetime

    @classmethod
    def model_validate(cls, obj: Any, **kwargs: Any) -> Self:
        # The AI marker is derived from the stored forecast, but required on the wire.
        if isinstance(obj, DemandForecast):
            obj = {
                field.alias or name: True if name == "ai_generated" else getattr(obj, name)
                for name, field in cls.model_fields.items()
            }
        return super().model_validate(obj, **kwargs)
