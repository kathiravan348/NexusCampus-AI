"""Tenant-owned M57 inventory and asset records."""

from datetime import date, datetime
from uuid import UUID

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    String,
    UniqueConstraint,
    Uuid,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import ID_LENGTH, Base
from nexus.modules.m47.models import StaffRow

SAFE_INT = 9_007_199_254_740_991
_CURRENCY = "currency COLLATE \"C\" ~ '^[A-Z]{3}$'"
_NAME = "name ~ '[^[:space:]]' AND name !~ '^[[:space:]]|[[:space:]]$'"
_TRANSFER = "kind IN ('transfer_in', 'transfer_out')"
_SIGNED = "kind IN ('adjustment', 'count_correction')"
_STRAIGHT_LINE = "depreciation_method = 'straight_line'"


class InventoryRow(StaffRow):
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=text("now()"))


def _ref(table: str, column: str) -> ForeignKeyConstraint:
    return ForeignKeyConstraint([column, "tenant_id"], [f"{table}.id", f"{table}.tenant_id"])


def _updated() -> CheckConstraint:
    return CheckConstraint("updated_at >= created_at", name="updated_at_valid")


class InventoryStore(InventoryRow, Base):
    __tablename__ = "inventory_stores"
    __table_args__ = (
        UniqueConstraint("id", "tenant_id", name="uq_inventory_stores_ref_tenant"),
        UniqueConstraint("tenant_id", "code", name="uq_inventory_stores_tenant_code"),
        _ref("institutions", "institution_id"),
        _ref("role_profiles", "custodian_staff_profile_id"),
        CheckConstraint("code COLLATE \"C\" ~ '^[A-Z0-9-]{2,20}$'", name="code_valid"),
        CheckConstraint(_NAME, name="name_valid"),
        _updated(),
    )

    institution_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    name: Mapped[str] = mapped_column(String(200))
    code: Mapped[str] = mapped_column(String(20))
    custodian_staff_profile_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    active: Mapped[bool] = mapped_column(Boolean)


class StockItem(InventoryRow, Base):
    __tablename__ = "stock_items"
    __table_args__ = (
        UniqueConstraint("id", "tenant_id", name="uq_stock_items_ref_tenant"),
        UniqueConstraint("tenant_id", "sku", name="uq_stock_items_tenant_sku"),
        CheckConstraint("sku COLLATE \"C\" ~ '^[A-Z0-9-]{2,40}$'", name="sku_valid"),
        CheckConstraint(_NAME, name="name_valid"),
        CheckConstraint("unit IN ('each', 'box', 'pack', 'kg', 'litre', 'metre', 'ream')", name="unit_valid"),
        CheckConstraint(f"reorder_level BETWEEN 0 AND {SAFE_INT}", name="reorder_level_valid"),
        CheckConstraint(f"reorder_quantity BETWEEN 0 AND {SAFE_INT}", name="reorder_quantity_valid"),
        CheckConstraint(f"unit_cost BETWEEN 0 AND {SAFE_INT}", name="unit_cost_valid"),
        CheckConstraint(_CURRENCY, name="currency_valid"),
        _updated(),
    )

    sku: Mapped[str] = mapped_column(String(40))
    name: Mapped[str] = mapped_column(String(200))
    unit: Mapped[str] = mapped_column(String(5))
    reorder_level: Mapped[int] = mapped_column(BigInteger)
    reorder_quantity: Mapped[int] = mapped_column(BigInteger)
    unit_cost: Mapped[int] = mapped_column(BigInteger)
    currency: Mapped[str] = mapped_column(String(3))
    active: Mapped[bool] = mapped_column(Boolean)


class StockMovement(StaffRow, Base):
    __tablename__ = "stock_movements"
    __table_args__ = (
        UniqueConstraint("tenant_id", "client_id", name="uq_stock_movements_tenant_client"),
        _ref("inventory_stores", "store_id"),
        _ref("inventory_stores", "counterpart_store_id"),
        _ref("stock_items", "stock_item_id"),
        _ref("role_profiles", "issued_to_staff_profile_id"),
        _ref("role_profiles", "recorded_by_staff_profile_id"),
        CheckConstraint(
            "kind IN ('receipt', 'issue', 'transfer_out', 'transfer_in', 'adjustment', 'count_correction')",
            name="kind_valid",
        ),
        CheckConstraint(
            f"quantity BETWEEN -{SAFE_INT} AND {SAFE_INT} AND quantity <> 0 AND ({_SIGNED} OR quantity > 0)",
            name="quantity_valid",
        ),
        CheckConstraint(
            f"({_TRANSFER}) = (counterpart_store_id IS NOT NULL) AND counterpart_store_id IS DISTINCT FROM store_id",
            name="counterpart_valid",
        ),
        CheckConstraint("issued_to_staff_profile_id IS NULL OR kind = 'issue'", name="recipient_valid"),
        CheckConstraint(
            f"(NOT ({_SIGNED}) OR reason IS NOT NULL) AND "
            "(reason IS NULL OR (reason ~ '[^[:space:]]' AND reason !~ '^[[:space:]]|[[:space:]]$'))",
            name="reason_valid",
        ),
        CheckConstraint("occurred_at <= created_at", name="occurred_at_valid"),
        Index("ix_stock_movements_store", "tenant_id", "store_id", "id"),
        Index("ix_stock_movements_item", "tenant_id", "stock_item_id", "id"),
    )

    client_id: Mapped[UUID] = mapped_column(Uuid)
    store_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    stock_item_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    kind: Mapped[str] = mapped_column(String(16))
    quantity: Mapped[int] = mapped_column(BigInteger)
    counterpart_store_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    issued_to_staff_profile_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    reason: Mapped[str | None] = mapped_column(String(300))
    recorded_by_staff_profile_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class StockLevel(Base):
    __tablename__ = "stock_levels"
    __table_args__ = (
        _ref("inventory_stores", "store_id"),
        _ref("stock_items", "stock_item_id"),
        CheckConstraint(f"on_hand BETWEEN 0 AND {SAFE_INT}", name="on_hand_valid"),
    )

    tenant_id: Mapped[str] = mapped_column(String(ID_LENGTH), ForeignKey("tenants.id"), primary_key=True)
    store_id: Mapped[str] = mapped_column(String(ID_LENGTH), primary_key=True)
    stock_item_id: Mapped[str] = mapped_column(String(ID_LENGTH), primary_key=True)
    on_hand: Mapped[int] = mapped_column(BigInteger)


class Asset(InventoryRow, Base):
    __tablename__ = "assets"
    __table_args__ = (
        UniqueConstraint("tenant_id", "tag", name="uq_assets_tenant_tag"),
        UniqueConstraint("id", "tenant_id", name="uq_assets_ref_tenant"),
        _ref("institutions", "institution_id"),
        _ref("role_profiles", "custodian_staff_profile_id"),
        CheckConstraint("tag COLLATE \"C\" ~ '^[A-Z0-9-]{3,30}$'", name="tag_valid"),
        CheckConstraint(_NAME, name="name_valid"),
        CheckConstraint(
            "category IN ('furniture', 'it', 'lab', 'vehicle', 'sports', 'building', 'other')", name="category_valid"
        ),
        CheckConstraint(
            "location_text IS NULL OR (location_text ~ '[^[:space:]]' "
            "AND location_text !~ '^[[:space:]]|[[:space:]]$')",
            name="location_valid",
        ),
        CheckConstraint(f"purchase_cost BETWEEN 1 AND {SAFE_INT}", name="purchase_cost_valid"),
        CheckConstraint(_CURRENCY, name="currency_valid"),
        CheckConstraint("depreciation_method IN ('straight_line', 'none')", name="method_valid"),
        CheckConstraint(
            f"({_STRAIGHT_LINE}) = (useful_life_months IS NOT NULL) "
            "AND (useful_life_months IS NULL OR useful_life_months BETWEEN 1 AND 600)",
            name="life_valid",
        ),
        CheckConstraint("residual_value BETWEEN 0 AND purchase_cost", name="residual_value_valid"),
        CheckConstraint("status IN ('in_use', 'in_store', 'under_repair', 'disposed', 'lost')", name="status_valid"),
        CheckConstraint(
            "(status = 'disposed') = (disposed_on IS NOT NULL) AND disposed_on >= purchased_on",
            name="disposed_on_valid",
        ),
        CheckConstraint("photo_file_id IS NULL OR length(photo_file_id) >= 1", name="photo_valid"),
        _updated(),
    )

    institution_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    tag: Mapped[str] = mapped_column(String(30))
    name: Mapped[str] = mapped_column(String(200))
    category: Mapped[str] = mapped_column(String(9))
    location_text: Mapped[str | None] = mapped_column(String(200))
    custodian_staff_profile_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    purchased_on: Mapped[date] = mapped_column(Date)
    purchase_cost: Mapped[int] = mapped_column(BigInteger)
    currency: Mapped[str] = mapped_column(String(3))
    depreciation_method: Mapped[str] = mapped_column(String(13))
    useful_life_months: Mapped[int | None] = mapped_column(Integer)
    residual_value: Mapped[int] = mapped_column(BigInteger)
    status: Mapped[str] = mapped_column(String(12))
    disposed_on: Mapped[date | None] = mapped_column(Date)
    photo_file_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
