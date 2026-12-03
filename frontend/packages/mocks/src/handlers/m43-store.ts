import {
  CouponActiveInputSchema,
  CouponSchema,
  StoreOrderSchema,
  StoreProductSchema,
  type Coupon,
  type StoreOrder,
  type StoreProduct,
} from "@nexus/contracts";
import { HttpResponse, http } from "msw";
import {
  ApiFailure,
  apiError,
  entitled,
  failureResponse,
  ofTenant,
  readViewer,
  tenantDate,
  type Viewer,
} from "../context";
import { mockDb } from "../db";
import { applyScenario, readScenario } from "../scenarios";
import { API_BASE, found } from "./route";

/**
 * M43 store staff writes (NEX-310, D110): publish a draft product or bundle (the human action for AI-drafted copy,
 * A-4), archive a published one, switch a coupon on or off, and refund a paid order in full through the tenant's demo
 * provider (D87 rule 1). No card or bank field is read or stored.
 */

const STORE_READ = "m43.store.read";
const ORDER_READ = "m43.order.read";
const MANAGE = "m43.store.manage";
const INVALID_FIELD = "Invalid store field";
const DEMO_PROVIDER = /^demo_/;

type Profile = (typeof mockDb.roleProfiles)[number];
type WriteRow = StoreProduct | Coupon | StoreOrder;
const writeKeys = new WeakMap<WriteRow, Set<string>>();

interface WriteContext {
  viewer: Viewer;
  staffId: string;
  now: string;
  raw: unknown;
  key: () => string;
}

function isActiveStaff(row: Profile, personId: string, today: string): boolean {
  return (
    row.kind === "staff" &&
    row.personId === personId &&
    row.status === "active" &&
    row.effectiveFrom <= today &&
    (row.effectiveTo === null || row.effectiveTo >= today)
  );
}

function invalidBody(error: { issues: readonly { path: readonly PropertyKey[] }[] }): Response {
  const details = error.issues.map((issue) => ({
    path: issue.path.join(".") || "body",
    message: INVALID_FIELD,
  }));
  return apiError(422, "invalid_request", details);
}

/** Swaps `previous` for `next` in its table and stores the replay key on the new row. */
function replace<T extends WriteRow>(rows: T[], previous: T, next: T, key: string): T {
  const keys = writeKeys.get(previous) ?? new Set<string>();
  keys.add(key);
  writeKeys.set(next, keys);
  rows[rows.indexOf(previous)] = next;
  return next;
}

async function writeM43(
  request: Request,
  readPermission: string,
  action: (ctx: WriteContext) => Response,
): Promise<Response> {
  const early = await applyScenario(readScenario(request));
  if (early) return early;

  try {
    const viewer = readViewer(request);
    if (!entitled(viewer.tenantId, "M43")) throw new ApiFailure("module_disabled");
    if (!viewer.permissions.has(readPermission)) throw new ApiFailure("forbidden");
    const now = new Date();
    const today = tenantDate(viewer.tenantId, now);
    const staff = ofTenant(mockDb.roleProfiles, viewer.tenantId).find((row) =>
      isActiveStaff(row, viewer.personId, today),
    );
    if (!viewer.permissions.has(MANAGE) || !staff) throw new ApiFailure("forbidden");

    const key = () => {
      const value = request.headers.get("Idempotency-Key")?.trim();
      if (!value) {
        throw new ApiFailure("invalid_request", [
          { path: "Idempotency-Key", message: "Idempotency-Key is required" },
        ]);
      }
      return JSON.stringify([viewer.tenantId, viewer.userId, new URL(request.url).pathname, value]);
    };
    const raw: unknown = await request.json().catch(() => undefined);
    return action({ viewer, staffId: staff.id, now: now.toISOString(), raw, key });
  } catch (error) {
    if (error instanceof ApiFailure) return failureResponse(error);
    throw error;
  }
}

function productOf(ctx: WriteContext, productId: unknown): StoreProduct {
  return found(
    ofTenant(mockDb.storeProducts, ctx.viewer.tenantId).find((row) => row.id === productId),
  );
}

function publishProduct(ctx: WriteContext, productId: unknown): Response {
  const product = productOf(ctx, productId);
  const key = ctx.key();
  if (writeKeys.get(product)?.has(key)) return HttpResponse.json(product);
  if (product.status !== "draft") throw new ApiFailure("conflict");
  if (product.kind === "bundle") {
    const products = ofTenant(mockDb.storeProducts, ctx.viewer.tenantId);
    const ready = product.refIds.every((id) => {
      const part = products.find((row) => row.id === id);
      return part?.status === "published" && part.currency === product.currency;
    });
    if (!ready) throw new ApiFailure("conflict");
  }
  const published = StoreProductSchema.parse({
    ...product,
    status: "published",
    publishedByStaffProfileId: ctx.staffId,
    updatedAt: ctx.now,
  });
  return HttpResponse.json(replace(mockDb.storeProducts, product, published, key));
}

function archiveProduct(ctx: WriteContext, productId: unknown): Response {
  const product = productOf(ctx, productId);
  const key = ctx.key();
  if (writeKeys.get(product)?.has(key)) return HttpResponse.json(product);
  if (product.status !== "published") throw new ApiFailure("conflict");
  const heldByBundle = ofTenant(mockDb.storeProducts, ctx.viewer.tenantId).some(
    (row) => row.kind === "bundle" && row.status === "published" && row.refIds.includes(product.id),
  );
  if (heldByBundle) throw new ApiFailure("conflict");
  const archived = StoreProductSchema.parse({ ...product, status: "archived", updatedAt: ctx.now });
  return HttpResponse.json(replace(mockDb.storeProducts, product, archived, key));
}

function setCouponActive(ctx: WriteContext, couponId: unknown): Response {
  const coupon = found(
    ofTenant(mockDb.coupons, ctx.viewer.tenantId).find((row) => row.id === couponId),
  );
  const key = ctx.key();
  if (writeKeys.get(coupon)?.has(key)) return HttpResponse.json(coupon);
  const parsed = CouponActiveInputSchema.safeParse(ctx.raw);
  if (!parsed.success) return invalidBody(parsed.error);
  const { active } = parsed.data;
  if (coupon.active === active) throw new ApiFailure("conflict");
  if (active) {
    const unexpired =
      coupon.validUntil === null || Date.parse(coupon.validUntil) > Date.parse(ctx.now);
    const left = coupon.maxRedemptions === null || coupon.redemptions < coupon.maxRedemptions;
    if (!unexpired || !left) throw new ApiFailure("conflict");
  }
  const next = CouponSchema.parse({ ...coupon, active });
  return HttpResponse.json(replace(mockDb.coupons, coupon, next, key));
}

function refundOrder(ctx: WriteContext, orderId: unknown): Response {
  const order = found(
    ofTenant(mockDb.storeOrders, ctx.viewer.tenantId).find((row) => row.id === orderId),
  );
  const key = ctx.key();
  if (writeKeys.get(order)?.has(key)) return HttpResponse.json(order);
  if (order.status !== "paid" && order.status !== "fulfilled") throw new ApiFailure("conflict");
  if (!DEMO_PROVIDER.test(order.provider)) {
    // Real provider adapters arrive with the backend (NEX-296); the frozen error codes have no provider code.
    throw new ApiFailure("conflict", [{ path: "provider", message: "provider_unavailable" }]);
  }
  const refunded = StoreOrderSchema.parse({ ...order, status: "refunded" });
  return HttpResponse.json(replace(mockDb.storeOrders, order, refunded, key));
}

export const m43StoreHandlers = [
  http.post(`*${API_BASE}/store-products/:id/publish`, ({ request, params }) =>
    writeM43(request, STORE_READ, (ctx) => publishProduct(ctx, params["id"])),
  ),
  http.post(`*${API_BASE}/store-products/:id/archive`, ({ request, params }) =>
    writeM43(request, STORE_READ, (ctx) => archiveProduct(ctx, params["id"])),
  ),
  http.post(`*${API_BASE}/coupons/:id/active`, ({ request, params }) =>
    writeM43(request, STORE_READ, (ctx) => setCouponActive(ctx, params["id"])),
  ),
  http.post(`*${API_BASE}/store-orders/:id/refund`, ({ request, params }) =>
    writeM43(request, ORDER_READ, (ctx) => refundOrder(ctx, params["id"])),
  ),
];
