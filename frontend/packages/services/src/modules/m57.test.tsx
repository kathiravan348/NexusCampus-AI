import {
  ASSET,
  ASSET_AUDIT,
  INVENTORY_STORE,
  STOCK_COUNT,
  STOCK_ITEM,
  TENANT,
  USER,
  resetMockDb,
} from "@nexus/mocks";
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import {
  useAsset,
  useAssetAuditLines,
  useAssetAudits,
  useAssetDepreciations,
  useAssets,
  useInventoryStores,
  useStockCountLines,
  useStockCounts,
  useStockItems,
  useStockLevels,
  useStockMovements,
  useStockReorderSuggestions,
} from "../index";
import { ADMIN, freshDb, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => resetMockDb());

describe("M57 hooks", () => {
  it("loads all M57 inventory and asset hooks for Riverside admin", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
    const { result } = renderHook(
      () => ({
        stores: useInventoryStores(),
        items: useStockItems(),
        movements: useStockMovements(),
        movementsByStore: useStockMovements(INVENTORY_STORE.rvNorth),
        movementsByItem: useStockMovements(null, STOCK_ITEM.rvPaper),
        movementsBoth: useStockMovements(INVENTORY_STORE.rvSouth, STOCK_ITEM.rvPaper),
        levels: useStockLevels(),
        levelsByStore: useStockLevels(INVENTORY_STORE.rvNorth),
        assets: useAssets(),
        asset: useAsset(ASSET.rvProjector),
        noAsset: useAsset(null),
        depreciations: useAssetDepreciations(),
        depreciationsByAsset: useAssetDepreciations(ASSET.rvProjector),
        counts: useStockCounts(),
        countsByStore: useStockCounts(INVENTORY_STORE.rvNorth),
        countLines: useStockCountLines(),
        countLinesByCount: useStockCountLines(STOCK_COUNT.rvSubmitted),
        audits: useAssetAudits(),
        auditLines: useAssetAuditLines(),
        auditLinesByAudit: useAssetAuditLines(ASSET_AUDIT.rvMain),
        reorders: useStockReorderSuggestions(),
        reordersByStore: useStockReorderSuggestions(INVENTORY_STORE.rvNorth),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(
      () => {
        const r = result.current;
        expect(r.stores.data?.total).toBe(2);
        expect(r.items.data?.total).toBe(1);
        expect(r.movements.data?.total).toBe(4);
        expect(r.movementsByStore.data?.items).toHaveLength(3);
        expect(r.movementsByItem.data?.items).toHaveLength(4);
        expect(r.movementsBoth.data?.items).toHaveLength(1);
        expect(r.levels.data?.total).toBe(2);
        expect(r.levelsByStore.data?.items).toHaveLength(1);
        expect(r.assets.data?.total).toBe(2);
        expect(r.asset.data?.id).toBe(ASSET.rvProjector);
        expect(r.noAsset.fetchStatus).toBe("idle");
        expect(r.depreciations.data?.total).toBe(1);
        expect(r.depreciationsByAsset.data?.items).toHaveLength(1);
        expect(r.counts.data?.total).toBe(1);
        expect(r.countsByStore.data?.items).toHaveLength(1);
        expect(r.countLines.data?.total).toBe(1);
        expect(r.countLinesByCount.data?.items).toHaveLength(1);
        expect(r.audits.data?.total).toBe(1);
        expect(r.auditLines.data?.total).toBe(1);
        expect(r.auditLinesByAudit.data?.items).toHaveLength(1);
        expect(r.reorders.data?.total).toBe(1);
        expect(r.reordersByStore.data?.items).toHaveLength(1);
      },
      { timeout: 5000 },
    );
  });

  it("loads the read hooks for a Riverside teacher", async () => {
    signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvTom });
    const { result } = renderHook(
      () => ({
        stores: useInventoryStores(),
        items: useStockItems(),
        movements: useStockMovements(),
        levels: useStockLevels(),
        assets: useAssets(),
        asset: useAsset(ASSET.rvProjector),
        counts: useStockCounts(),
        countLines: useStockCountLines(),
        audits: useAssetAudits(),
        auditLines: useAssetAuditLines(),
      }),
      { wrapper: wrapper({ db: freshDb() }) },
    );

    await waitFor(() => {
      const r = result.current;
      expect(r.stores.data?.total).toBe(2);
      expect(r.items.data?.total).toBe(1);
      expect(r.movements.data?.total).toBe(4);
      expect(r.levels.data?.total).toBe(2);
      expect(r.assets.data?.total).toBe(2);
      expect(r.asset.data?.id).toBe(ASSET.rvProjector);
      expect(r.counts.data?.total).toBe(1);
      expect(r.countLines.data?.total).toBe(1);
      expect(r.audits.data?.total).toBe(1);
      expect(r.auditLines.data?.total).toBe(1);
    });
  });
});
