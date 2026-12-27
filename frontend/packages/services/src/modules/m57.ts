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
  type AssetCategory,
  type AssetStatus,
  type AssetStatusInput,
  type StockCountInput,
  type StockCountLine,
  type StockCountLineInput,
  type StockCountStatusInput,
  type StockMovement,
  type StockMovementInput,
  type StockReorderDecisionInput,
} from "@nexus/contracts";
import { useMutation, useQueryClient, type QueryKey } from "@tanstack/react-query";
import type { z } from "zod";
import { queryKeys, type KeyScope } from "../keys";
import { idempotencyHeaders, useOutboxMutation } from "../mutation";
import type { PageAsked } from "../pages";
import { useScopedQuery, useServices } from "../query";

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
  page?: PageAsked,
) {
  const query = {
    ...(page ?? all),
    ...(storeId !== null ? { storeId } : {}),
    ...(stockItemId !== null ? { stockItemId } : {}),
  };
  return useScopedQuery(
    (s) => queryKeys.m57.stockMovements(s, storeId, stockItemId, page),
    (c, signal) => c.get("/stock-movements", StockMovementPage, query, { signal }),
    true,
    undefined,
    { keepPrevious: page !== undefined },
  );
}

export function useStockLevels(storeId: string | null = null, page?: PageAsked) {
  const query = { ...(page ?? all), ...(storeId === null ? {} : { storeId }) };
  return useScopedQuery(
    (s) => queryKeys.m57.stockLevels(s, storeId, page),
    (c, signal) => c.get("/stock-levels", StockLevelPage, query, { signal }),
    true,
    undefined,
    { keepPrevious: page !== undefined },
  );
}

/** One page of the asset register, if wanted of one kind or in one state only. */
export interface AssetsAsked extends PageAsked {
  readonly category?: AssetCategory;
  readonly status?: AssetStatus;
}

export function useAssets(page?: AssetsAsked) {
  return useScopedQuery(
    (s) => queryKeys.m57.assets(s, page),
    (c, signal) => c.get("/assets", AssetPage, { ...(page ?? all) }, { signal }),
    true,
    undefined,
    { keepPrevious: page !== undefined },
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

export function useStockReorderSuggestions(storeId: string | null = null, page?: PageAsked) {
  const query = { ...(page ?? all), ...(storeId === null ? {} : { storeId }) };
  return useScopedQuery(
    (s) => queryKeys.m57.stockReorderSuggestions(s, storeId, page),
    (c, signal) =>
      c.get("/stock-reorder-suggestions", StockReorderSuggestionPage, query, { signal }),
    true,
    undefined,
    { keepPrevious: page !== undefined },
  );
}

const movementKeys = (s: KeyScope): QueryKey[] => [
  queryKeys.m57.stockMovements(s, null, null).slice(0, -2),
  queryKeys.m57.stockLevels(s, null).slice(0, -1),
];
const countKeys = (s: KeyScope): QueryKey[] => [queryKeys.m57.stockCounts(s, null).slice(0, -1)];
const lineKeys = (s: KeyScope): QueryKey[] => [queryKeys.m57.stockCountLines(s, null).slice(0, -1)];

function useStockInvalidation(keys: (s: KeyScope) => QueryKey[]) {
  const { scope } = useServices();
  const qc = useQueryClient();
  return async () => {
    if (scope) {
      await Promise.all(keys(scope).map((queryKey) => qc.invalidateQueries({ queryKey })));
    }
  };
}

export function useRecordStockMovement() {
  const invalidate = useStockInvalidation(movementKeys);
  return useOutboxMutation<StockMovementInput, StockMovement>({
    moduleId: "M57",
    operation: "stock.movement",
    mergeRule: "lww-audited",
    send: async (client, input, key) => {
      const movement = await client.send("POST", "/stock-movements", input, StockMovementSchema, {
        headers: idempotencyHeaders(key),
      });
      await invalidate();
      return movement;
    },
  });
}

export function useRecordStockCountLine() {
  const invalidate = useStockInvalidation(lineKeys);
  return useOutboxMutation<StockCountLineInput, StockCountLine>({
    moduleId: "M57",
    operation: "stock.countLine",
    mergeRule: "lww-audited",
    send: async (client, input, key) => {
      const line = await client.send("POST", "/stock-count-lines", input, StockCountLineSchema, {
        headers: idempotencyHeaders(key),
      });
      await invalidate();
      return line;
    },
  });
}

function useOnlineStockWrite<Vars, Input, Output>(
  target: (vars: Vars) => { path: string; input: Input },
  schema: z.ZodType<Output>,
  keys: (s: KeyScope) => QueryKey[],
) {
  const { client, scope } = useServices();
  const invalidate = useStockInvalidation(keys);
  return useMutation({
    networkMode: "always",
    retry: false,
    mutationFn: async (vars: Vars) => {
      if (!scope) throw new Error("Sign in before writing");
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        throw new Error("Connect to save");
      }
      const { path, input } = target(vars);
      const data = await client.send("POST", path, input, schema, {
        headers: idempotencyHeaders(globalThis.crypto.randomUUID()),
      });
      await invalidate();
      return data;
    },
  });
}

export function useCreateStockCount() {
  return useOnlineStockWrite(
    (input: StockCountInput) => ({ path: "/stock-counts", input }),
    StockCountSchema,
    countKeys,
  );
}

export function useSetStockCountStatus() {
  return useOnlineStockWrite(
    ({ stockCountId, input }: { stockCountId: string; input: StockCountStatusInput }) => ({
      path: `/stock-counts/${encodeURIComponent(stockCountId)}/status`,
      input,
    }),
    StockCountSchema,
    (s) => [...countKeys(s), ...movementKeys(s)],
  );
}

export function useDecideReorderSuggestion() {
  return useOnlineStockWrite(
    ({ suggestionId, input }: { suggestionId: string; input: StockReorderDecisionInput }) => ({
      path: `/stock-reorder-suggestions/${encodeURIComponent(suggestionId)}/decision`,
      input,
    }),
    StockReorderSuggestionSchema,
    (s) => [queryKeys.m57.stockReorderSuggestions(s, null).slice(0, -1)],
  );
}

export function useSetAssetStatus() {
  return useOnlineStockWrite(
    ({ assetId, input }: { assetId: string; input: AssetStatusInput }) => ({
      path: `/assets/${encodeURIComponent(assetId)}/status`,
      input,
    }),
    AssetSchema,
    (s) => [
      queryKeys.m57.assets(s).slice(0, -1),
      queryKeys.m57.assetDepreciations(s, null).slice(0, -1),
    ],
  );
}
