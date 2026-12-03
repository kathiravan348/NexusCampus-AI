"""M43 queries and staff writes, including tenant-scoped replay (D110)."""

import hashlib
import json
from dataclasses import dataclass
from datetime import UTC, datetime
from zoneinfo import ZoneInfo

from sqlalchemy import func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from nexus.core.audit import AuditInput, record_audit
from nexus.core.errors import ApiError, ApiErrorDetail
from nexus.core.pagination import Page, PageQuery
from nexus.core.permissions import Authorized
from nexus.core.schemas import Contract
from nexus.modules.m01.models import Institution
from nexus.modules.m02.models import RoleProfile
from nexus.modules.m30.models import CourseSpace
from nexus.modules.m34.service import require_key
from nexus.modules.m41.models import SessionPack
from nexus.modules.m41.service import found
from nexus.modules.m43.models import (
    AffiliateConversion,
    Coupon,
    ReplayRow,
    StoreOrder,
    StoreProduct,
    StoreProductRef,
    StoreRow,
)
from nexus.modules.m43.schemas import parse_coupon_active

STORE_READ = "m43.store.read"
ORDER_READ = "m43.order.read"
MANAGE = "m43.store.manage"


def now() -> datetime:
    return datetime.now(UTC)


def _conflict(*details: ApiErrorDetail) -> ApiError:
    return ApiError(409, "conflict", "The store record cannot be changed.", list(details))


async def page[Row: StoreRow, Out: Contract](
    auth: Authorized, paging: PageQuery, model: type[Row], out: type[Out]
) -> Page[Out]:
    statement = select(model).where(model.tenant_id == auth.ctx.tenant.tenant_id)
    db = auth.ctx.db
    total = (await db.execute(select(func.count()).select_from(statement.subquery()))).scalar_one()
    rows = await db.scalars(statement.order_by(model.id).limit(paging.page_size).offset(paging.offset))
    return Page.of([out.model_validate(row, from_attributes=True) for row in rows], total, paging)


async def detail[Row: StoreRow](auth: Authorized, model: type[Row], row_id: str) -> Row:
    return await found(
        auth.ctx.db, select(model).where(model.tenant_id == auth.ctx.tenant.tenant_id, model.id == row_id)
    )


@dataclass(frozen=True)
class Writer:
    auth: Authorized
    staff_id: str
    now: datetime

    @property
    def db(self) -> AsyncSession:
        return self.auth.ctx.db

    @property
    def tenant_id(self) -> str:
        return self.auth.ctx.tenant.tenant_id

    def digest(self, route: str, header: str | None) -> str:
        key = require_key((header or "").strip() or None)
        scope = json.dumps((self.tenant_id, self.auth.ctx.user_id, route, key), separators=(",", ":"))
        return hashlib.sha256(scope.encode()).hexdigest()

    async def target[Row: ReplayRow](self, model: type[Row], row_id: str) -> Row:
        return await found(
            self.db,
            select(model).where(model.tenant_id == self.tenant_id, model.id == row_id).with_for_update(),
        )

    async def save(self, row: ReplayRow, key: str, action: str, target_type: str) -> None:
        row.request_keys = [*row.request_keys, key]
        await self.db.flush()
        await record_audit(
            self.db,
            self.auth.ctx.tenant,
            AuditInput(
                action=action,
                actor_kind="user",
                actor_id=self.auth.ctx.user_id,
                target_type=target_type,
                target_id=row.id,
                changes=(),
            ),
        )


async def writer(auth: Authorized) -> Writer:
    forbidden = ApiError(403, "forbidden", "Your role does not allow this.")
    if not auth.grants.has(MANAGE):
        raise forbidden
    db = auth.ctx.db
    tenant_id = auth.ctx.tenant.tenant_id
    zone = await db.scalar(
        select(Institution.time_zone).where(Institution.tenant_id == tenant_id).order_by(Institution.id).limit(1)
    )
    if zone is None:
        raise forbidden
    instant = now()
    today = instant.astimezone(ZoneInfo(zone)).date()
    staff_id = await db.scalar(
        select(RoleProfile.id)
        .where(
            RoleProfile.tenant_id == tenant_id,
            RoleProfile.person_id == auth.ctx.person_id,
            RoleProfile.kind == "staff",
            RoleProfile.status == "active",
            RoleProfile.effective_from <= today,
            or_(RoleProfile.effective_to.is_(None), RoleProfile.effective_to >= today),
        )
        .order_by(RoleProfile.id)
        .limit(1)
    )
    if staff_id is None:
        raise forbidden
    return Writer(auth, staff_id, instant)


async def _publish(w: Writer, product: StoreProduct) -> None:
    if product.status != "draft":
        raise _conflict()
    ref_ids = product.ref_ids
    if product.kind == "bundle":
        refs = select(StoreProduct.id).where(
            StoreProduct.tenant_id == w.tenant_id,
            StoreProduct.id.in_(ref_ids),
            StoreProduct.status == "published",
            StoreProduct.currency == product.currency,
        )
    else:
        # Both a course product and recurring access point to course spaces.
        model = SessionPack if product.kind == "session_pack" else CourseSpace
        refs = select(model.id).where(model.tenant_id == w.tenant_id, model.id.in_(ref_ids))
    if set(await w.db.scalars(refs)) != set(ref_ids):
        raise _conflict()
    product.status = "published"
    product.published_by_staff_profile_id = w.staff_id


async def _archive(w: Writer, product: StoreProduct) -> None:
    if product.status != "published":
        raise _conflict()
    held = await w.db.scalar(
        select(StoreProductRef.ref_id)
        .join(
            StoreProduct,
            (StoreProductRef.product_id == StoreProduct.id) & (StoreProductRef.tenant_id == StoreProduct.tenant_id),
        )
        .where(
            StoreProductRef.tenant_id == w.tenant_id,
            StoreProductRef.ref_id == product.id,
            StoreProduct.kind == "bundle",
            StoreProduct.status == "published",
        )
        .limit(1)
    )
    if held is not None:
        raise _conflict()
    product.status = "archived"


async def change_product(w: Writer, product_id: str, header: str | None, *, publish: bool) -> StoreProduct:
    # Bundle publication and component archival must see each other, even on different rows.
    lock = json.dumps(("m43.products", w.tenant_id), separators=(",", ":"))
    await w.db.execute(select(func.pg_advisory_xact_lock(func.hashtextextended(lock, 0))))
    row = await w.target(StoreProduct, product_id)
    action = "publish" if publish else "archive"
    key = w.digest(f"/store-products/{product_id}/{action}", header)
    if key in row.request_keys:
        return row
    if publish:
        await _publish(w, row)
    else:
        await _archive(w, row)
    row.updated_at = w.now
    event = "m43.product.published" if publish else "m43.product.archived"
    await w.save(row, key, event, "storeProduct")
    return row


async def switch_coupon(w: Writer, coupon_id: str, header: str | None, body: bytes) -> Coupon:
    row = await w.target(Coupon, coupon_id)
    key = w.digest(f"/coupons/{coupon_id}/active", header)
    if key in row.request_keys:
        return row
    active = parse_coupon_active(body)
    expired = row.valid_until is not None and row.valid_until <= w.now
    used_up = row.max_redemptions is not None and row.redemptions >= row.max_redemptions
    if row.active == active or (active and (expired or used_up)):
        raise _conflict()
    row.active = active
    await w.save(row, key, "m43.coupon.switched", "coupon")
    return row


async def refund(w: Writer, order_id: str, header: str | None) -> StoreOrder:
    row = await w.target(StoreOrder, order_id)
    key = w.digest(f"/store-orders/{order_id}/refund", header)
    if key in row.request_keys:
        return row
    if row.status not in ("paid", "fulfilled"):
        raise _conflict()
    if not row.provider.startswith("demo_"):
        raise _conflict(ApiErrorDetail(path="provider", message="provider_unavailable"))
    row.status = "refunded"
    await w.db.execute(
        update(AffiliateConversion)
        .where(AffiliateConversion.tenant_id == w.tenant_id, AffiliateConversion.order_id == row.id)
        .values(status="reversed")
    )
    await w.save(row, key, "m43.order.refunded", "storeOrder")
    return row
