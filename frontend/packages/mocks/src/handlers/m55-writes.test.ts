import { ShopOrderSchema, ShopProductSchema, ShopVariantSchema } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { CAMPUS, TENANT, USER } from "../fixtures";
import { LEARNER } from "../fixtures/ids-stage3";
import { SHOP_VARIANT as V, RESTOCK_SUGGESTION as R } from "../fixtures/ids-stage6-shop";
import { server } from "../node";

const tenantId = TENANT.riverside;
function write(
  path: string,
  body: unknown,
  userId: string = USER.rvHelen,
  method = "POST",
  key = crypto.randomUUID(),
) {
  return fetch(`http://localhost/api/v1${path}`, {
    method,
    headers: {
      [MOCK_HEADER.tenant]: tenantId,
      [MOCK_HEADER.user]: userId,
      "Content-Type": "application/json",
      "Idempotency-Key": key,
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

const product = {
  campusId: null,
  name: "Test workbook",
  category: "books",
  gradeLevels: [],
  active: true,
};
const variant = {
  label: "Book",
  sku: "TEST-578",
  currency: "GBP",
  price: 100,
  stockItemId: null,
  active: true,
};
const order = {
  campusId: CAMPUS.riversideNorth,
  learnerId: LEARNER.rvOliver,
  lines: [{ variantId: V.rvWorkbookBookOne, quantity: 1 }],
  payment: "cash_on_collection",
  providerReference: null,
};

it("creates, replays and deactivates catalog records and decides restock", async () => {
  const key = crypto.randomUUID();
  const count = mockDb.auditEvents.length;
  const first = await write("/shop-products", product, USER.rvHelen, "POST", key);
  expect(first.status).toBe(201);
  const row = ShopProductSchema.parse(await first.json());
  const replay = await write("/shop-products", product, USER.rvHelen, "POST", key);
  expect(replay.status).toBe(200);
  expect(await replay.json()).toEqual(row);
  expect(mockDb.auditEvents.length).toBe(count + 1);
  expect(mockDb.auditEvents.at(-1)?.changes).toEqual(
    Object.keys(product).map((field) => ({ field, sensitive: false })),
  );
  const path = `/shop-products/${row.id}/variants`;
  const created = await write(path, variant);
  expect(created.status).toBe(201);
  const item = ShopVariantSchema.parse(await created.json());
  expect((await write(path, variant)).status).toBe(409);
  expect(
    (await write(`/shop-variants/${item.id}`, { active: false }, USER.rvHelen, "PATCH")).status,
  ).toBe(200);
  expect(
    (await write(`/shop-products/${row.id}`, { active: false }, USER.rvHelen, "PATCH")).status,
  ).toBe(200);
  const decide = `/restock-suggestions/${R.rvPending}/decide`;
  expect((await write(decide, { decision: "accepted" })).status).toBe(200);
  expect((await write(decide, { decision: "accepted" })).status).toBe(409);
});

it("scopes, masks and transitions orders", async () => {
  expect(
    (await write("/shop-orders", { ...order, learnerId: LEARNER.rvLeo }, USER.rvGrace)).status,
  ).toBe(404);
  const created = await write("/shop-orders", order, USER.rvGrace);
  expect(created.status).toBe(201);
  const row = ShopOrderSchema.parse(await created.json());
  expect((await write(`/shop-orders/${row.id}/cancel`, {}, USER.rvGrace)).status).toBe(200);
  const online = await write(
    "/shop-orders",
    {
      ...order,
      payment: "online",
      providerReference: "private-reference",
    },
    USER.rvGrace,
  );
  expect(online.status).toBe(201);
  const paid = await online.json();
  expect(paid.providerReference).toBeNull();
  expect(mockDb.shopOrders.find((o) => o.id === paid.id)?.providerReference).toBe(
    "private-reference",
  );
  const path = `/shop-orders/${paid.id}`;
  expect((await write(path, { status: "ready" }, USER.rvHelen, "PATCH")).status).toBe(200);
  expect((await write(path, { status: "collected" }, USER.rvHelen, "PATCH")).status).toBe(200);
  expect((await write(path, { status: "ready" }, USER.rvHelen, "PATCH")).status).toBe(409);
  expect(JSON.stringify(mockDb.auditEvents)).not.toContain("private-reference");
  const invalid = await write(
    "/shop-orders",
    {
      ...order,
      payment: "cash_on_collection",
      providerReference: "private-reference",
      total: 1234567,
    },
    USER.rvGrace,
  );
  expect(invalid.status).toBe(422);
  const error = await invalid.text();
  expect(error).not.toContain("private-reference");
  expect(error).not.toContain("1234567");
});

it("debits and refunds a learner wallet, rejecting frozen and short balances", async () => {
  const learner = mockDb.learners.find((row) => row.id === order.learnerId);
  const profile = mockDb.roleProfiles.find(
    (row) => row.personId === learner?.personId && row.kind === "learner",
  );
  const wallet = mockDb.wallets.find((row) => row.holderRefId === profile?.id);
  const item = mockDb.shopVariants.find((row) => row.id === V.rvWorkbookBookOne);
  if (!wallet || !item) throw new Error("Missing wallet or variant");
  wallet.balance = item.price * 2;
  const body = { ...order, payment: "wallet" };
  wallet.status = "frozen";
  const count = mockDb.walletEntries.length;
  expect((await write("/shop-orders", body, USER.rvGrace)).status).toBe(409);
  wallet.status = "active";
  wallet.balance = 0;
  expect((await write("/shop-orders", body, USER.rvGrace)).status).toBe(409);
  expect(mockDb.walletEntries.length).toBe(count);
  wallet.balance = item.price * 2;
  const response = await write("/shop-orders", body, USER.rvGrace);
  expect(response.status).toBe(201);
  const row = ShopOrderSchema.parse(await response.json());
  expect(row.status).toBe("paid");
  expect(wallet.balance).toBe(item.price);
  expect(mockDb.walletEntries.at(-1)?.kind).toBe("purchase");
  expect((await write(`/shop-orders/${row.id}/cancel`, {})).status).toBe(200);
  expect(wallet.balance).toBe(item.price * 2);
  expect(mockDb.walletEntries.at(-1)?.kind).toBe("refund");
});

it("checks permissions and entitlement before invalid bodies", async () => {
  const routes = [
    ["/shop-products", "POST"],
    ["/shop-products/missing", "PATCH"],
    ["/shop-products/missing/variants", "POST"],
    ["/shop-variants/missing", "PATCH"],
    ["/shop-orders", "POST"],
    ["/shop-orders/missing/cancel", "POST"],
    ["/shop-orders/missing", "PATCH"],
    ["/restock-suggestions/missing/decide", "POST"],
  ] as const;
  for (const [path, method] of routes) {
    expect((await write(path, {}, USER.rvTom, method)).status).toBe(403);
  }
  mockDb.entitlements = mockDb.entitlements.filter(
    (row) => row.tenantId !== tenantId || row.moduleId !== "M55",
  );
  expect((await write("/shop-products", product)).status).toBe(403);
});

it("links and unlinks stock stores with tenant, active and item checks", async () => {
  const productResponse = await write("/shop-products", product);
  const row = ShopProductSchema.parse(await productResponse.json());
  const path = `/shop-products/${row.id}/variants`;
  const item = mockDb.stockItems.find((value) => value.tenantId === tenantId)!;
  const store = mockDb.inventoryStores.find(
    (value) => value.tenantId === tenantId && value.active,
  )!;
  const other = mockDb.inventoryStores.find((value) => value.tenantId !== tenantId)!;
  const linkedInput = { ...variant, stockItemId: item.id, stockStoreId: store.id };
  const created = await write(path, linkedInput);
  expect(created.status).toBe(201);
  const linked = ShopVariantSchema.parse(await created.json());
  expect(linked.stockStoreId).toBe(store.id);
  const patchPath = `/shop-variants/${linked.id}`;
  const patch = (stockStoreId: string | null, userId: string = USER.rvHelen) =>
    write(patchPath, { stockStoreId }, userId, "PATCH");
  expect((await patch(null)).status).toBe(200);
  expect(mockDb.shopVariants.find((value) => value.id === linked.id)?.stockStoreId).toBeNull();
  expect((await patch(store.id)).status).toBe(200);
  expect(mockDb.auditEvents.at(-1)?.changes).toEqual([{ field: "stockStoreId", sensitive: false }]);
  expect((await patch(null, USER.rvGrace)).status).toBe(403);
  const foreign = await patch(other.id);
  expect(foreign.status).toBe(422);
  expect(await foreign.text()).toContain("stockStoreId");
  store.active = false;
  const inactive = await patch(store.id);
  expect(inactive.status).toBe(422);
  expect(await inactive.text()).toContain("stockStoreId");
  store.active = true;
  const noItem = await write(path, { ...variant, sku: "TEST-NO-ITEM", stockStoreId: store.id });
  expect(noItem.status).toBe(422);
  expect(await noItem.text()).toContain("stockStoreId");
  expect(mockDb.shopVariants.find((value) => value.id === linked.id)?.stockStoreId).toBe(store.id);
});
