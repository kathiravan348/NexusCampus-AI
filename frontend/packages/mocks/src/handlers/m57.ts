import {
  AssetAuditLineSchema,
  AssetAuditSchema,
  AssetDepreciationSchema,
  AssetSchema,
  InventoryStoreSchema,
  StockCountLineSchema,
  StockCountSchema,
  StockItemSchema,
  StockLevelSchema,
  StockMovementSchema,
  StockReorderSuggestionSchema,
  pageSchema,
  type StockCount,
  type StockMovement,
} from "@nexus/contracts";
import { ApiFailure, ofTenant } from "../context";
import { mockDb } from "../db";
import { found, get, list, ok, param } from "./route";

const READ = { module: "M57", permission: "m57.inventory.read" } as const;
const MANAGE = { module: "M57", permission: "m57.inventory.manage" } as const;

function tenantFilter(
  rows: readonly { readonly id: string; readonly tenantId: string }[],
  tenantId: string,
  url: URL,
  key: string,
): string | null {
  const id = param(url, key);
  if (id !== null && !inventoryRow(rows, tenantId, id)) {
    throw new ApiFailure("not_found");
  }
  return id;
}

export function inventoryRow<T extends { id: string; tenantId: string }>(
  rows: readonly T[],
  tenantId: string,
  id: unknown,
) {
  return rows.find((row) => row.tenantId === tenantId && row.id === id);
}

function levelIndex(tenantId: string, storeId: string, stockItemId: string) {
  return mockDb.stockLevels.findIndex(
    (row) =>
      row.tenantId === tenantId && row.storeId === storeId && row.stockItemId === stockItemId,
  );
}

export function onHandAt(tenantId: string, storeId: string, stockItemId: string) {
  return mockDb.stockLevels[levelIndex(tenantId, storeId, stockItemId)]?.onHand ?? 0;
}

/** Validates an inventory batch with one movement per store/item pair before applying it. */
export function prepareStockMovements(movements: readonly StockMovement[]) {
  const updates = movements.map(({ tenantId, storeId, stockItemId, kind, quantity }) => {
    const item = found(inventoryRow(mockDb.stockItems, tenantId, stockItemId));
    const index = levelIndex(tenantId, storeId, stockItemId);
    const delta = kind === "issue" || kind === "transfer_out" ? -quantity : quantity;
    const onHand = (mockDb.stockLevels[index]?.onHand ?? 0) + delta;
    if (onHand < 0 || !Number.isSafeInteger(onHand)) throw new ApiFailure("conflict");
    const row = StockLevelSchema.parse({
      tenantId,
      storeId,
      stockItemId,
      onHand,
      belowReorder: onHand < item.reorderLevel,
    });
    return { index, row };
  });
  return {
    apply: () => {
      for (const { index, row } of updates) {
        if (index < 0) mockDb.stockLevels.push(row);
        else mockDb.stockLevels[index] = row;
      }
      for (const movement of movements) mockDb.stockMovements.push(movement);
    },
  };
}

export function applyStockMovements(movements: readonly StockMovement[]) {
  prepareStockMovements(movements).apply();
}

export function applyStockCountCorrections(count: StockCount, staffId: string, at: string) {
  const movements = ofTenant(mockDb.stockCountLines, count.tenantId)
    .filter((line) => line.stockCountId === count.id && line.variance !== 0)
    .map(({ stockItemId, variance }) =>
      StockMovementSchema.parse({
        id: globalThis.crypto.randomUUID(),
        clientId: globalThis.crypto.randomUUID(),
        tenantId: count.tenantId,
        storeId: count.storeId,
        stockItemId,
        kind: "count_correction",
        quantity: variance,
        reason: "count",
        counterpartStoreId: null,
        issuedToStaffProfileId: null,
        recordedByStaffProfileId: staffId,
        occurredAt: at,
        createdAt: at,
      }),
    );
  applyStockMovements(movements);
}

export const m57Handlers = [
  get("/inventory-stores", READ, (ctx) =>
    list(
      ctx,
      ofTenant(mockDb.inventoryStores, ctx.viewer.tenantId),
      pageSchema(InventoryStoreSchema),
    ),
  ),
  get("/stock-items", READ, (ctx) =>
    list(ctx, ofTenant(mockDb.stockItems, ctx.viewer.tenantId), pageSchema(StockItemSchema)),
  ),
  get("/stock-movements", READ, (ctx) => {
    const tenantId = ctx.viewer.tenantId;
    const storeId = tenantFilter(mockDb.inventoryStores, tenantId, ctx.url, "storeId");
    const stockItemId = tenantFilter(mockDb.stockItems, tenantId, ctx.url, "stockItemId");
    const rows = ofTenant(mockDb.stockMovements, tenantId).filter(
      (row) =>
        (storeId === null || row.storeId === storeId) &&
        (stockItemId === null || row.stockItemId === stockItemId),
    );
    return list(ctx, rows, pageSchema(StockMovementSchema));
  }),
  get("/stock-levels", READ, (ctx) => {
    const tenantId = ctx.viewer.tenantId;
    const storeId = tenantFilter(mockDb.inventoryStores, tenantId, ctx.url, "storeId");
    const rows = ofTenant(mockDb.stockLevels, tenantId).filter(
      (row) => storeId === null || row.storeId === storeId,
    );
    return list(ctx, rows, pageSchema(StockLevelSchema));
  }),
  get("/assets", READ, (ctx) =>
    list(ctx, ofTenant(mockDb.assets, ctx.viewer.tenantId), pageSchema(AssetSchema)),
  ),
  get("/assets/:id", READ, (ctx) => {
    const row = found(
      ofTenant(mockDb.assets, ctx.viewer.tenantId).find((item) => item.id === ctx.params["id"]),
    );
    return ok(AssetSchema, row);
  }),
  get("/stock-counts", READ, (ctx) => {
    const tenantId = ctx.viewer.tenantId;
    const storeId = tenantFilter(mockDb.inventoryStores, tenantId, ctx.url, "storeId");
    const rows = ofTenant(mockDb.stockCounts, tenantId).filter(
      (row) => storeId === null || row.storeId === storeId,
    );
    return list(ctx, rows, pageSchema(StockCountSchema));
  }),
  get("/stock-count-lines", READ, (ctx) => {
    const tenantId = ctx.viewer.tenantId;
    const stockCountId = tenantFilter(mockDb.stockCounts, tenantId, ctx.url, "stockCountId");
    const rows = ofTenant(mockDb.stockCountLines, tenantId).filter(
      (row) => stockCountId === null || row.stockCountId === stockCountId,
    );
    return list(ctx, rows, pageSchema(StockCountLineSchema));
  }),
  get("/asset-audits", READ, (ctx) =>
    list(ctx, ofTenant(mockDb.assetAudits, ctx.viewer.tenantId), pageSchema(AssetAuditSchema)),
  ),
  get("/asset-audit-lines", READ, (ctx) => {
    const tenantId = ctx.viewer.tenantId;
    const assetAuditId = tenantFilter(mockDb.assetAudits, tenantId, ctx.url, "assetAuditId");
    const rows = ofTenant(mockDb.assetAuditLines, tenantId).filter(
      (row) => assetAuditId === null || row.assetAuditId === assetAuditId,
    );
    return list(ctx, rows, pageSchema(AssetAuditLineSchema));
  }),
  get("/asset-depreciations", MANAGE, (ctx) => {
    const tenantId = ctx.viewer.tenantId;
    const assetId = tenantFilter(mockDb.assets, tenantId, ctx.url, "assetId");
    const rows = ofTenant(mockDb.assetDepreciations, tenantId).filter(
      (row) => assetId === null || row.assetId === assetId,
    );
    return list(ctx, rows, pageSchema(AssetDepreciationSchema));
  }),
  get("/stock-reorder-suggestions", MANAGE, (ctx) => {
    const tenantId = ctx.viewer.tenantId;
    const storeId = tenantFilter(mockDb.inventoryStores, tenantId, ctx.url, "storeId");
    const rows = ofTenant(mockDb.stockReorderSuggestions, tenantId).filter(
      (row) => storeId === null || row.storeId === storeId,
    );
    return list(ctx, rows, pageSchema(StockReorderSuggestionSchema));
  }),
];
