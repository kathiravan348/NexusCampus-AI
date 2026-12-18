import {
  IdSchema,
  RestockDecisionSchema,
  RestockSuggestionSchema,
  ShopCategorySchema,
  ShopOrderSchema,
  ShopOrderStatusSchema,
  ShopProductSchema,
  ShopSaleSchema,
  ShopVariantSchema,
  pageSchema,
} from "@nexus/contracts";
import { ApiFailure, ofTenant, type Viewer } from "../context";
import { mockDb } from "../db";
import { ownLearnerIds } from "./m37";
import { found, get, list, ok } from "./route";

const READ = { module: "M55", permission: "m55.store.read" } as const;
const MANAGE = { module: "M55", permission: "m55.store.manage" } as const;

const canManage = (viewer: Viewer) => viewer.permissions.has(MANAGE.permission);

export function scopedOrders(viewer: Viewer) {
  const rows = ofTenant(mockDb.shopOrders, viewer.tenantId);
  if (canManage(viewer)) return rows;

  const learnerIds = ownLearnerIds(viewer);
  return rows.filter(
    (row) =>
      row.placedByPersonId === viewer.personId ||
      (row.learnerId !== null && learnerIds.has(row.learnerId)),
  );
}

// Validate the stored order before masking its provider reference in the response.
const MaskedOrderSchema = ShopOrderSchema.transform((order) => ({
  ...order,
  providerReference: null,
}));

export function orderResponseSchema(viewer: Viewer) {
  return canManage(viewer) ? ShopOrderSchema : MaskedOrderSchema;
}

function invalidFilter(path: string): never {
  throw new ApiFailure("invalid_request", [{ path, message: "Invalid filter value" }]);
}

function filterValue<T>(
  url: URL,
  key: string,
  schema: { safeParse(value: unknown): { success: true; data: T } | { success: false } },
): T | null {
  const value = url.searchParams.get(key)?.trim() ?? null;
  if (value === null) return null;
  const parsed = schema.safeParse(value);
  if (!parsed.success) invalidFilter(key);
  return parsed.data;
}

const newestFirst =
  <T>(time: (row: T) => string) =>
  (a: T, b: T) =>
    Date.parse(time(b)) - Date.parse(time(a));

export const m55Handlers = [
  get("/shop-products", READ, (ctx) => {
    const category = filterValue(ctx.url, "category", ShopCategorySchema);
    const campusId = filterValue(ctx.url, "campusId", IdSchema);
    const active = ctx.url.searchParams.get("active")?.trim() ?? null;
    if (active !== null && active !== "true" && active !== "false") invalidFilter("active");
    const manage = canManage(ctx.viewer);
    const rows = ofTenant(mockDb.shopProducts, ctx.viewer.tenantId)
      .filter(
        (row) =>
          (manage || row.active) &&
          (category === null || row.category === category) &&
          (campusId === null || row.campusId === null || row.campusId === campusId) &&
          (active === null || row.active === (active === "true")),
      )
      .sort((a, b) => a.name.localeCompare(b.name));
    return list(ctx, rows, pageSchema(ShopProductSchema));
  }),
  get("/shop-products/:id/variants", READ, (ctx) => {
    const manage = canManage(ctx.viewer);
    const product = found(
      ofTenant(mockDb.shopProducts, ctx.viewer.tenantId).find(
        (row) => row.id === ctx.params["id"] && (manage || row.active),
      ),
    );
    const rows = ofTenant(mockDb.shopVariants, ctx.viewer.tenantId).filter(
      (row) => row.productId === product.id && (manage || row.active),
    );
    return list(ctx, rows, pageSchema(ShopVariantSchema));
  }),
  get("/shop-orders", READ, (ctx) => {
    const status = filterValue(ctx.url, "status", ShopOrderStatusSchema);
    const learnerId = filterValue(ctx.url, "learnerId", IdSchema);
    const rows = scopedOrders(ctx.viewer)
      .filter(
        (row) =>
          (status === null || row.status === status) &&
          (learnerId === null || row.learnerId === learnerId),
      )
      .sort(newestFirst((row) => row.createdAt));
    return list(ctx, rows, pageSchema(orderResponseSchema(ctx.viewer)));
  }),
  get("/shop-orders/:id", READ, (ctx) => {
    const row = found(scopedOrders(ctx.viewer).find((order) => order.id === ctx.params["id"]));
    return ok(orderResponseSchema(ctx.viewer), row);
  }),
  get("/shop-sales", MANAGE, (ctx) => {
    const kind = filterValue(ctx.url, "kind", ShopSaleSchema.shape.kind);
    const campusId = filterValue(ctx.url, "campusId", IdSchema);
    const rows = ofTenant(mockDb.shopSales, ctx.viewer.tenantId)
      .filter(
        (row) =>
          (kind === null || row.kind === kind) && (campusId === null || row.campusId === campusId),
      )
      .sort(newestFirst((row) => row.at));
    return list(ctx, rows, pageSchema(ShopSaleSchema));
  }),
  get("/restock-suggestions", MANAGE, (ctx) => {
    const decision = filterValue(ctx.url, "decision", RestockDecisionSchema);
    const campusId = filterValue(ctx.url, "campusId", IdSchema);
    const rows = ofTenant(mockDb.restockSuggestions, ctx.viewer.tenantId)
      .filter(
        (row) =>
          (decision === null || row.decision === decision) &&
          (campusId === null || row.campusId === campusId),
      )
      .sort(newestFirst((row) => row.createdAt));
    return list(ctx, rows, pageSchema(RestockSuggestionSchema));
  }),
];
