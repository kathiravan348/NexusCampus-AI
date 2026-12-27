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
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import {
  ASSET,
  ASSET_AUDIT,
  INVENTORY_STORE,
  STOCK_COUNT,
  STOCK_ITEM,
  TENANT,
  USER,
} from "../fixtures";
import { server } from "../node";
import type { Parser } from "./route";

const rv = TENANT.riverside;
const ls = TENANT.littleSteps;

const READ_ROUTES: readonly [string, Parser<unknown>][] = [
  ["/inventory-stores", pageSchema(InventoryStoreSchema)],
  ["/stock-items", pageSchema(StockItemSchema)],
  ["/stock-movements", pageSchema(StockMovementSchema)],
  ["/stock-levels", pageSchema(StockLevelSchema)],
  ["/assets", pageSchema(AssetSchema)],
  [`/assets/${ASSET.rvProjector}`, AssetSchema],
  ["/stock-counts", pageSchema(StockCountSchema)],
  ["/stock-count-lines", pageSchema(StockCountLineSchema)],
  ["/asset-audits", pageSchema(AssetAuditSchema)],
  ["/asset-audit-lines", pageSchema(AssetAuditLineSchema)],
];

const MANAGE_ROUTES: readonly [string, Parser<unknown>][] = [
  ["/asset-depreciations", pageSchema(AssetDepreciationSchema)],
  ["/stock-reorder-suggestions", pageSchema(StockReorderSuggestionSchema)],
];

const ALL_ROUTES = [...READ_ROUTES, ...MANAGE_ROUTES] as const;

function get(path: string, userId: string = USER.rvHelen, tenantId: string = rv) {
  return fetch(`http://localhost/api/v1${path}`, {
    headers: { [MOCK_HEADER.tenant]: tenantId, [MOCK_HEADER.user]: userId },
  });
}

async function parse<T>(response: Response, schema: Parser<T>): Promise<T> {
  expect(response.status).toBe(200);
  return schema.parse(await response.json());
}

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M57 read handlers", () => {
  it("serves all M57 endpoints and narrows rows for every filter", async () => {
    const ofTenantRows = <T extends { tenantId: string }>(rows: readonly T[], tenantId: string) =>
      rows.filter((r) => r.tenantId === tenantId);

    const rvCases: readonly [string, Parser<{ items: unknown[] }>, readonly unknown[]][] = [
      [
        `/stock-movements?storeId=${INVENTORY_STORE.rvNorth}`,
        pageSchema(StockMovementSchema),
        ofTenantRows(mockDb.stockMovements, rv).filter(
          (r) => r.storeId === INVENTORY_STORE.rvNorth,
        ),
      ],
      [
        `/stock-movements?storeId=${INVENTORY_STORE.rvSouth}`,
        pageSchema(StockMovementSchema),
        ofTenantRows(mockDb.stockMovements, rv).filter(
          (r) => r.storeId === INVENTORY_STORE.rvSouth,
        ),
      ],
      [
        `/stock-levels?storeId=${INVENTORY_STORE.rvNorth}`,
        pageSchema(StockLevelSchema),
        ofTenantRows(mockDb.stockLevels, rv).filter((r) => r.storeId === INVENTORY_STORE.rvNorth),
      ],
      [
        `/stock-levels?storeId=${INVENTORY_STORE.rvSouth}`,
        pageSchema(StockLevelSchema),
        ofTenantRows(mockDb.stockLevels, rv).filter((r) => r.storeId === INVENTORY_STORE.rvSouth),
      ],
      [
        `/stock-counts?storeId=${INVENTORY_STORE.rvNorth}`,
        pageSchema(StockCountSchema),
        ofTenantRows(mockDb.stockCounts, rv).filter((r) => r.storeId === INVENTORY_STORE.rvNorth),
      ],
      [`/stock-counts?storeId=${INVENTORY_STORE.rvSouth}`, pageSchema(StockCountSchema), []],
      [
        `/stock-count-lines?stockCountId=${STOCK_COUNT.rvSubmitted}`,
        pageSchema(StockCountLineSchema),
        ofTenantRows(mockDb.stockCountLines, rv),
      ],
      [
        `/asset-audit-lines?assetAuditId=${ASSET_AUDIT.rvMain}`,
        pageSchema(AssetAuditLineSchema),
        ofTenantRows(mockDb.assetAuditLines, rv),
      ],
      [
        `/asset-depreciations?assetId=${ASSET.rvProjector}`,
        pageSchema(AssetDepreciationSchema),
        ofTenantRows(mockDb.assetDepreciations, rv),
      ],
      [`/asset-depreciations?assetId=${ASSET.rvGoal}`, pageSchema(AssetDepreciationSchema), []],
      [
        `/stock-reorder-suggestions?storeId=${INVENTORY_STORE.rvNorth}`,
        pageSchema(StockReorderSuggestionSchema),
        ofTenantRows(mockDb.stockReorderSuggestions, rv),
      ],
      [
        `/stock-reorder-suggestions?storeId=${INVENTORY_STORE.rvSouth}`,
        pageSchema(StockReorderSuggestionSchema),
        [],
      ],
    ];
    for (const [route, schema, expected] of rvCases) {
      const { items } = await parse(await get(route), schema);
      expect(items).toHaveLength(expected.length);
      expect(items).toEqual(expect.arrayContaining([...expected]));
    }

    const lsPaintMoves = await parse(
      await get(`/stock-movements?stockItemId=${STOCK_ITEM.lsPaint}`, USER.lsPriya, ls),
      pageSchema(StockMovementSchema),
    );
    expect(lsPaintMoves.items).toHaveLength(2);
    const lsBrushMoves = await parse(
      await get(
        `/stock-movements?storeId=${INVENTORY_STORE.lsMain}&stockItemId=${STOCK_ITEM.lsBrush}`,
        USER.lsPriya,
        ls,
      ),
      pageSchema(StockMovementSchema),
    );
    expect(lsBrushMoves.items).toHaveLength(1);
    const oneAsset = await parse(await get(`/assets/${ASSET.rvProjector}`), AssetSchema);
    expect(oneAsset.id).toBe(ASSET.rvProjector);
  });

  it("lists every M57 endpoint cleanly across all 5 demo tenants", async () => {
    const tenants = [
      {
        tenantId: TENANT.littleSteps,
        userId: USER.lsPriya,
        assetId: ASSET.lsShelf,
        totals: [1, 2, 3, 2, 1, 1, 2, 1, 1, 1, 1],
      },
      {
        tenantId: TENANT.riverside,
        userId: USER.rvHelen,
        assetId: ASSET.rvProjector,
        totals: [2, 1, 4, 2, 2, 1, 1, 1, 1, 1, 1],
      },
      {
        tenantId: TENANT.northbridge,
        userId: USER.nbRobert,
        assetId: ASSET.nbCentrifuge,
        totals: [1, 2, 3, 2, 2, 1, 1, 1, 1, 1, 1],
      },
      {
        tenantId: TENANT.apex,
        userId: USER.axKarthik,
        assetId: ASSET.axClassroom,
        totals: [1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1],
      },
      {
        tenantId: TENANT.harmony,
        userId: USER.hmWeiLing,
        assetId: ASSET.hmKeyboard,
        totals: [1, 1, 1, 1, 1, 1, 0, 1, 1, 1, 1],
      },
    ] as const;
    for (const { tenantId, userId, assetId, totals } of tenants) {
      const checks: readonly [string, Parser<{ total: number }>, number][] = [
        ["/inventory-stores", pageSchema(InventoryStoreSchema), totals[0]],
        ["/stock-items", pageSchema(StockItemSchema), totals[1]],
        ["/stock-movements", pageSchema(StockMovementSchema), totals[2]],
        ["/stock-levels", pageSchema(StockLevelSchema), totals[3]],
        ["/assets", pageSchema(AssetSchema), totals[4]],
        ["/stock-counts", pageSchema(StockCountSchema), totals[5]],
        ["/stock-count-lines", pageSchema(StockCountLineSchema), totals[6]],
        ["/asset-audits", pageSchema(AssetAuditSchema), totals[7]],
        ["/asset-audit-lines", pageSchema(AssetAuditLineSchema), totals[8]],
        ["/asset-depreciations", pageSchema(AssetDepreciationSchema), totals[9]],
        ["/stock-reorder-suggestions", pageSchema(StockReorderSuggestionSchema), totals[10]],
      ];
      for (const [route, schema, expected] of checks) {
        const page = await parse(await get(route, userId, tenantId), schema);
        expect(page.total).toBe(expected);
      }
      const asset = await parse(await get(`/assets/${assetId}`, userId, tenantId), AssetSchema);
      expect(asset.id).toBe(assetId);
    }
  });

  it("returns 404 without leaking names or notes for cross-tenant or unknown ids", async () => {
    const blockedRoutes = [
      `/assets/${ASSET.nbCentrifuge}`,
      "/assets/asset-unknown",
      `/stock-movements?storeId=${INVENTORY_STORE.nbMain}`,
      "/stock-movements?storeId=store-unknown",
      `/stock-movements?stockItemId=${STOCK_ITEM.nbCleaner}`,
      "/stock-movements?stockItemId=item-unknown",
      `/stock-levels?storeId=${INVENTORY_STORE.nbMain}`,
      `/stock-counts?storeId=${INVENTORY_STORE.nbMain}`,
      `/stock-count-lines?stockCountId=${STOCK_COUNT.nbCounting}`,
      `/asset-audit-lines?assetAuditId=${ASSET_AUDIT.nbMain}`,
      `/asset-depreciations?assetId=${ASSET.nbCentrifuge}`,
      `/stock-reorder-suggestions?storeId=${INVENTORY_STORE.nbMain}`,
    ];
    for (const route of blockedRoutes) {
      const res = await get(route);
      expect(res.status).toBe(404);
      const body = await res.json();
      expect(body).toMatchObject({ error: { code: "not_found" } });
      expect(JSON.stringify(body)).not.toMatch(
        /Centrifuge|Detergent|Clay|Science|Van|latch|leaked|recount/i,
      );
    }
  });

  it("allows teacher on the 10 read endpoints and denies manage endpoints", async () => {
    for (const [route, schema] of READ_ROUTES) {
      await parse(await get(route, USER.rvTom), schema);
    }
    for (const [route] of MANAGE_ROUTES) {
      const res = await get(route, USER.rvTom);
      expect(res.status).toBe(403);
      const body = await res.json();
      expect(body).toMatchObject({ error: { code: "forbidden" } });
      expect(JSON.stringify(body)).not.toMatch(/Projector|Paper|below|72000/i);
    }
  });

  it("denies guardian and learner with 403 on every M57 endpoint", async () => {
    for (const userId of [USER.rvGrace, USER.rvOliver]) {
      for (const [route] of ALL_ROUTES) {
        const res = await get(route, userId);
        expect(res.status).toBe(403);
        const body = await res.json();
        expect(body).toMatchObject({ error: { code: "forbidden" } });
        expect(JSON.stringify(body)).not.toMatch(/North|Projector|Paper|Cabinet/i);
      }
    }
  });

  it("returns 403 module_disabled when M57 is not entitled", async () => {
    mockDb.entitlements = mockDb.entitlements.filter(
      (row) => !(row.tenantId === rv && row.moduleId === "M57"),
    );
    for (const [route] of ALL_ROUTES) {
      const res = await get(route);
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: { code: "module_disabled" } });
    }
  });
});
