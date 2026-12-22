import {
  RestockDecisionInputSchema,
  RestockSuggestionSchema,
  ShopOrderInputSchema,
  ShopOrderSchema,
  ShopOrderStatusInputSchema,
  ShopProductInputSchema,
  ShopProductPatchSchema,
  ShopProductSchema,
  ShopVariantInputSchema,
  ShopVariantPatchSchema,
  ShopVariantSchema,
  type ShopOrder,
  type WalletEntry,
} from "@nexus/contracts";
import { ApiFailure } from "../context";
import { mockDb } from "../db";
import { ownLearnerIds } from "./m37";
import { orderResponseSchema, scopedOrders } from "./m55";
import { prepareShopStock } from "./m55-stock";
import { checkSpendingLimit } from "./m56-limits";
import { walletInput as input } from "./m56-writes";
import { found } from "./route";
import { newId } from "./write";
import { tenantRow, walletPosting, writeM55, type Context, type Result } from "./m55-till-writes";

const MANAGE = "m55.store.manage";
const ORDER = "m55.order.create";
function save<T extends { id: string }>(
  rows: T[],
  row: T,
  targetType: string,
  previous?: T,
  fields = Object.keys(row),
): Result {
  return {
    row,
    targetType,
    status: previous ? 200 : 201,
    fields,
    apply: () => {
      if (previous) rows[rows.indexOf(previous)] = row;
      else rows.push(row);
    },
  };
}

function product(ctx: Context, patch: boolean) {
  const tenantId = ctx.viewer.tenantId;
  const previous = patch ? tenantRow(mockDb.shopProducts, tenantId, ctx.id) : undefined;
  const data = patch
    ? input(ShopProductPatchSchema, ctx.raw)
    : input(ShopProductInputSchema, ctx.raw);
  if (data.campusId) tenantRow(mockDb.campuses, tenantId, data.campusId);
  const row = input(ShopProductSchema, {
    ...previous,
    ...data,
    id: previous?.id ?? newId("shop-product"),
    tenantId,
    createdAt: previous?.createdAt ?? ctx.now,
    updatedAt: ctx.now,
  });
  return save(mockDb.shopProducts, row, "shopProduct", previous, Object.keys(data));
}

function variant(ctx: Context, patch: boolean) {
  const tenantId = ctx.viewer.tenantId;
  const previous = patch ? tenantRow(mockDb.shopVariants, tenantId, ctx.id) : undefined;
  const productId = previous?.productId ?? tenantRow(mockDb.shopProducts, tenantId, ctx.id).id;
  const data = patch
    ? input(ShopVariantPatchSchema, ctx.raw)
    : input(ShopVariantInputSchema, ctx.raw);
  const row = input(ShopVariantSchema, {
    stockStoreId: null,
    ...previous,
    ...data,
    id: previous?.id ?? newId("shop-variant"),
    tenantId,
    productId,
  });
  if (data.stockStoreId != null) {
    input(
      ShopVariantSchema.refine(
        (value) =>
          value.stockItemId !== null &&
          mockDb.inventoryStores.some(
            (store) =>
              store.id === value.stockStoreId && store.tenantId === tenantId && store.active,
          ),
        { path: ["stockStoreId"] },
      ),
      row,
    );
  }
  if (row.stockItemId) tenantRow(mockDb.stockItems, tenantId, row.stockItemId);
  if (
    mockDb.shopVariants.some((v) => v.tenantId === tenantId && v.sku === row.sku && v.id !== row.id)
  )
    throw new ApiFailure("conflict");
  return save(mockDb.shopVariants, row, "shopVariant", previous, Object.keys(data));
}

function restock(ctx: Context) {
  const previous = tenantRow(mockDb.restockSuggestions, ctx.viewer.tenantId, ctx.id);
  if (previous.decision !== "pending") throw new ApiFailure("conflict");
  const data = input(RestockDecisionInputSchema, ctx.raw);
  for (const line of data.lines ?? [])
    tenantRow(mockDb.shopVariants, previous.tenantId, line.variantId);
  const row = input(RestockSuggestionSchema, {
    ...previous,
    decision: data.decision,
    lines: data.lines ?? previous.lines,
    decidedByStaffProfileId: ctx.staffId,
    decidedAt: ctx.now,
  });
  return save(mockDb.restockSuggestions, row, "restockSuggestion", previous, [
    ...Object.keys(data),
    "decidedByStaffProfileId",
    "decidedAt",
  ]);
}

function orderResult(
  ctx: Context,
  row: ShopOrder,
  previous?: ShopOrder,
  posting?: { apply: () => WalletEntry },
) {
  const result = save(mockDb.shopOrders, row, "shopOrder", previous);
  const stock =
    previous?.status === "ready" && row.status === "collected"
      ? prepareShopStock(ctx, row.lines, "issue", row.id, ctx.now)
      : undefined;
  return {
    ...result,
    response: orderResponseSchema(ctx.viewer).parse(row),
    apply: () => {
      stock?.apply();
      posting?.apply();
      result.apply();
    },
  };
}

function placeOrder(ctx: Context) {
  const { viewer } = ctx;
  const { tenantId } = viewer;
  const data = input(ShopOrderInputSchema, ctx.raw);
  const manager = viewer.permissions.has(MANAGE);
  if (!manager && (data.learnerId === null || !ownLearnerIds(viewer).has(data.learnerId)))
    throw new ApiFailure("not_found");
  const learner =
    data.learnerId === null ? null : tenantRow(mockDb.learners, tenantId, data.learnerId);
  tenantRow(mockDb.campuses, tenantId, data.campusId);
  const variants = data.lines.map((line) => {
    const variant = tenantRow(mockDb.shopVariants, tenantId, line.variantId);
    const product = tenantRow(mockDb.shopProducts, tenantId, variant.productId);
    if (
      !variant.active ||
      !product.active ||
      (product.campusId !== null && product.campusId !== data.campusId)
    )
      throw new ApiFailure("conflict");
    return variant;
  });
  const currency = found(variants[0]).currency;
  if (variants.some((v) => v.currency !== currency)) throw new ApiFailure("conflict");
  const lines = data.lines.map((line, i) => ({ ...line, unitPrice: found(variants[i]).price }));
  const total = lines.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0);
  const id = newId("shop-order");
  let posting: ReturnType<typeof walletPosting> | undefined;
  if (data.payment === "wallet") {
    const profile = found(
      mockDb.roleProfiles.find(
        (p) => p.tenantId === tenantId && p.kind === "learner" && p.personId === learner?.personId,
      ),
    );
    const wallet = found(
      mockDb.wallets.find(
        (w) =>
          w.tenantId === tenantId && w.holderKind === "learner" && w.holderRefId === profile.id,
      ),
    );
    checkSpendingLimit(wallet.id, "store", total, ctx.now);
    posting = walletPosting(wallet, {
      id,
      amount: -total,
      currency,
      at: ctx.now,
      staffId: ctx.staffId,
    });
  }
  const row = input(ShopOrderSchema, {
    ...data,
    id,
    tenantId,
    placedByPersonId: viewer.personId,
    lines,
    total,
    currency,
    status: data.payment === "cash_on_collection" ? "placed" : "paid",
    walletEntryId: posting?.entry.id ?? null,
    collectedAt: null,
    createdAt: ctx.now,
    updatedAt: ctx.now,
  });
  return orderResult(ctx, row, undefined, posting);
}

function cancelOrder(ctx: Context, previous: ShopOrder) {
  const manager = ctx.viewer.permissions.has(MANAGE);
  if (previous.status !== "placed" && !(manager && previous.status === "paid"))
    throw new ApiFailure("conflict");
  let posting: ReturnType<typeof walletPosting> | undefined;
  if (previous.walletEntryId !== null) {
    const entry = tenantRow(mockDb.walletEntries, previous.tenantId, previous.walletEntryId);
    const wallet = tenantRow(mockDb.wallets, previous.tenantId, entry.walletId);
    posting = walletPosting(wallet, {
      id: previous.id,
      amount: -entry.amount,
      currency: previous.currency,
      at: ctx.now,
      staffId: ctx.staffId,
    });
  }
  const row = input(ShopOrderSchema, {
    ...previous,
    status: "cancelled",
    walletEntryId: null,
    providerReference: null,
    updatedAt: ctx.now,
  });
  return orderResult(ctx, row, previous, posting);
}

function updateOrder(ctx: Context, cancel: boolean) {
  const previous = found(scopedOrders(ctx.viewer).find((row) => row.id === ctx.id));
  const status = cancel ? "cancelled" : input(ShopOrderStatusInputSchema, ctx.raw).status;
  if (status === "cancelled") return cancelOrder(ctx, previous);
  if (
    status === "ready"
      ? previous.status !== "paid" &&
        !(previous.status === "placed" && previous.payment === "cash_on_collection")
      : previous.status !== "ready"
  )
    throw new ApiFailure("conflict");
  const row = input(ShopOrderSchema, {
    ...previous,
    status,
    collectedAt: status === "collected" ? ctx.now : null,
    updatedAt: ctx.now,
  });
  return orderResult(ctx, row, previous);
}

export const m55WriteHandlers = [
  writeM55("post", "/shop-products", [MANAGE], (ctx) => product(ctx, false)),
  writeM55("patch", "/shop-products/:id", [MANAGE], (ctx) => product(ctx, true)),
  writeM55("post", "/shop-products/:id/variants", [MANAGE], (ctx) => variant(ctx, false)),
  writeM55("patch", "/shop-variants/:id", [MANAGE], (ctx) => variant(ctx, true)),
  writeM55("post", "/restock-suggestions/:id/decide", [MANAGE], restock),
  writeM55("post", "/shop-orders", [ORDER, MANAGE], placeOrder),
  writeM55("post", "/shop-orders/:id/cancel", [MANAGE, ORDER], (ctx) => updateOrder(ctx, true)),
  writeM55("patch", "/shop-orders/:id", [MANAGE], (ctx) => updateOrder(ctx, false)),
];
