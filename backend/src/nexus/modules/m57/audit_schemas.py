"""Response shapes for the frozen M57 counts, audit and reorder contracts."""

from datetime import date, datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import Field, StringConstraints

from nexus.core.schemas import Contract
from nexus.modules.m57.models import SAFE_INT
from nexus.modules.m57.schemas import Id, InventoryRecordOut, NonNegativeInt

Note = Annotated[str, StringConstraints(min_length=1, max_length=300)]
Location = Annotated[str, StringConstraints(min_length=1, max_length=200)]
ReorderQuantity = Annotated[int, Field(ge=1, le=100_000)]


class StockCountOut(InventoryRecordOut):
    store_id: Id
    status: Literal["planned", "counting", "submitted", "approved", "cancelled"]
    scheduled_on: date
    started_at: datetime | None
    submitted_by_staff_profile_id: Id | None
    submitted_at: datetime | None
    approved_by_staff_profile_id: Id | None
    approved_at: datetime | None
    updated_at: datetime


class StockCountLineOut(InventoryRecordOut):
    client_id: UUID
    stock_count_id: Id
    stock_item_id: Id
    expected_quantity: NonNegativeInt
    counted_quantity: NonNegativeInt
    variance: Annotated[int, Field(ge=-SAFE_INT, le=SAFE_INT)]
    note: Note | None
    counted_by_staff_profile_id: Id
    counted_at: datetime


class AssetAuditOut(InventoryRecordOut):
    institution_id: Id
    status: Literal["open", "closed"]
    started_on: date
    closed_on: date | None
    updated_at: datetime


class AssetAuditLineOut(Contract):
    id: Id
    tenant_id: Id
    asset_audit_id: Id
    asset_id: Id
    result: Literal["found", "missing", "damaged", "moved"]
    found_location_text: Location | None
    note: Note | None
    photo_file_id: Id | None
    checked_by_staff_profile_id: Id
    checked_at: datetime


class StockReorderSuggestionOut(InventoryRecordOut):
    store_id: Id
    stock_item_id: Id
    ai_generated: Literal[True] = True
    suggested_quantity: ReorderQuantity
    reasons: Annotated[list[Note], Field(min_length=1, max_length=5)]
    decision: Literal["pending", "accepted", "edited", "rejected"]
    decided_quantity: ReorderQuantity | None
    decided_by_staff_profile_id: Id | None
    decided_at: datetime | None
