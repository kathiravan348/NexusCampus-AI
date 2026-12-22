"""M55 shop mappings."""

from datetime import datetime
from uuid import UUID

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import Base

_WHITESPACE = (
    r"U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005"
    r"\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'"
)


def _label(column: str, limit: int) -> str:
    length = rf"(length({column}) + regexp_count({column}, U&'[\+010000-\+10FFFF]'))"
    return f"{length} BETWEEN 1 AND {limit} AND {column} = btrim({column}, {_WHITESPACE})"


class ShopProduct(Base):
    __tablename__ = "shop_products"
    __table_args__ = (
        sa.UniqueConstraint("id", "tenant_id", name="uq_shop_products_ref_tenant"),
        sa.ForeignKeyConstraint(["campus_id", "tenant_id"], ["campuses.id", "campuses.tenant_id"]),
        sa.CheckConstraint(_label("name", 120), name="rule_1"),
        sa.CheckConstraint("category IN ('uniform','books','stationery','kit','sports','other')", name="rule_2"),
        sa.CheckConstraint(
            "cardinality(grade_levels) <= 20 AND m55_valid_texts(grade_levels,20) AND m55_unique_texts(grade_levels)",
            name="rule_3",
        ),
        sa.CheckConstraint("updated_at >= created_at", name="rule_4"),
        sa.Index("ix_shop_products_tenant_name", "tenant_id", "name"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"), index=True)
    campus_id: Mapped[str | None] = mapped_column(sa.String(128))
    name: Mapped[str] = mapped_column(sa.Text())
    category: Mapped[str] = mapped_column(sa.Text())
    grade_levels: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))
    active: Mapped[bool] = mapped_column(sa.Boolean())
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class ShopVariant(Base):
    __tablename__ = "shop_variants"
    __table_args__ = (
        sa.UniqueConstraint("id", "tenant_id", name="uq_shop_variants_ref_tenant"),
        sa.ForeignKeyConstraint(["product_id", "tenant_id"], ["shop_products.id", "shop_products.tenant_id"]),
        sa.ForeignKeyConstraint(["stock_item_id", "tenant_id"], ["stock_items.id", "stock_items.tenant_id"]),
        sa.ForeignKeyConstraint(["stock_store_id", "tenant_id"], ["inventory_stores.id", "inventory_stores.tenant_id"]),
        sa.CheckConstraint("stock_store_id IS NULL OR stock_item_id IS NOT NULL", name="stock_store_requires_item"),
        sa.UniqueConstraint("tenant_id", "sku", name="uq_shop_variants_sku"),
        sa.CheckConstraint(_label("label", 40), name="rule_1"),
        sa.CheckConstraint("sku COLLATE \"C\" ~ '^[A-Z0-9][A-Z0-9-]{0,31}$'", name="rule_2"),
        sa.CheckConstraint("price BETWEEN 0 AND 9007199254740991", name="rule_3"),
        sa.CheckConstraint("currency ~ '^[A-Z]{3}$'", name="rule_4"),
        sa.Index("ix_shop_variants_tenant_product_id", "tenant_id", "product_id"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"), index=True)
    product_id: Mapped[str] = mapped_column(sa.String(128))
    label: Mapped[str] = mapped_column(sa.Text())
    sku: Mapped[str] = mapped_column(sa.Text())
    price: Mapped[int] = mapped_column(sa.BigInteger())
    currency: Mapped[str] = mapped_column(sa.Text())
    stock_item_id: Mapped[str | None] = mapped_column(sa.String(128))
    stock_store_id: Mapped[str | None] = mapped_column(sa.String(128))
    active: Mapped[bool] = mapped_column(sa.Boolean())


class ShopOrder(Base):
    __tablename__ = "shop_orders"
    __table_args__ = (
        sa.UniqueConstraint("id", "tenant_id", name="uq_shop_orders_ref_tenant"),
        sa.ForeignKeyConstraint(["campus_id", "tenant_id"], ["campuses.id", "campuses.tenant_id"]),
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.ForeignKeyConstraint(["wallet_entry_id", "tenant_id"], ["wallet_entries.id", "wallet_entries.tenant_id"]),
        sa.UniqueConstraint("tenant_id", "wallet_entry_id", name="uq_shop_orders_wallet_entry_id"),
        sa.CheckConstraint("total BETWEEN 0 AND 9007199254740991", name="rule_1"),
        sa.CheckConstraint("currency ~ '^[A-Z]{3}$'", name="rule_2"),
        sa.CheckConstraint("status IN ('placed','paid','ready','collected','cancelled')", name="rule_3"),
        sa.CheckConstraint("payment IN ('wallet','online','cash_on_collection')", name="rule_4"),
        sa.CheckConstraint(
            "(payment = 'wallet' AND status IN ('paid','ready','collected')) = (wallet_entry_id IS NOT NULL)",
            name="rule_5",
        ),
        sa.CheckConstraint(
            "(payment = 'online' AND status IN ('paid','ready','collected')) = (provider_reference IS NOT NULL)",
            name="rule_6",
        ),
        sa.CheckConstraint(_label("provider_reference", 100), name="rule_7"),
        sa.CheckConstraint("(status = 'collected') = (collected_at IS NOT NULL)", name="rule_8"),
        sa.CheckConstraint("updated_at >= created_at", name="rule_9"),
        sa.Index("ix_shop_orders_tenant_learner_id", "tenant_id", "learner_id"),
        sa.Index("ix_shop_orders_tenant_created_at", "tenant_id", "created_at"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"), index=True)
    campus_id: Mapped[str] = mapped_column(sa.String(128))
    learner_id: Mapped[str | None] = mapped_column(sa.String(128))
    placed_by_person_id: Mapped[str] = mapped_column(sa.String(128))
    total: Mapped[int] = mapped_column(sa.BigInteger())
    currency: Mapped[str] = mapped_column(sa.Text())
    status: Mapped[str] = mapped_column(sa.Text())
    payment: Mapped[str] = mapped_column(sa.Text())
    wallet_entry_id: Mapped[str | None] = mapped_column(sa.String(128))
    provider_reference: Mapped[str | None] = mapped_column(sa.Text())
    collected_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class ShopOrderLine(Base):
    __tablename__ = "shop_order_lines"
    __table_args__ = (
        sa.ForeignKeyConstraint(["order_id", "tenant_id"], ["shop_orders.id", "shop_orders.tenant_id"]),
        sa.ForeignKeyConstraint(["variant_id", "tenant_id"], ["shop_variants.id", "shop_variants.tenant_id"]),
        sa.CheckConstraint("position BETWEEN 0 AND 29", name="rule_1"),
        sa.CheckConstraint("quantity BETWEEN 1 AND 20", name="rule_2"),
        sa.CheckConstraint("unit_price BETWEEN 0 AND 9007199254740991", name="rule_3"),
    )

    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"), index=True)
    order_id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    position: Mapped[int] = mapped_column(sa.Integer(), primary_key=True)
    variant_id: Mapped[str] = mapped_column(sa.String(128))
    quantity: Mapped[int] = mapped_column(sa.Integer())
    unit_price: Mapped[int] = mapped_column(sa.BigInteger())


class ShopSale(Base):
    __tablename__ = "shop_sales"
    __table_args__ = (
        sa.UniqueConstraint("id", "tenant_id", name="uq_shop_sales_ref_tenant"),
        sa.ForeignKeyConstraint(["campus_id", "tenant_id"], ["campuses.id", "campuses.tenant_id"]),
        sa.ForeignKeyConstraint(["returns_sale_id", "tenant_id"], ["shop_sales.id", "shop_sales.tenant_id"]),
        sa.ForeignKeyConstraint(["wallet_entry_id", "tenant_id"], ["wallet_entries.id", "wallet_entries.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["recorded_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
        ),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_shop_sales_client_id"),
        sa.UniqueConstraint("tenant_id", "wallet_entry_id", name="uq_shop_sales_wallet_entry_id"),
        sa.CheckConstraint("kind IN ('sale','return')", name="rule_1"),
        sa.CheckConstraint("(kind = 'return') = (returns_sale_id IS NOT NULL)", name="rule_2"),
        sa.CheckConstraint("returns_sale_id <> id", name="rule_3"),
        sa.CheckConstraint(
            "(kind = 'sale' AND total BETWEEN 0 AND 9007199254740991) OR (kind = 'return' AND total BETWEEN "
            "-9007199254740991 AND 0)",
            name="rule_4",
        ),
        sa.CheckConstraint("currency ~ '^[A-Z]{3}$'", name="rule_5"),
        sa.CheckConstraint("payment IN ('wallet','cash')", name="rule_6"),
        sa.CheckConstraint("(payment = 'wallet') = (wallet_entry_id IS NOT NULL)", name="rule_7"),
        sa.Index("ix_shop_sales_tenant_at", "tenant_id", "at"),
        sa.Index("ix_shop_sales_tenant_returns_sale_id", "tenant_id", "returns_sale_id"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"), index=True)
    campus_id: Mapped[str] = mapped_column(sa.String(128))
    kind: Mapped[str] = mapped_column(sa.Text())
    returns_sale_id: Mapped[str | None] = mapped_column(sa.String(128))
    total: Mapped[int] = mapped_column(sa.BigInteger())
    currency: Mapped[str] = mapped_column(sa.Text())
    payment: Mapped[str] = mapped_column(sa.Text())
    wallet_entry_id: Mapped[str | None] = mapped_column(sa.String(128))
    at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    client_id: Mapped[UUID] = mapped_column(sa.UUID(as_uuid=True))
    device_id: Mapped[str | None] = mapped_column(sa.String(128))
    recorded_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(128))


class ShopSaleLine(Base):
    __tablename__ = "shop_sale_lines"
    __table_args__ = (
        sa.ForeignKeyConstraint(["sale_id", "tenant_id"], ["shop_sales.id", "shop_sales.tenant_id"]),
        sa.ForeignKeyConstraint(["variant_id", "tenant_id"], ["shop_variants.id", "shop_variants.tenant_id"]),
        sa.CheckConstraint("position BETWEEN 0 AND 29", name="rule_1"),
        sa.CheckConstraint("quantity BETWEEN -20 AND 20 AND quantity <> 0", name="rule_2"),
        sa.CheckConstraint("unit_price BETWEEN 0 AND 9007199254740991", name="rule_3"),
    )

    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"), index=True)
    sale_id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    position: Mapped[int] = mapped_column(sa.Integer(), primary_key=True)
    variant_id: Mapped[str] = mapped_column(sa.String(128))
    quantity: Mapped[int] = mapped_column(sa.Integer())
    unit_price: Mapped[int] = mapped_column(sa.BigInteger())


class RestockSuggestion(Base):
    __tablename__ = "restock_suggestions"
    __table_args__ = (
        sa.UniqueConstraint("id", "tenant_id", name="uq_restock_suggestions_ref_tenant"),
        sa.ForeignKeyConstraint(["campus_id", "tenant_id"], ["campuses.id", "campuses.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["decided_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
        ),
        sa.CheckConstraint("jsonb_typeof(lines) = 'array'", name="rule_1"),
        sa.CheckConstraint("cardinality(reasons) BETWEEN 1 AND 5 AND m55_valid_texts(reasons,300)", name="rule_2"),
        sa.CheckConstraint("decision IN ('pending','accepted','edited','rejected')", name="rule_3"),
        sa.CheckConstraint("(decision = 'pending') = (decided_at IS NULL)", name="rule_4"),
        sa.CheckConstraint("(decision = 'pending') = (decided_by_staff_profile_id IS NULL)", name="rule_5"),
        sa.CheckConstraint("decided_at >= created_at", name="rule_6"),
        sa.Index("ix_restock_suggestions_tenant_created_at", "tenant_id", "created_at"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"), index=True)
    campus_id: Mapped[str] = mapped_column(sa.String(128))
    lines: Mapped[list[dict[str, object]]] = mapped_column(JSONB())
    reasons: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))
    decision: Mapped[str] = mapped_column(sa.Text())
    decided_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(128))
    decided_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
