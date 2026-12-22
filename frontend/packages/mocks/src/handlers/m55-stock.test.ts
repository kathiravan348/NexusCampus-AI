import { ShopSaleSchema, ShopOrderSchema } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { CAMPUS, TENANT, USER } from "../fixtures";
import { SHOP_VARIANT as V } from "../fixtures/ids-stage6-shop";
import { server } from "../node";
import { onHandAt } from "./m57";

const tenantId = TENANT.riverside;
function write(path: string, body: unknown, method = "POST") {
  return fetch(`http://localhost/api/v1${path}`, {
    method,
    headers: {
      [MOCK_HEADER.tenant]: tenantId,
      [MOCK_HEADER.user]: USER.rvHelen,
      "Content-Type": "application/json",
      "Idempotency-Key": crypto.randomUUID(),
    },
    body: JSON.stringify(body),
  });
}
beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

function setup() {
  const variant = mockDb.shopVariants.find((row) => row.id === V.rvWorkbookBookOne);
  const level = mockDb.stockLevels.find((row) => row.tenantId === tenantId);
  if (!variant || !level) throw new Error("Missing variant or stock level");
  variant.stockStoreId = level.storeId;
  variant.stockItemId = level.stockItemId;
  const store = mockDb.inventoryStores.find((row) => row.id === level.storeId);
  if (!store) throw new Error("Missing inventory store");
  store.active = false;
  level.onHand = 5;
  const stock = () => onHandAt(tenantId, level.storeId, level.stockItemId);
  return { variant, stock };
}

it("sums till lines, replays once, returns stock and refuses a short wallet sale atomically", async () => {
  const { variant, stock } = setup();
  const wallet = mockDb.wallets.find(
    (row) => row.tenantId === tenantId && row.currency === variant.currency,
  );
  if (!wallet) throw new Error("Missing wallet");
  wallet.status = "active";
  wallet.balance = 10000;
  const line = { variantId: variant.id, quantity: 2, unitPrice: 100 };
  const sale = {
    campusId: CAMPUS.riversideNorth,
    kind: "sale",
    returnsSaleId: null,
    lines: [line, line],
    total: 400,
    currency: variant.currency,
    payment: "wallet",
    walletId: wallet.id,
    at: new Date(Date.now() + 240000).toISOString(),
    clientId: crypto.randomUUID(),
    deviceId: "dev-stock-test",
  };
  const count = mockDb.stockMovements.length;
  const response = await write("/shop-sales", sale);
  expect(response.status).toBe(201);
  const row = ShopSaleSchema.parse(await response.json());
  expect(stock()).toBe(1);
  expect(mockDb.stockMovements.slice(count)).toMatchObject([
    { kind: "issue", quantity: 4, reason: row.id },
  ]);
  expect((await write("/shop-sales", sale)).status).toBe(200);
  expect(stock()).toBe(1);
  expect(mockDb.stockMovements.length).toBe(count + 1);
  const before = [
    wallet.balance,
    mockDb.walletEntries.length,
    mockDb.shopSales.length,
    mockDb.auditEvents.length,
  ];
  expect((await write("/shop-sales", { ...sale, clientId: crypto.randomUUID() })).status).toBe(409);
  expect([
    wallet.balance,
    mockDb.walletEntries.length,
    mockDb.shopSales.length,
    mockDb.auditEvents.length,
  ]).toEqual(before);
  expect(stock()).toBe(1);
  expect(mockDb.stockMovements.length).toBe(count + 1);
  const refund = {
    ...sale,
    kind: "return",
    returnsSaleId: row.id,
    clientId: crypto.randomUUID(),
    lines: [{ ...line, quantity: -4 }],
    total: -400,
  };
  expect((await write("/shop-sales", refund)).status).toBe(201);
  expect(stock()).toBe(5);
  expect(mockDb.stockMovements.at(-1)).toMatchObject({ kind: "receipt", quantity: 4 });
  variant.stockStoreId = null;
  expect((await write("/shop-sales", { ...sale, clientId: crypto.randomUUID() })).status).toBe(201);
  expect(stock()).toBe(5);
  expect(mockDb.stockMovements.length).toBe(count + 2);
});

it("moves stock only at collection and leaves short orders ready", async () => {
  const { variant, stock } = setup();
  const body = {
    campusId: CAMPUS.riversideNorth,
    learnerId: null,
    lines: [{ variantId: variant.id, quantity: 3 }],
    payment: "cash_on_collection",
    providerReference: null,
  };
  async function place() {
    const response = await write("/shop-orders", body);
    expect(response.status).toBe(201);
    return ShopOrderSchema.parse(await response.json()).id;
  }
  const cancelled = await place();
  expect((await write(`/shop-orders/${cancelled}/cancel`, {})).status).toBe(200);
  const first = await place();
  const second = await place();
  for (const id of [first, second]) {
    expect((await write(`/shop-orders/${id}`, { status: "ready" }, "PATCH")).status).toBe(200);
  }
  expect(stock()).toBe(5);
  expect((await write(`/shop-orders/${first}`, { status: "collected" }, "PATCH")).status).toBe(200);
  expect(stock()).toBe(2);
  expect((await write(`/shop-orders/${second}`, { status: "collected" }, "PATCH")).status).toBe(
    409,
  );
  expect(stock()).toBe(2);
  expect(mockDb.shopOrders.find((row) => row.id === second)?.status).toBe("ready");
});
