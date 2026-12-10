"""Response shapes for the frozen M57 inventory contract."""

from datetime import date, datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import Field, StringConstraints

from nexus.core.schemas import Contract
from nexus.modules.m57.models import SAFE_INT

Id = Annotated[str, StringConstraints(min_length=1, max_length=128)]
Name = Annotated[str, StringConstraints(min_length=1, max_length=200, strip_whitespace=True)]
Currency = Annotated[str, StringConstraints(pattern=r"^[A-Z]{3}$")]
NonNegativeInt = Annotated[int, Field(ge=0, le=SAFE_INT)]


class InventoryRecordOut(Contract):
    id: Id
    tenant_id: Id
    created_at: datetime


class InventoryStoreOut(InventoryRecordOut):
    institution_id: Id
    name: Name
    code: Annotated[str, StringConstraints(pattern=r"^[A-Z0-9-]{2,20}$")]
    custodian_staff_profile_id: Id | None
    active: bool
    updated_at: datetime


class StockItemOut(InventoryRecordOut):
    sku: Annotated[str, StringConstraints(pattern=r"^[A-Z0-9-]{2,40}$")]
    name: Name
    unit: Literal["each", "box", "pack", "kg", "litre", "metre", "ream"]
    reorder_level: NonNegativeInt
    reorder_quantity: NonNegativeInt
    unit_cost: NonNegativeInt
    currency: Currency
    active: bool
    updated_at: datetime


class StockMovementOut(InventoryRecordOut):
    client_id: UUID
    store_id: Id
    stock_item_id: Id
    kind: Literal["receipt", "issue", "transfer_out", "transfer_in", "adjustment", "count_correction"]
    quantity: int = Field(ge=-SAFE_INT, le=SAFE_INT)
    counterpart_store_id: Id | None
    issued_to_staff_profile_id: Id | None
    reason: Annotated[str, StringConstraints(min_length=1, max_length=300, strip_whitespace=True)] | None
    recorded_by_staff_profile_id: Id
    occurred_at: datetime


class StockLevelOut(Contract):
    tenant_id: Id
    store_id: Id
    stock_item_id: Id
    on_hand: NonNegativeInt
    below_reorder: bool


class AssetOut(InventoryRecordOut):
    institution_id: Id
    tag: Annotated[str, StringConstraints(pattern=r"^[A-Z0-9-]{3,30}$")]
    name: Name
    category: Literal["furniture", "it", "lab", "vehicle", "sports", "building", "other"]
    location_text: Name | None
    custodian_staff_profile_id: Id | None
    purchased_on: date
    purchase_cost: int = Field(ge=1, le=SAFE_INT)
    currency: Currency
    depreciation_method: Literal["straight_line", "none"]
    useful_life_months: Annotated[int, Field(ge=1, le=600)] | None
    residual_value: NonNegativeInt
    status: Literal["in_use", "in_store", "under_repair", "disposed", "lost"]
    disposed_on: date | None
    photo_file_id: Id | None
    updated_at: datetime


class AssetDepreciationOut(Contract):
    tenant_id: Id
    asset_id: Id
    as_of: date
    purchase_cost: int = Field(ge=1, le=SAFE_INT)
    residual_value: NonNegativeInt
    accumulated: NonNegativeInt
    book_value: NonNegativeInt
    currency: Currency
