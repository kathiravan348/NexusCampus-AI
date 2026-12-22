"""M54 canteen mappings."""

from datetime import date, datetime
from uuid import UUID

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, mapped_column

from nexus.core.models import Base

_UTF16_LENGTH = r"(length(name) + regexp_count(name, U&'[\+010000-\+10FFFF]'))"
_WHITESPACE = (
    r"U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005"
    r"\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF'"
)


def _label(limit: int) -> str:
    return f"{_UTF16_LENGTH} BETWEEN 1 AND {limit} AND name = btrim(name, {_WHITESPACE})"


class MenuItem(Base):
    __tablename__ = "menu_items"
    __table_args__ = (
        sa.UniqueConstraint("id", "tenant_id", name="uq_menu_items_ref_tenant"),
        sa.CheckConstraint(_label(120), name="rule_1"),
        sa.CheckConstraint("category IN ('main','side','snack','drink','dessert')", name="rule_2"),
        sa.CheckConstraint("price BETWEEN 0 AND 9007199254740991", name="rule_3"),
        sa.CheckConstraint("currency ~ '^[A-Z]{3}$'", name="rule_4"),
        sa.CheckConstraint(
            "cardinality(allergen_tags) BETWEEN 0 AND 14 AND allergen_tags <@ ARRAY['gluten',"
            "'crustaceans','eggs','fish','peanuts','soy','milk','tree_nuts','celery','mustard','sesame',"
            "'sulphites','lupin','molluscs'] AND m54_unique_tags(allergen_tags)",
            name="rule_5",
        ),
        sa.CheckConstraint(
            "cardinality(diet_tags) BETWEEN 0 AND 6 AND diet_tags <@ ARRAY['vegetarian','vegan','halal',"
            "'kosher','jain','no_onion_garlic'] AND m54_unique_tags(diet_tags)",
            name="rule_6",
        ),
        sa.CheckConstraint("updated_at >= created_at", name="rule_7"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"), index=True)
    name: Mapped[str] = mapped_column(sa.Text())
    category: Mapped[str] = mapped_column(sa.Text())
    price: Mapped[int] = mapped_column(sa.BigInteger())
    currency: Mapped[str] = mapped_column(sa.Text())
    allergen_tags: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))
    diet_tags: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))
    active: Mapped[bool] = mapped_column(sa.Boolean())
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class DailyMenu(Base):
    __tablename__ = "daily_menus"
    __table_args__ = (
        sa.ForeignKeyConstraint(["campus_id", "tenant_id"], ["campuses.id", "campuses.tenant_id"]),
        sa.UniqueConstraint("id", "tenant_id", name="uq_daily_menus_ref_tenant"),
        sa.CheckConstraint("service IN ('breakfast','lunch','snack','dinner')", name="rule_1"),
        sa.Index("ix_daily_menus_tenant_date", "tenant_id", "date"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"), index=True)
    campus_id: Mapped[str] = mapped_column(sa.String(128))
    date: Mapped[date] = mapped_column(sa.Date())
    service: Mapped[str] = mapped_column(sa.Text())
    published_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))


class DailyMenuItem(Base):
    __tablename__ = "daily_menu_items"
    __table_args__ = (
        sa.ForeignKeyConstraint(["daily_menu_id", "tenant_id"], ["daily_menus.id", "daily_menus.tenant_id"]),
        sa.ForeignKeyConstraint(["item_id", "tenant_id"], ["menu_items.id", "menu_items.tenant_id"]),
        sa.UniqueConstraint("tenant_id", "daily_menu_id", "item_id", name="uq_daily_menu_items_daily_menu_id_item_id"),
        sa.CheckConstraint("position BETWEEN 0 AND 39", name="rule_1"),
    )

    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"), index=True)
    daily_menu_id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    position: Mapped[int] = mapped_column(sa.Integer(), primary_key=True)
    item_id: Mapped[str] = mapped_column(sa.String(128))


class MealPlan(Base):
    __tablename__ = "meal_plans"
    __table_args__ = (
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.UniqueConstraint("id", "tenant_id", name="uq_meal_plans_ref_tenant"),
        sa.CheckConstraint(_label(80), name="rule_1"),
        sa.CheckConstraint(
            "cardinality(services) BETWEEN 1 AND 4 AND services <@ ARRAY['breakfast','lunch','snack',"
            "'dinner'] AND m54_unique_tags(services)",
            name="rule_2",
        ),
        sa.CheckConstraint("ends_on >= starts_on", name="rule_3"),
        sa.CheckConstraint("price BETWEEN 0 AND 9007199254740991", name="rule_4"),
        sa.CheckConstraint("currency ~ '^[A-Z]{3}$'", name="rule_5"),
        sa.CheckConstraint("status IN ('active','paused','ended')", name="rule_6"),
        sa.Index("ix_meal_plans_tenant_learner_id", "tenant_id", "learner_id"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"), index=True)
    learner_id: Mapped[str] = mapped_column(sa.String(128))
    name: Mapped[str] = mapped_column(sa.Text())
    services: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))
    starts_on: Mapped[date] = mapped_column(sa.Date())
    ends_on: Mapped[date] = mapped_column(sa.Date())
    price: Mapped[int] = mapped_column(sa.BigInteger())
    currency: Mapped[str] = mapped_column(sa.Text())
    status: Mapped[str] = mapped_column(sa.Text())


class PreOrder(Base):
    __tablename__ = "pre_orders"
    __table_args__ = (
        sa.ForeignKeyConstraint(["learner_id", "tenant_id"], ["learners.id", "learners.tenant_id"]),
        sa.ForeignKeyConstraint(["daily_menu_id", "tenant_id"], ["daily_menus.id", "daily_menus.tenant_id"]),
        sa.UniqueConstraint("id", "tenant_id", name="uq_pre_orders_ref_tenant"),
        sa.CheckConstraint("status IN ('placed','collected','cancelled','refused_allergy')", name="rule_1"),
        sa.CheckConstraint("updated_at >= created_at", name="rule_2"),
        sa.Index("ix_pre_orders_tenant_learner_id", "tenant_id", "learner_id"),
        sa.Index("ix_pre_orders_tenant_daily_menu_id", "tenant_id", "daily_menu_id"),
        sa.Index("ix_pre_orders_tenant_created_at", "tenant_id", "created_at"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"), index=True)
    learner_id: Mapped[str] = mapped_column(sa.String(128))
    daily_menu_id: Mapped[str] = mapped_column(sa.String(128))
    status: Mapped[str] = mapped_column(sa.Text())
    placed_by_person_id: Mapped[str] = mapped_column(sa.String(128))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class PreOrderItem(Base):
    __tablename__ = "pre_order_items"
    __table_args__ = (
        sa.ForeignKeyConstraint(["pre_order_id", "tenant_id"], ["pre_orders.id", "pre_orders.tenant_id"]),
        sa.ForeignKeyConstraint(["item_id", "tenant_id"], ["menu_items.id", "menu_items.tenant_id"]),
        sa.CheckConstraint("position BETWEEN 0 AND 9", name="rule_1"),
    )

    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"), index=True)
    pre_order_id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    position: Mapped[int] = mapped_column(sa.Integer(), primary_key=True)
    item_id: Mapped[str] = mapped_column(sa.String(128))


class PosSale(Base):
    __tablename__ = "pos_sales"
    __table_args__ = (
        sa.ForeignKeyConstraint(["campus_id", "tenant_id"], ["campuses.id", "campuses.tenant_id"]),
        sa.ForeignKeyConstraint(["buyer_ref_id", "tenant_id"], ["role_profiles.id", "role_profiles.tenant_id"]),
        sa.ForeignKeyConstraint(["wallet_entry_id", "tenant_id"], ["wallet_entries.id", "wallet_entries.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["override_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
        ),
        sa.ForeignKeyConstraint(
            ["recorded_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_pos_sales_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "client_id", name="uq_pos_sales_client_id"),
        sa.UniqueConstraint("tenant_id", "wallet_entry_id", name="uq_pos_sales_wallet_entry_id"),
        sa.CheckConstraint("buyer_kind IN ('learner','staff','guest')", name="rule_1"),
        sa.CheckConstraint("(buyer_kind = 'guest') = (buyer_ref_id IS NULL)", name="rule_2"),
        sa.CheckConstraint("total BETWEEN 0 AND 9007199254740991", name="rule_3"),
        sa.CheckConstraint("currency ~ '^[A-Z]{3}$'", name="rule_4"),
        sa.CheckConstraint("payment IN ('wallet','cash','meal_plan')", name="rule_5"),
        sa.CheckConstraint("(payment = 'wallet') = (wallet_entry_id IS NOT NULL)", name="rule_6"),
        sa.CheckConstraint("(override_reason IS NULL) = (override_by_staff_profile_id IS NULL)", name="rule_7"),
        sa.CheckConstraint("m87_valid_ciphertext(override_reason)", name="rule_8"),
        sa.Index("ix_pos_sales_tenant_at", "tenant_id", "at"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"), index=True)
    campus_id: Mapped[str] = mapped_column(sa.String(128))
    buyer_kind: Mapped[str] = mapped_column(sa.Text())
    buyer_ref_id: Mapped[str | None] = mapped_column(sa.String(128))
    total: Mapped[int] = mapped_column(sa.BigInteger())
    currency: Mapped[str] = mapped_column(sa.Text())
    payment: Mapped[str] = mapped_column(sa.Text())
    wallet_entry_id: Mapped[str | None] = mapped_column(sa.String(128))
    override_reason: Mapped[str | None] = mapped_column(sa.Text())
    override_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(128))
    at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
    client_id: Mapped[UUID] = mapped_column(sa.UUID(as_uuid=True))
    device_id: Mapped[str | None] = mapped_column(sa.String(128))
    recorded_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(128))


class PosSaleLine(Base):
    __tablename__ = "pos_sale_lines"
    __table_args__ = (
        sa.ForeignKeyConstraint(["pos_sale_id", "tenant_id"], ["pos_sales.id", "pos_sales.tenant_id"]),
        sa.ForeignKeyConstraint(["item_id", "tenant_id"], ["menu_items.id", "menu_items.tenant_id"]),
        sa.CheckConstraint("position BETWEEN 0 AND 19", name="rule_1"),
        sa.CheckConstraint("quantity BETWEEN 1 AND 20", name="rule_2"),
        sa.CheckConstraint("unit_price BETWEEN 0 AND 9007199254740991", name="rule_3"),
    )

    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"), index=True)
    pos_sale_id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    position: Mapped[int] = mapped_column(sa.Integer(), primary_key=True)
    item_id: Mapped[str] = mapped_column(sa.String(128))
    quantity: Mapped[int] = mapped_column(sa.Integer())
    unit_price: Mapped[int] = mapped_column(sa.BigInteger())


class PosSaleRefund(Base):
    __tablename__ = "pos_sale_refunds"
    __table_args__ = (
        sa.ForeignKeyConstraint(["pos_sale_id", "tenant_id"], ["pos_sales.id", "pos_sales.tenant_id"]),
        sa.ForeignKeyConstraint(["wallet_entry_id", "tenant_id"], ["wallet_entries.id", "wallet_entries.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["recorded_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_pos_sale_refunds_ref_tenant"),
        sa.UniqueConstraint("tenant_id", "wallet_entry_id", name="uq_pos_sale_refunds_wallet_entry_id"),
        sa.CheckConstraint("kind IN ('refund','void')", name="rule_1"),
        sa.CheckConstraint("total BETWEEN 0 AND 9007199254740991", name="rule_2"),
        sa.CheckConstraint("currency ~ '^[A-Z]{3}$'", name="rule_3"),
        sa.CheckConstraint("reason IN ('wrong_item','quality','duplicate','other')", name="rule_4"),
        sa.Index("ix_pos_sale_refunds_tenant_sale", "tenant_id", "pos_sale_id"),
        sa.Index("ix_pos_sale_refunds_tenant_at", "tenant_id", "at"),
        sa.Index(
            "uq_pos_sale_refunds_void",
            "tenant_id",
            "pos_sale_id",
            unique=True,
            postgresql_where=sa.text("kind = 'void'"),
        ),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"), index=True)
    pos_sale_id: Mapped[str] = mapped_column(sa.String(128))
    kind: Mapped[str] = mapped_column(sa.Text())
    total: Mapped[int] = mapped_column(sa.BigInteger())
    currency: Mapped[str] = mapped_column(sa.Text())
    reason: Mapped[str] = mapped_column(sa.Text())
    wallet_entry_id: Mapped[str | None] = mapped_column(sa.String(128))
    recorded_by_staff_profile_id: Mapped[str] = mapped_column(sa.String(128))
    at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))


class PosSaleRefundLine(Base):
    __tablename__ = "pos_sale_refund_lines"
    __table_args__ = (
        sa.ForeignKeyConstraint(["refund_id", "tenant_id"], ["pos_sale_refunds.id", "pos_sale_refunds.tenant_id"]),
        sa.ForeignKeyConstraint(["item_id", "tenant_id"], ["menu_items.id", "menu_items.tenant_id"]),
        sa.CheckConstraint("position BETWEEN 0 AND 19", name="rule_1"),
        sa.CheckConstraint("quantity BETWEEN 1 AND 20", name="rule_2"),
        sa.CheckConstraint("unit_price BETWEEN 0 AND 9007199254740991", name="rule_3"),
    )

    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"), index=True)
    refund_id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    position: Mapped[int] = mapped_column(sa.Integer(), primary_key=True)
    item_id: Mapped[str] = mapped_column(sa.String(128))
    quantity: Mapped[int] = mapped_column(sa.Integer())
    unit_price: Mapped[int] = mapped_column(sa.BigInteger())


class DemandForecast(Base):
    __tablename__ = "demand_forecasts"
    __table_args__ = (
        sa.ForeignKeyConstraint(["daily_menu_id", "tenant_id"], ["daily_menus.id", "daily_menus.tenant_id"]),
        sa.ForeignKeyConstraint(
            ["decided_by_staff_profile_id", "tenant_id"],
            ["role_profiles.id", "role_profiles.tenant_id"],
        ),
        sa.UniqueConstraint("id", "tenant_id", name="uq_demand_forecasts_ref_tenant"),
        sa.CheckConstraint("jsonb_typeof(lines) = 'array'", name="rule_1"),
        sa.CheckConstraint("expected_waste_portions BETWEEN 0 AND 9007199254740991", name="rule_2"),
        sa.CheckConstraint("cardinality(reasons) BETWEEN 1 AND 5 AND m54_valid_reasons(reasons)", name="rule_3"),
        sa.CheckConstraint("decision IN ('pending','accepted','edited','rejected')", name="rule_4"),
        sa.CheckConstraint("(decision = 'pending') = (decided_at IS NULL)", name="rule_5"),
        sa.CheckConstraint("(decision = 'pending') = (decided_by_staff_profile_id IS NULL)", name="rule_6"),
        sa.CheckConstraint("decided_at >= created_at", name="rule_7"),
        sa.Index("ix_demand_forecasts_tenant_daily_menu_id", "tenant_id", "daily_menu_id"),
        sa.Index("ix_demand_forecasts_tenant_created_at", "tenant_id", "created_at"),
    )

    id: Mapped[str] = mapped_column(sa.String(128), primary_key=True)
    tenant_id: Mapped[str] = mapped_column(sa.String(128), sa.ForeignKey("tenants.id"), index=True)
    daily_menu_id: Mapped[str] = mapped_column(sa.String(128))
    lines: Mapped[list[dict[str, str | int]]] = mapped_column(JSONB())
    expected_waste_portions: Mapped[int] = mapped_column(sa.BigInteger())
    reasons: Mapped[list[str]] = mapped_column(ARRAY(sa.Text()))
    decision: Mapped[str] = mapped_column(sa.Text())
    decided_by_staff_profile_id: Mapped[str | None] = mapped_column(sa.String(128))
    decided_at: Mapped[datetime | None] = mapped_column(sa.DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(sa.DateTime(timezone=True))
