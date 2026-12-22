import { ShopSaleSchema } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { CAMPUS, TENANT, USER } from "../fixtures";
import { LEARNER } from "../fixtures/ids-stage3";
import { SHOP_VARIANT as V } from "../fixtures/ids-stage6-shop";
import { server } from "../node";

const tenantId = TENANT.riverside;
function write(path: string, body: unknown) {
  return fetch("http://localhost/api/v1/" + path, {
    method: "POST",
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

it("enforces wallet limits on sales and orders, allowing returns and replays", async () => {
  const learner = mockDb.learners.find((row) => row.id === LEARNER.rvOliver);
  const profile = mockDb.roleProfiles.find(
    (row) => row.personId === learner?.personId && row.kind === "learner",
  );
  const wallet = mockDb.wallets.find((row) => row.holderRefId === profile?.id);
  if (!wallet) throw new Error("Missing wallet");
  wallet.status = "active";
  wallet.balance = 10000;
  mockDb.spendingLimits = mockDb.spendingLimits.filter((row) => row.walletId !== wallet.id);
  mockDb.walletEntries = mockDb.walletEntries.filter((row) => row.walletId !== wallet.id);
  const body = {
    campusId: CAMPUS.riversideNorth,
    kind: "sale",
    returnsSaleId: null,
    lines: [{ variantId: V.rvWorkbookBookOne, quantity: 2, unitPrice: 100 }],
    total: 200,
    currency: wallet.currency,
    payment: "wallet",
    walletId: wallet.id,
    at: "2025-01-09T12:00:00.000Z",
    deviceId: "test-limit",
  };
  const sell = (changes = {}) =>
    write("shop-sales", { ...body, clientId: crypto.randomUUID(), ...changes });
  const limit = {
    id: "test-limit",
    walletId: wallet.id,
    tenantId,
    setByGuardianPersonId: "test-guardian",
    currency: wallet.currency,
    dailyLimit: 300 as number | null,
    weeklyLimit: null as number | null,
    blockedCategories: [] as "store"[],
    updatedAt: body.at,
  };
  const counts = () => [
    mockDb.shopSales.length,
    mockDb.walletEntries.length,
    mockDb.shopOrders.length,
    mockDb.auditEvents.length,
  ];
  async function rejected(reason: string) {
    const before = counts();
    const response = await sell();
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error: { details: [{ path: "spending_limit", message: reason }] },
    });
    expect(counts()).toEqual(before);
  }

  expect((await sell({ at: "2025-01-08T12:00:00.000Z" })).status).toBe(201);
  mockDb.spendingLimits.push(limit);
  const clientId = crypto.randomUUID();
  const response = await sell({ clientId });
  expect(response.status).toBe(201);
  const sale = ShopSaleSchema.parse(await response.json());
  await rejected("daily");
  limit.dailyLimit = null;
  limit.weeklyLimit = 500;
  await rejected("weekly");
  limit.blockedCategories = ["store"];
  await rejected("blocked");
  expect((await sell({ clientId })).status).toBe(200);
  expect(
    (
      await sell({
        kind: "return",
        returnsSaleId: sale.id,
        lines: [{ variantId: V.rvWorkbookBookOne, quantity: -2, unitPrice: 100 }],
        total: -200,
      })
    ).status,
  ).toBe(201);
  limit.blockedCategories = [];
  limit.dailyLimit = 300;
  limit.weeklyLimit = null;
  expect((await sell()).status).toBe(201);
  limit.dailyLimit = 0;
  const before = counts();
  const order = await write("shop-orders", {
    campusId: CAMPUS.riversideNorth,
    learnerId: LEARNER.rvOliver,
    lines: [{ variantId: V.rvWorkbookBookOne, quantity: 1 }],
    payment: "wallet",
    providerReference: null,
  });
  expect(order.status).toBe(409);
  expect(await order.json()).toMatchObject({
    error: { details: [{ path: "spending_limit", message: "daily" }] },
  });
  expect(counts()).toEqual(before);
});
