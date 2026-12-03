"""Frozen M43 response shapes and the strict coupon write body."""

from datetime import datetime
from typing import Annotated, Literal

from pydantic import Field, StrictBool, StringConstraints, ValidationError

from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.schemas import Contract
from nexus.modules.m43.models import MAX_SAFE

Id = Annotated[str, StringConstraints(min_length=1, max_length=128)]
Currency = Annotated[str, StringConstraints(pattern=r"^[A-Z]{3}$")]
MinorUnits = Annotated[int, Field(ge=0, le=MAX_SAFE)]
Code = Annotated[str, StringConstraints(pattern=r"^[A-Z0-9-]{4,32}$")]
Provider = Annotated[str, StringConstraints(pattern=r"^[a-z][a-z0-9_-]{1,31}$")]


class StoreRowOut(Contract):
    id: Id
    tenant_id: Id


class StoreProductOut(StoreRowOut):
    institution_id: Id
    kind: Literal["course", "session_pack", "bundle", "subscription"]
    ref_ids: Annotated[list[Id], Field(min_length=1, max_length=20)]
    slug: Annotated[str, StringConstraints(pattern=r"^[a-z0-9-]{3,80}$")]
    title: Annotated[str, StringConstraints(min_length=1, max_length=200)]
    description: Annotated[str, StringConstraints(max_length=10000)]
    copy_source: Literal["manual", "ai_draft"]
    price: MinorUnits
    currency: Currency
    compare_at_price: MinorUnits | None
    billing_interval: Literal["month", "year"] | None
    trial_days: Annotated[int, Field(ge=0, le=90)] | None
    status: Literal["draft", "published", "archived"]
    published_by_staff_profile_id: Id | None
    created_at: datetime
    updated_at: datetime


class CouponOut(StoreRowOut):
    code: Code
    kind: Literal["percent", "amount"]
    percent_bps: Annotated[int, Field(ge=1, le=10000)] | None
    amount: Annotated[int, Field(ge=1, le=MAX_SAFE)] | None
    currency: Currency | None
    product_ids: Annotated[list[Id], Field(max_length=50)]
    valid_from: datetime
    valid_until: datetime | None
    max_redemptions: Annotated[int, Field(ge=1, le=MAX_SAFE)] | None
    redemptions: MinorUnits
    active: bool


class OrderLineOut(Contract):
    product_id: Id
    unit_price: MinorUnits
    quantity: Annotated[int, Field(ge=1, le=10)]
    discount: MinorUnits


class StoreOrderOut(StoreRowOut):
    buyer_profile_id: Id | None
    buyer_email: Annotated[str, StringConstraints(max_length=254)]
    learner_profile_id: Id | None
    lines: Annotated[list[OrderLineOut], Field(min_length=1, max_length=20)]
    coupon_id: Id | None
    subtotal: MinorUnits
    discount_total: MinorUnits
    tax_total: MinorUnits
    total: MinorUnits
    currency: Currency
    status: Literal["pending", "paid", "fulfilled", "refunded", "cancelled", "failed"]
    provider: Provider
    gateway_reference: Annotated[str, StringConstraints(min_length=1, max_length=200)] | None
    affiliate_id: Id | None
    paid_at: datetime | None
    created_at: datetime


class StoreSubscriptionOut(StoreRowOut):
    product_id: Id
    learner_profile_id: Id
    status: Literal["trialing", "active", "past_due", "cancelled", "expired"]
    current_period_start: datetime
    current_period_end: datetime
    cancel_at_period_end: bool
    provider: Provider
    external_subscription_id: Annotated[str, StringConstraints(min_length=1, max_length=200)] | None


class AffiliateOut(StoreRowOut):
    name: Annotated[str, StringConstraints(min_length=1, max_length=200)]
    code: Code
    commission_bps: Annotated[int, Field(ge=1, le=5000)]
    payout_email: Annotated[str, StringConstraints(max_length=254)]
    status: Literal["active", "paused"]


class AffiliateConversionOut(StoreRowOut):
    affiliate_id: Id
    order_id: Id
    commission: MinorUnits
    currency: Currency
    status: Literal["pending", "approved", "paid", "reversed"]


class CouponActiveIn(Contract):
    active: StrictBool


def parse_coupon_active(body: bytes) -> bool:
    try:
        return CouponActiveIn.model_validate_json(body).active
    except ValidationError as exc:
        paths = {"active" if issue["loc"] == ("active",) else "body" for issue in exc.errors(include_input=False)}
        raise ApiError(
            422,
            "invalid_request",
            "The request is not valid.",
            [ApiErrorDetail(path=path, message="Invalid store field") for path in sorted(paths)],
        ) from None
