"""Tenant store mappings for migration 0057_store."""

from datetime import datetime

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    String,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.orm import Mapped, mapped_column, relationship

from nexus.core.models import ID_LENGTH, Base, id_column

MAX_SAFE = 9007199254740991
EMAIL = (
    """COLLATE "C" ~ '^(?![.])(?!.*[.][.])[A-Za-z0-9_''+.-]*[A-Za-z0-9_+-]@"""
    "([A-Za-z0-9][A-Za-z0-9-]*[.])+[A-Za-z]{2,}$'"
)
CODE = "code ~ '^[A-Z0-9-]{4,32}$'"
CURRENCY = "currency ~ '^[A-Z]{3}$'"
PROVIDER = "provider ~ '^[a-z][a-z0-9_-]{1,31}$'"


def _fk(column: str, target: str) -> ForeignKeyConstraint:
    return ForeignKeyConstraint([column, "tenant_id"], [f"{target}.id", f"{target}.tenant_id"])


def _ref(table: str) -> UniqueConstraint:
    return UniqueConstraint("id", "tenant_id", name=f"uq_{table}_ref_tenant")


def _amount(column: str, minimum: int = 0) -> str:
    return f"{column} BETWEEN {minimum} AND {MAX_SAFE}"


def _trimmed(column: str, minimum: int) -> str:
    return f"{column} = btrim({column}) AND length({column}) >= {minimum}"


class TenantRow:
    tenant_id: Mapped[str] = mapped_column(String(ID_LENGTH), ForeignKey("tenants.id"), index=True)


class StoreRow(TenantRow):
    id: Mapped[str] = id_column(primary_key=True)


class ReplayRow(StoreRow):
    # Digests only. A coupon can switch repeatedly and all successful keys must remain replayable.
    request_keys: Mapped[list[str]] = mapped_column(ARRAY(String(64)), server_default="{}")


class StoreProduct(ReplayRow, Base):
    __tablename__ = "store_products"
    __table_args__ = (
        _ref("store_products"),
        _fk("institution_id", "institutions"),
        _fk("published_by_staff_profile_id", "role_profiles"),
        UniqueConstraint("tenant_id", "slug", name="uq_store_products_slug"),
        CheckConstraint("kind IN ('course', 'session_pack', 'bundle', 'subscription')", name="kind_valid"),
        CheckConstraint("slug ~ '^[a-z0-9-]{3,80}$'", name="slug_valid"),
        CheckConstraint(f"{_trimmed('title', 1)} AND description = btrim(description)", name="text_valid"),
        CheckConstraint("copy_source IN ('manual', 'ai_draft')", name="copy_source_valid"),
        CheckConstraint(f"{_amount('price')} AND {CURRENCY}", name="price_valid"),
        CheckConstraint("compare_at_price > price AND " + _amount("compare_at_price"), name="compare_at_valid"),
        CheckConstraint(
            "(kind = 'subscription') = (billing_interval IS NOT NULL) "
            "AND (kind = 'subscription') = (trial_days IS NOT NULL) "
            "AND billing_interval IN ('month', 'year') AND trial_days BETWEEN 0 AND 90",
            name="billing_valid",
        ),
        CheckConstraint("status IN ('draft', 'published', 'archived')", name="status_valid"),
        CheckConstraint(
            "status = 'archived' OR (status = 'published') = (published_by_staff_profile_id IS NOT NULL)",
            name="publisher_valid",
        ),
        CheckConstraint("updated_at >= created_at", name="timestamps_valid"),
    )
    institution_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    kind: Mapped[str] = mapped_column(String(12))
    slug: Mapped[str] = mapped_column(String(80))
    title: Mapped[str] = mapped_column(String(200))
    description: Mapped[str] = mapped_column(String(10000))
    copy_source: Mapped[str] = mapped_column(String(8))
    price: Mapped[int] = mapped_column(BigInteger)
    currency: Mapped[str] = mapped_column(String(3))
    compare_at_price: Mapped[int | None] = mapped_column(BigInteger)
    billing_interval: Mapped[str | None] = mapped_column(String(5))
    trial_days: Mapped[int | None] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(9))
    published_by_staff_profile_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    refs: Mapped[list["StoreProductRef"]] = relationship(lazy="selectin", order_by="StoreProductRef.position")

    @property
    def ref_ids(self) -> list[str]:
        return [ref.ref_id for ref in self.refs]


class StoreProductRef(TenantRow, Base):
    __tablename__ = "store_product_refs"
    __table_args__ = (
        _fk("product_id", "store_products"),
        UniqueConstraint("product_id", "tenant_id", "ref_id", name="uq_store_product_refs_ref"),
        CheckConstraint("position BETWEEN 1 AND 20", name="position_valid"),
        CheckConstraint("length(ref_id) > 0", name="ref_valid"),
        Index("ix_store_product_refs_lookup", "tenant_id", "ref_id"),
    )
    tenant_id: Mapped[str] = mapped_column(String(ID_LENGTH), ForeignKey("tenants.id"), primary_key=True, index=True)
    product_id: Mapped[str] = mapped_column(String(ID_LENGTH), primary_key=True)
    position: Mapped[int] = mapped_column(Integer, primary_key=True)
    ref_id: Mapped[str] = mapped_column(String(ID_LENGTH))


class Coupon(ReplayRow, Base):
    __tablename__ = "coupons"
    __table_args__ = (
        _ref("coupons"),
        CheckConstraint(CODE, name="code_valid"),
        CheckConstraint(
            "kind IN ('percent', 'amount') AND (kind = 'percent') = (percent_bps IS NOT NULL) "
            "AND percent_bps BETWEEN 1 AND 10000",
            name="percent_valid",
        ),
        CheckConstraint(
            "(kind = 'amount') = (amount IS NOT NULL) AND (kind = 'amount') = (currency IS NOT NULL) "
            f"AND {_amount('amount', 1)} AND {CURRENCY}",
            name="amount_valid",
        ),
        CheckConstraint("valid_until > valid_from", name="validity_valid"),
        CheckConstraint(
            f"redemptions BETWEEN 0 AND {MAX_SAFE} AND max_redemptions BETWEEN 1 AND {MAX_SAFE} "
            "AND redemptions <= max_redemptions",
            name="redemptions_valid",
        ),
    )
    code: Mapped[str] = mapped_column(String(32))
    kind: Mapped[str] = mapped_column(String(7))
    percent_bps: Mapped[int | None] = mapped_column(Integer)
    amount: Mapped[int | None] = mapped_column(BigInteger)
    currency: Mapped[str | None] = mapped_column(String(3))
    valid_from: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    valid_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    max_redemptions: Mapped[int | None] = mapped_column(BigInteger)
    redemptions: Mapped[int] = mapped_column(BigInteger)
    active: Mapped[bool] = mapped_column(Boolean)
    products: Mapped[list["CouponProduct"]] = relationship(lazy="selectin", order_by="CouponProduct.position")

    @property
    def product_ids(self) -> list[str]:
        return [product.product_id for product in self.products]


class CouponProduct(TenantRow, Base):
    __tablename__ = "coupon_products"
    __table_args__ = (
        _fk("coupon_id", "coupons"),
        _fk("product_id", "store_products"),
        UniqueConstraint("coupon_id", "tenant_id", "product_id", name="uq_coupon_products_product"),
        CheckConstraint("position BETWEEN 1 AND 50", name="position_valid"),
    )
    tenant_id: Mapped[str] = mapped_column(String(ID_LENGTH), ForeignKey("tenants.id"), primary_key=True, index=True)
    coupon_id: Mapped[str] = mapped_column(String(ID_LENGTH), primary_key=True)
    position: Mapped[int] = mapped_column(Integer, primary_key=True)
    product_id: Mapped[str] = mapped_column(String(ID_LENGTH))


class Affiliate(StoreRow, Base):
    __tablename__ = "affiliates"
    __table_args__ = (
        _ref("affiliates"),
        CheckConstraint(_trimmed("name", 1), name="name_valid"),
        CheckConstraint(CODE, name="code_valid"),
        CheckConstraint("commission_bps BETWEEN 1 AND 5000", name="commission_valid"),
        CheckConstraint(f"payout_email {EMAIL}", name="email_valid"),
        CheckConstraint("status IN ('active', 'paused')", name="status_valid"),
    )
    name: Mapped[str] = mapped_column(String(200))
    code: Mapped[str] = mapped_column(String(32))
    commission_bps: Mapped[int] = mapped_column(Integer)
    payout_email: Mapped[str] = mapped_column(String(254))
    status: Mapped[str] = mapped_column(String(6))


class StoreOrder(ReplayRow, Base):
    __tablename__ = "store_orders"
    __table_args__ = (
        _ref("store_orders"),
        _fk("buyer_profile_id", "role_profiles"),
        _fk("learner_profile_id", "learners"),
        _fk("coupon_id", "coupons"),
        _fk("affiliate_id", "affiliates"),
        CheckConstraint(f"buyer_email {EMAIL}", name="email_valid"),
        CheckConstraint(
            " AND ".join(_amount(col) for col in ("subtotal", "discount_total", "tax_total", "total"))
            + f" AND {CURRENCY} AND total = subtotal - discount_total + tax_total",
            name="total_valid",
        ),
        CheckConstraint(
            "status IN ('pending', 'paid', 'fulfilled', 'refunded', 'cancelled', 'failed')", name="status_valid"
        ),
        CheckConstraint("(status IN ('paid', 'fulfilled', 'refunded')) = (paid_at IS NOT NULL)", name="paid_at_valid"),
        CheckConstraint(PROVIDER, name="provider_valid"),
        CheckConstraint(_trimmed("gateway_reference", 1), name="reference_valid"),
    )
    buyer_profile_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    buyer_email: Mapped[str] = mapped_column(String(254))
    learner_profile_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    coupon_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    subtotal: Mapped[int] = mapped_column(BigInteger)
    discount_total: Mapped[int] = mapped_column(BigInteger)
    tax_total: Mapped[int] = mapped_column(BigInteger)
    total: Mapped[int] = mapped_column(BigInteger)
    currency: Mapped[str] = mapped_column(String(3))
    status: Mapped[str] = mapped_column(String(9))
    provider: Mapped[str] = mapped_column(String(32))
    gateway_reference: Mapped[str | None] = mapped_column(String(200))
    affiliate_id: Mapped[str | None] = mapped_column(String(ID_LENGTH))
    paid_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    lines: Mapped[list["StoreOrderLine"]] = relationship(lazy="selectin", order_by="StoreOrderLine.position")


class StoreOrderLine(TenantRow, Base):
    __tablename__ = "store_order_lines"
    __table_args__ = (
        _fk("order_id", "store_orders"),
        _fk("product_id", "store_products"),
        CheckConstraint("position BETWEEN 1 AND 20", name="position_valid"),
        CheckConstraint("quantity BETWEEN 1 AND 10", name="quantity_valid"),
        CheckConstraint(
            f"{_amount('unit_price')} AND {_amount('discount')} AND discount <= unit_price * quantity",
            name="amount_valid",
        ),
    )
    tenant_id: Mapped[str] = mapped_column(String(ID_LENGTH), ForeignKey("tenants.id"), primary_key=True, index=True)
    order_id: Mapped[str] = mapped_column(String(ID_LENGTH), primary_key=True)
    position: Mapped[int] = mapped_column(Integer, primary_key=True)
    product_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    unit_price: Mapped[int] = mapped_column(BigInteger)
    quantity: Mapped[int] = mapped_column(Integer)
    discount: Mapped[int] = mapped_column(BigInteger)


class StoreSubscription(StoreRow, Base):
    __tablename__ = "store_subscriptions"
    __table_args__ = (
        _fk("product_id", "store_products"),
        _fk("learner_profile_id", "learners"),
        CheckConstraint("status IN ('trialing', 'active', 'past_due', 'cancelled', 'expired')", name="status_valid"),
        CheckConstraint("current_period_end > current_period_start", name="period_valid"),
        CheckConstraint(PROVIDER, name="provider_valid"),
        CheckConstraint(_trimmed("external_subscription_id", 1), name="reference_valid"),
    )
    product_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    learner_profile_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    status: Mapped[str] = mapped_column(String(9))
    current_period_start: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    current_period_end: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    cancel_at_period_end: Mapped[bool] = mapped_column(Boolean)
    provider: Mapped[str] = mapped_column(String(32))
    external_subscription_id: Mapped[str | None] = mapped_column(String(200))


class AffiliateConversion(StoreRow, Base):
    __tablename__ = "affiliate_conversions"
    __table_args__ = (
        _fk("affiliate_id", "affiliates"),
        _fk("order_id", "store_orders"),
        UniqueConstraint("tenant_id", "order_id", name="uq_affiliate_conversions_order"),
        CheckConstraint(f"{_amount('commission')} AND {CURRENCY}", name="commission_valid"),
        CheckConstraint("status IN ('pending', 'approved', 'paid', 'reversed')", name="status_valid"),
    )
    affiliate_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    order_id: Mapped[str] = mapped_column(String(ID_LENGTH))
    commission: Mapped[int] = mapped_column(BigInteger)
    currency: Mapped[str] = mapped_column(String(3))
    status: Mapped[str] = mapped_column(String(8))
