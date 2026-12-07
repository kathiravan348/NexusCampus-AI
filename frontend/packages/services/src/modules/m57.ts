import {
  AssetAuditLineSchema,
  AssetAuditSchema,
  AssetDepreciationSchema,
  AssetSchema,
  InventoryStoreSchema,
  PAGE_SIZE_MAX,
  StockCountLineSchema,
  StockCountSchema,
  StockItemSchema,
  StockLevelSchema,
  StockMovementSchema,
  StockReorderSuggestionSchema,
  pageSchema,
} from "@nexus/contracts";
import { queryKeys } from "../keys";
import { useScopedQuery } from "../query";

const all = { pageSize: PAGE_SIZE_MAX };
const InventoryStorePage = pageSchema(InventoryStoreSchema);
const StockItemPage = pageSchema(StockItemSchema);
const StockMovementPage = pageSchema(StockMovementSchema);
const StockLevelPage = pageSchema(StockLevelSchema);
const AssetPage = pageSchema(AssetSchema);
const AssetDepreciationPage = pageSchema(AssetDepreciationSchema);
const StockCountPage = pageSchema(StockCountSchema);
const StockCountLinePage = pageSchema(StockCountLineSchema);
const AssetAuditPage = pageSchema(AssetAuditSchema);
const AssetAuditLinePage = pageSchema(AssetAuditLineSchema);
const StockReorderSuggestionPage = pageSchema(StockReorderSuggestionSchema);

export function useInventoryStores() {
  return useScopedQuery(
    (s) => queryKeys.m57.inventoryStores(s),
    (c, signal) => c.get("/inventory-stores", InventoryStorePage, all, { signal }),
  );
}

export function useStockItems() {
  return useScopedQuery(
    (s) => queryKeys.m57.stockItems(s),
    (c, signal) => c.get("/stock-items", StockItemPage, all, { signal }),
  );
}

export function useStockMovements(
  storeId: string | null = null,
  stockItemId: string | null = null,
) {
  const query = {
    ...all,
    ...(storeId !== null ? { storeId } : {}),
    ...(stockItemId !== null ? { stockItemId } : {}),
  };
  return useScopedQuery(
    (s) => queryKeys.m57.stockMovements(s, storeId, stockItemId),
    (c, signal) => c.get("/stock-movements", StockMovementPage, query, { signal }),
  );
}

export function useStockLevels(storeId: string | null = null) {
  const query = storeId === null ? all : { ...all, storeId };
  return useScopedQuery(
    (s) => queryKeys.m57.stockLevels(s, storeId),
    (c, signal) => c.get("/stock-levels", StockLevelPage, query, { signal }),
  );
}

export function useAssets() {
  return useScopedQuery(
    (s) => queryKeys.m57.assets(s),
    (c, signal) => c.get("/assets", AssetPage, all, { signal }),
  );
}

export function useAsset(assetId: string | null) {
  const path = `/assets/${encodeURIComponent(assetId ?? "")}`;
  return useScopedQuery(
    (s) => queryKeys.m57.asset(s, assetId),
    (c, signal) => c.get(path, AssetSchema, undefined, { signal }),
    assetId !== null,
  );
}

export function useAssetDepreciations(assetId: string | null = null) {
  const query = assetId === null ? all : { ...all, assetId };
  return useScopedQuery(
    (s) => queryKeys.m57.assetDepreciations(s, assetId),
    (c, signal) => c.get("/asset-depreciations", AssetDepreciationPage, query, { signal }),
  );
}

export function useStockCounts(storeId: string | null = null) {
  const query = storeId === null ? all : { ...all, storeId };
  return useScopedQuery(
    (s) => queryKeys.m57.stockCounts(s, storeId),
    (c, signal) => c.get("/stock-counts", StockCountPage, query, { signal }),
  );
}

export function useStockCountLines(stockCountId: string | null = null) {
  const query = stockCountId === null ? all : { ...all, stockCountId };
  return useScopedQuery(
    (s) => queryKeys.m57.stockCountLines(s, stockCountId),
    (c, signal) => c.get("/stock-count-lines", StockCountLinePage, query, { signal }),
  );
}

export function useAssetAudits() {
  return useScopedQuery(
    (s) => queryKeys.m57.assetAudits(s),
    (c, signal) => c.get("/asset-audits", AssetAuditPage, all, { signal }),
  );
}

export function useAssetAuditLines(assetAuditId: string | null = null) {
  const query = assetAuditId === null ? all : { ...all, assetAuditId };
  return useScopedQuery(
    (s) => queryKeys.m57.assetAuditLines(s, assetAuditId),
    (c, signal) => c.get("/asset-audit-lines", AssetAuditLinePage, query, { signal }),
  );
}

export function useStockReorderSuggestions(storeId: string | null = null) {
  const query = storeId === null ? all : { ...all, storeId };
  return useScopedQuery(
    (s) => queryKeys.m57.stockReorderSuggestions(s, storeId),
    (c, signal) =>
      c.get("/stock-reorder-suggestions", StockReorderSuggestionPage, query, { signal }),
  );
}
