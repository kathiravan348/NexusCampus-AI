import {
  ApiErrorSchema,
  StockCountSchema,
  StockMovementSchema,
  type StockMovementInput,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import {
  ASSET,
  INVENTORY_STORE,
  STOCK_ITEM,
  STOCK_REORDER_SUGGESTION,
  TENANT,
  USER,
} from "../fixtures";
import { server } from "../node";

const { rvNorth, rvSouth } = INVENTORY_STORE;
const at = "2026-11-20T10:00:00Z";
const secretText = "Inventory note supplied by the requester";
const stock = (storeId: string = rvNorth) =>
  mockDb.stockLevels.find(
    (row) => row.storeId === storeId && row.stockItemId === STOCK_ITEM.rvPaper,
  )?.onHand ?? 0;
const movement = (overrides: Partial<StockMovementInput> = {}): StockMovementInput => ({
  clientId: crypto.randomUUID(),
  storeId: rvNorth,
  stockItemId: STOCK_ITEM.rvPaper,
  kind: "receipt",
  quantity: 2,
  counterpartStoreId: null,
  issuedToStaffProfileId: null,
  reason: null,
  occurredAt: at,
  ...overrides,
});

function post(
  path: string,
  body: unknown,
  userId: string = USER.rvHelen,
  key: string = crypto.randomUUID(),
  tenantId: string = TENANT.riverside,
) {
  return fetch("http://localhost/api/v1" + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      [MOCK_HEADER.tenant]: tenantId,
      [MOCK_HEADER.user]: userId,
      "Idempotency-Key": key,
    },
    body: JSON.stringify(body),
  });
}

async function expectField(response: Response, path: string) {
  expect(response.status).toBe(422);
  const body = ApiErrorSchema.parse(await response.json());
  expect(body.error.details).toContainEqual({ path, message: "Invalid inventory field" });
  expect(JSON.stringify(body)).not.toContain(secretText);
}

async function createCount() {
  const response = await post("/stock-counts", { storeId: rvNorth, scheduledOn: "2026-11-21" });
  expect(response.status).toBe(201);
  const count = StockCountSchema.parse(await response.json());
  expect(count.status).toBe("planned");
  return count;
}

const statusPath = (id: string) => "/stock-counts/" + id + "/status";
const line = (stockCountId: string, countedQuantity: number) => ({
  clientId: crypto.randomUUID(),
  stockCountId,
  stockItemId: STOCK_ITEM.rvPaper,
  countedQuantity,
  note: secretText,
  countedAt: at,
});

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

describe("M57 inventory writes", () => {
  it("records a receipt once across concurrent same-key and client-id retries", async () => {
    const input = movement();
    const opening = stock();
    const before = mockDb.stockMovements.length;
    const key = crypto.randomUUID();
    const [first, sameKey] = await Promise.all([
      post("/stock-movements", input, USER.rvHelen, key),
      post("/stock-movements", input, USER.rvHelen, key),
    ]);
    expect(first.status).toBe(201);
    expect(sameKey.status).toBe(201);
    const row = StockMovementSchema.parse(await first.json());
    expect(await sameKey.json()).toEqual(row);
    const otherKey = await post("/stock-movements", input);
    expect(otherKey.status).toBe(200);
    expect(await otherKey.json()).toEqual(row);
    expect(mockDb.stockMovements).toHaveLength(before + 1);
    expect(stock()).toBe(opening + 2);
  });

  it("transfers stock as paired movements and rejects negative source balances", async () => {
    const opening = stock();
    const destination = stock(rvSouth);
    for (const input of [
      movement({ kind: "issue", quantity: opening + 1 }),
      movement({ kind: "adjustment", quantity: -opening - 1, reason: secretText }),
      movement({ kind: "transfer_out", quantity: opening + 1, counterpartStoreId: rvSouth }),
    ]) {
      const rejected = await post("/stock-movements", input);
      expect(rejected.status).toBe(409);
      expect(await rejected.text()).not.toContain(secretText);
    }
    const transfer = await post(
      "/stock-movements",
      movement({ kind: "transfer_out", counterpartStoreId: rvSouth }),
    );
    expect(transfer.status).toBe(201);
    const outbound = StockMovementSchema.parse(await transfer.json());
    const inbound = StockMovementSchema.parse(mockDb.stockMovements.at(-1));
    expect(inbound).toMatchObject({
      kind: "transfer_in",
      storeId: rvSouth,
      counterpartStoreId: rvNorth,
      quantity: outbound.quantity,
      occurredAt: outbound.occurredAt,
    });
    expect(inbound.clientId).not.toBe(outbound.clientId);
    expect(stock()).toBe(opening - 2);
    expect(stock(rvSouth)).toBe(destination + 2);
    for (const storeId of [rvNorth, rvSouth]) {
      const item = mockDb.stockItems.find((row) => row.id === STOCK_ITEM.rvPaper);
      expect(mockDb.stockLevels.find((row) => row.storeId === storeId)?.belowReorder).toBe(
        stock(storeId) < (item?.reorderLevel ?? 0),
      );
    }
  });

  it("rejects invalid movement inputs and cross-tenant references with field paths", async () => {
    await expectField(await post("/stock-movements", movement({ kind: "adjustment" })), "reason");
    await expectField(
      await post("/stock-movements", { ...movement(), kind: "transfer_in", reason: secretText }),
      "kind",
    );
    await expectField(
      await post("/stock-movements", movement({ storeId: INVENTORY_STORE.lsMain })),
      "storeId",
    );
    await expectField(
      await post("/stock-movements", movement({ occurredAt: "9999-01-01T00:00:00Z" })),
      "occurredAt",
    );
  });

  it("lets a counter record and submit, and a manager apply a single correction", async () => {
    const { id } = await createCount();
    const path = statusPath(id);
    const opening = stock();
    expect((await post(path, { status: "counting" }, USER.rvTom)).status).toBe(200);
    const input = line(id, opening + 3);
    await expectField(
      await post("/stock-count-lines", { ...input, note: null }, USER.rvTom),
      "note",
    );
    const recorded = await post("/stock-count-lines", input, USER.rvTom);
    expect(recorded.status).toBe(201);
    expect(await recorded.json()).toMatchObject({ expectedQuantity: opening, variance: 3 });
    expect((await post("/stock-count-lines", line(id, opening), USER.rvTom)).status).toBe(409);
    expect((await post(path, { status: "submitted" }, USER.rvTom)).status).toBe(200);
    expect((await post("/stock-count-lines", input, USER.rvTom)).status).toBe(200);
    expect((await post(path, { status: "approved" }, USER.rvTom)).status).toBe(403);

    const before = mockDb.stockMovements.length;
    const key = crypto.randomUUID();
    const approved = await post(path, { status: "approved" }, USER.rvHelen, key);
    expect(approved.status).toBe(200);
    expect(StockCountSchema.parse(await approved.json()).status).toBe("approved");
    expect((await post(path, { status: "approved" }, USER.rvHelen, key)).status).toBe(200);
    expect(mockDb.stockMovements).toHaveLength(before + 1);
    expect(mockDb.stockMovements.at(-1)).toMatchObject({
      kind: "count_correction",
      quantity: 3,
      reason: "count",
    });
    expect(stock()).toBe(opening + 3);
  });

  it("prevents managers from approving their own count and permits cancellation from counting", async () => {
    const submitted = await createCount();
    const path = statusPath(submitted.id);
    expect((await post(path, { status: "counting" })).status).toBe(200);
    expect((await post(path, { status: "submitted" })).status).toBe(200);
    expect((await post(path, { status: "approved" })).status).toBe(409);
    expect((await post(path, { status: "cancelled" })).status).toBe(409);

    const counting = statusPath((await createCount()).id);
    expect((await post(counting, { status: "counting" })).status).toBe(200);
    expect((await post(counting, { status: "cancelled" }, USER.rvTom)).status).toBe(403);
    expect((await post(counting, { status: "cancelled" })).status).toBe(200);
    expect((await post(counting, { status: "counting" })).status).toBe(409);
  });

  it("saves only the person's reorder decision and makes disposal final", async () => {
    const path = "/stock-reorder-suggestions/" + STOCK_REORDER_SUGGESTION.lsPaint + "/decision";
    const decide = (decidedQuantity: number | null) =>
      post(
        path,
        { decision: "edited", decidedQuantity },
        USER.lsPriya,
        crypto.randomUUID(),
        TENANT.littleSteps,
      );
    const requisitions = mockDb.purchaseRequisitions.length;
    const movements = mockDb.stockMovements.length;
    await expectField(await decide(null), "decidedQuantity");
    const saved = await decide(12);
    expect(saved.status).toBe(200);
    expect(await saved.json()).toMatchObject({ decision: "edited", decidedQuantity: 12 });
    expect((await decide(13)).status).toBe(409);
    expect(mockDb.purchaseRequisitions).toHaveLength(requisitions);
    expect(mockDb.stockMovements).toHaveLength(movements);

    const assetPath = "/assets/" + ASSET.rvProjector + "/status";
    expect((await post(assetPath, { status: "disposed", disposedOn: "2026-11-21" })).status).toBe(
      200,
    );
    expect((await post(assetPath, { status: "in_store", disposedOn: null })).status).toBe(409);
    expect(
      (
        await post("/assets/" + ASSET.nbCentrifuge + "/status", {
          status: "lost",
          disposedOn: null,
        })
      ).status,
    ).toBe(404);
  });

  it("denies every write to guardians and learners and checks module entitlement", async () => {
    const paths = [
      "/stock-movements",
      "/stock-counts",
      statusPath("str_none"),
      "/stock-count-lines",
      "/stock-reorder-suggestions/unknown/decision",
      "/assets/unknown/status",
    ];
    for (const path of paths) {
      for (const user of [USER.rvGrace, USER.rvOliver]) {
        expect((await post(path, { note: secretText }, user)).status).toBe(403);
      }
    }
    const entitlement = mockDb.entitlements.findIndex(
      (row) => row.tenantId === TENANT.riverside && row.moduleId === "M57",
    );
    expect(entitlement).toBeGreaterThanOrEqual(0);
    mockDb.entitlements.splice(entitlement, 1);
    const response = await post("/stock-movements", movement());
    expect(response.status).toBe(403);
    expect(ApiErrorSchema.parse(await response.json()).error.code).toBe("module_disabled");
  });
});
