"""Shop input and output contracts."""

from datetime import datetime
from typing import Annotated, Any, Literal, Self
from uuid import UUID

from pydantic import BeforeValidator, Field, model_validator
from pydantic.alias_generators import to_camel

from nexus.core.schemas import Contract
from nexus.modules.m55.models import RestockSuggestion
from nexus.modules.m60.writes import invalid_field
from nexus.modules.m85.write_router import ClientId, RecordId, UtcInstant, WriteInput, _trimmed

type Category = Literal["uniform", "books", "stationery", "kit", "sports", "other"]
type Status = Literal["placed", "paid", "ready", "collected", "cancelled"]
type Payment = Literal["wallet", "online", "cash_on_collection"]
type TillPayment = Literal["wallet", "cash"]
type Kind = Literal["sale", "return"]
type Decision = Literal["pending", "accepted", "edited", "rejected"]
type Price = Annotated[int, Field(ge=0, le=9007199254740991)]
type MinorUnits = Annotated[int, Field(ge=-9007199254740991, le=9007199254740991)]
type Currency = Annotated[str, Field(pattern=r"^[A-Z]{3}$")]
type Grade = Annotated[str, BeforeValidator(_trimmed(20))]
type Name = Annotated[str, BeforeValidator(_trimmed(120))]
type Label = Annotated[str, BeforeValidator(_trimmed(40))]
type Reference = Annotated[str, BeforeValidator(_trimmed(100))]


class ProductIn(WriteInput):
    campus_id: RecordId | None
    name: Name
    category: Category
    grade_levels: Annotated[list[Grade], Field(max_length=20)]
    active: bool

    @model_validator(mode="after")
    def rules(self) -> Self:
        if len(set(self.grade_levels)) != len(self.grade_levels):
            raise invalid_field("gradeLevels")
        return self


class ProductPatch(WriteInput):
    campus_id: RecordId | None = None
    name: Name | None = None
    category: Category | None = None
    grade_levels: Annotated[list[Grade], Field(max_length=20)] | None = None
    active: bool | None = None

    @model_validator(mode="after")
    def rules(self) -> Self:
        if not self.model_fields_set:
            raise invalid_field("body")
        for name in self.model_fields_set - {"campus_id"}:
            if getattr(self, name) is None:
                raise invalid_field(to_camel(name))
        if self.grade_levels is not None and len(set(self.grade_levels)) != len(self.grade_levels):
            raise invalid_field("gradeLevels")
        return self


class VariantIn(WriteInput):
    label: Label
    sku: Annotated[str, Field(pattern=r"^[A-Z0-9][A-Z0-9-]{0,31}$")]
    price: Price
    currency: Currency
    stock_item_id: RecordId | None
    stock_store_id: RecordId | None = None
    active: bool


class VariantPatch(WriteInput):
    stock_store_id: RecordId | None = None
    label: Label | None = None
    price: Price | None = None
    active: bool | None = None

    @model_validator(mode="after")
    def rules(self) -> Self:
        if not self.model_fields_set:
            raise invalid_field("body")
        for name in self.model_fields_set - {"stock_store_id"}:
            if getattr(self, name) is None:
                raise invalid_field(name)
        return self


class OrderLineIn(WriteInput):
    variant_id: RecordId
    quantity: Annotated[int, Field(ge=1, le=20)]


class OrderIn(WriteInput):
    campus_id: RecordId
    learner_id: RecordId | None
    lines: Annotated[list[OrderLineIn], Field(min_length=1, max_length=30)]
    payment: Payment
    provider_reference: Reference | None

    @model_validator(mode="after")
    def rules(self) -> Self:
        if (self.payment == "online") != (self.provider_reference is not None):
            raise invalid_field("providerReference")
        return self


class OrderStatusIn(WriteInput):
    status: Literal["ready", "collected", "cancelled"]


class SaleLineIn(WriteInput):
    variant_id: RecordId
    quantity: Annotated[int, Field(ge=-20, le=20)]
    unit_price: Price


class SaleIn(WriteInput):
    campus_id: RecordId
    kind: Kind
    returns_sale_id: RecordId | None
    lines: Annotated[list[SaleLineIn], Field(min_length=1, max_length=30)]
    total: MinorUnits
    currency: Currency
    payment: TillPayment
    wallet_id: RecordId | None
    at: UtcInstant
    client_id: ClientId
    device_id: RecordId

    @model_validator(mode="after")
    def rules(self) -> Self:
        if (self.payment == "wallet") != (self.wallet_id is not None):
            raise invalid_field("walletId")
        if (self.kind == "return") != (self.returns_sale_id is not None):
            raise invalid_field("returnsSaleId")
        if any(line.quantity * (-1 if self.kind == "return" else 1) <= 0 for line in self.lines):
            raise invalid_field("lines")
        if self.total != sum(line.quantity * line.unit_price for line in self.lines):
            raise invalid_field("total")
        return self


class RestockLine(WriteInput):
    variant_id: RecordId
    suggested_quantity: Annotated[int, Field(ge=1, le=5000)]


class DecisionIn(WriteInput):
    decision: Literal["accepted", "edited", "rejected"]
    lines: Annotated[list[RestockLine], Field(min_length=1, max_length=40)] | None = None

    @model_validator(mode="after")
    def rules(self) -> Self:
        if (self.decision == "edited") != ("lines" in self.model_fields_set) or (
            "lines" in self.model_fields_set and self.lines is None
        ):
            raise invalid_field("lines")
        return self


class RowOut(Contract):
    id: str
    tenant_id: str


class ProductOut(RowOut):
    campus_id: str | None
    name: str
    category: Category
    grade_levels: list[str]
    active: bool
    created_at: datetime
    updated_at: datetime


class VariantOut(RowOut):
    product_id: str
    label: str
    sku: str
    price: int
    currency: str
    stock_item_id: str | None
    stock_store_id: str | None
    active: bool


class LineOut(Contract):
    variant_id: str
    quantity: int
    unit_price: int


class OrderOut(RowOut):
    campus_id: str
    learner_id: str | None
    placed_by_person_id: str
    lines: list[LineOut]
    total: int
    currency: str
    status: Status
    payment: Payment
    wallet_entry_id: str | None
    provider_reference: str | None
    collected_at: datetime | None
    created_at: datetime
    updated_at: datetime


class SaleOut(RowOut):
    campus_id: str
    kind: Kind
    returns_sale_id: str | None
    lines: list[LineOut]
    total: int
    currency: str
    payment: TillPayment
    wallet_entry_id: str | None
    at: datetime
    client_id: UUID
    device_id: str | None
    recorded_by_staff_profile_id: str


class RestockOut(RowOut):
    campus_id: str
    ai_generated: Literal[True]
    lines: list[RestockLine]
    reasons: list[str]
    decision: Decision
    decided_by_staff_profile_id: str | None
    decided_at: datetime | None
    created_at: datetime

    @classmethod
    def model_validate(cls, obj: Any, **kwargs: Any) -> Self:
        # The AI marker is derived from the stored suggestion, but required on the wire.
        if isinstance(obj, RestockSuggestion):
            obj = {
                field.alias or name: True if name == "ai_generated" else getattr(obj, name)
                for name, field in cls.model_fields.items()
            }
        return super().model_validate(obj, **kwargs)
