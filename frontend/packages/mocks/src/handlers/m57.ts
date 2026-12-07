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
  if (id !== null && !ofTenant(rows, tenantId).some((row) => row.id === id)) {
    throw new ApiFailure("not_found");
  }
  return id;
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
