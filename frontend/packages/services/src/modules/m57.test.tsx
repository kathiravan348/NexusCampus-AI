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
import { useIsRestoring } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  useAsset,
  useAssetAuditLines,
  useAssetAudits,
  useAssetDepreciations,
  useAssets,
  useCreateStockCount,
  useDecideReorderSuggestion,
  useInventoryStores,
  useRecordStockCountLine,
  useRecordStockMovement,
  useSetAssetStatus,
  useSetStockCountStatus,
  useStockCountLines,
  useStockCounts,
  useStockItems,
  useStockLevels,
  useStockMovements,
  useStockReorderSuggestions,
} from "../index";
import { ADMIN, freshDb, server, signInAs, startMockServer, wrapper } from "../test-utils";

startMockServer();
afterEach(() => {
  vi.restoreAllMocks();
  resetMockDb();
});

it("queues both L2 writes and flushes each once on reconnect", async () => {
  signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
  const db = freshDb();
  let online = true;
  vi.spyOn(navigator, "onLine", "get").mockImplementation(() => online);
  const { result } = renderHook(
    () => ({
      create: useCreateStockCount(),
      status: useSetStockCountStatus(),
      movement: useRecordStockMovement(),
      line: useRecordStockCountLine(),
      movements: useStockMovements(),
      lines: useStockCountLines(),
    }),
    { wrapper: wrapper({ db }) },
  );
  const storeId = INVENTORY_STORE.rvNorth;
  const stockItemId = STOCK_ITEM.rvPaper;
  let stockCountId = "";
  await act(async () => {
    const count = await result.current.create.mutateAsync({ storeId, scheduledOn: "2026-11-21" });
    stockCountId = count.id;
    await result.current.status.mutateAsync({
      stockCountId,
      input: { status: "counting" },
    });
  });
  await waitFor(() => expect(result.current.movements.data?.total).toBe(4), { timeout: 5000 });
  const requests: string[] = [];
  const track = ({ request }: { request: Request }) => {
    if (request.method === "POST") requests.push(new URL(request.url).pathname);
  };
  server.events.on("request:start", track);
  try {
    online = false;
    const occurredAt = "2026-11-20T10:00:00Z";
    const movement = {
      clientId: crypto.randomUUID(),
      storeId,
      stockItemId,
      kind: "receipt" as const,
      quantity: 2,
      counterpartStoreId: null,
      issuedToStaffProfileId: null,
      reason: null,
      occurredAt,
    };
    const line = {
      clientId: crypto.randomUUID(),
      stockCountId,
      stockItemId,
      countedQuantity: 11,
      note: "Counted during inventory",
      countedAt: occurredAt,
    };
    await act(async () => {
      expect((await result.current.movement.mutateAsync(movement)).queued).toBe(true);
      expect((await result.current.line.mutateAsync(line)).queued).toBe(true);
    });
    expect((await db.outbox.toArray()).map((row) => row.operation).sort()).toEqual([
      "stock.countLine",
      "stock.movement",
    ]);
    expect(requests).toEqual([]);

    online = true;
    window.dispatchEvent(new Event("online"));
    await waitFor(
      async () => {
        expect(await db.outbox.toArray()).toHaveLength(0);
        expect(
          result.current.movements.data?.items.some((row) => row.clientId === movement.clientId),
        ).toBe(true);
        expect(result.current.lines.data?.items.some((row) => row.clientId === line.clientId)).toBe(
          true,
        );
      },
      { timeout: 5000 },
    );
    expect(requests.sort()).toEqual(["/api/v1/stock-count-lines", "/api/v1/stock-movements"]);
  } finally {
    server.events.removeListener("request:start", track);
  }
});

it("fails all four online-only mutations offline without posting or queuing", async () => {
  signInAs({ ...ADMIN, tenantId: TENANT.riverside, userId: USER.rvHelen });
  const db = freshDb();
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  const { result } = renderHook(
    () => ({
      create: useCreateStockCount(),
      status: useSetStockCountStatus(),
      decide: useDecideReorderSuggestion(),
      asset: useSetAssetStatus(),
      restoring: useIsRestoring(),
    }),
    { wrapper: wrapper({ db }) },
  );
  await waitFor(() => expect(result.current.restoring).toBe(false), { timeout: 5000 });
  const requests = vi.fn();
  server.events.on("request:start", requests);
  try {
    await act(async () => {
      const hooks = result.current;
      await expect(
        hooks.create.mutateAsync({ storeId: INVENTORY_STORE.rvNorth, scheduledOn: "2026-11-21" }),
      ).rejects.toThrow("Connect to save");
      await expect(
        hooks.status.mutateAsync({
          stockCountId: STOCK_COUNT.rvSubmitted,
          input: { status: "approved" },
        }),
      ).rejects.toThrow("Connect to save");
      await expect(
        hooks.decide.mutateAsync({
          suggestionId: "srs_example",
          input: { decision: "accepted", decidedQuantity: null },
        }),
      ).rejects.toThrow("Connect to save");
      await expect(
        hooks.asset.mutateAsync({
          assetId: ASSET.rvProjector,
          input: { status: "lost", disposedOn: null },
        }),
      ).rejects.toThrow("Connect to save");
    });
    expect(requests).not.toHaveBeenCalled();
    expect(await db.outbox.toArray()).toHaveLength(0);
  } finally {
    server.events.removeListener("request:start", requests);
  }
});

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
