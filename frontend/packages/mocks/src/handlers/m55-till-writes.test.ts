import { ShopSaleSchema } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { CAMPUS, TENANT, USER } from "../fixtures";
import { SHOP_VARIANT as V } from "../fixtures/ids-stage6-shop";
import { server } from "../node";

const tenantId = TENANT.riverside;
function write(body: unknown, userId: string = USER.rvHelen) {
  return fetch("http://localhost/api/v1/shop-sales", {
    method: "POST",
    headers: {
      [MOCK_HEADER.tenant]: tenantId,
      [MOCK_HEADER.user]: userId,
      "Content-Type": "application/json",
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

it("posts a wallet sale once and limits refunds to the original quantities and wallet", async () => {
  const variant = mockDb.shopVariants.find((row) => row.id === V.rvWorkbookBookOne);
  if (!variant) throw new Error("Missing variant");
  const wallet = mockDb.wallets.find(
    (row) => row.tenantId === tenantId && row.currency === variant.currency,
  );
  if (!wallet) throw new Error("Missing wallet");
  wallet.status = "active";
  wallet.balance = 10000;
  const sale = {
    campusId: CAMPUS.riversideNorth,
    kind: "sale",
    returnsSaleId: null,
    lines: [{ variantId: variant.id, quantity: 2, unitPrice: 100 }],
    total: 200,
    currency: variant.currency,
    payment: "wallet",
    walletId: wallet.id,
    at: new Date().toISOString(),
    clientId: crypto.randomUUID(),
    deviceId: "dev-shop-test",
  };
  const count = mockDb.walletEntries.length;
  const audit = mockDb.auditEvents.length;
  const response = await write(sale);
  expect(response.status).toBe(201);
  const row = ShopSaleSchema.parse(await response.json());
  expect(wallet.balance).toBe(9800);
  expect(mockDb.walletEntries.length).toBe(count + 1);
  expect((await write(sale)).status).toBe(200);
  expect((await write({ ...sale, deviceId: "another-device" })).status).toBe(409);
  expect(mockDb.walletEntries.length).toBe(count + 1);
  expect(mockDb.auditEvents.length).toBe(audit + 1);
  const refund = {
    ...sale,
    kind: "return",
    returnsSaleId: row.id,
    clientId: crypto.randomUUID(),
    lines: [{ ...sale.lines[0], quantity: -1 }],
    total: -100,
  };
  expect(
    (await write({ ...refund, lines: [{ ...sale.lines[0], quantity: -3 }], total: -300 })).status,
  ).toBe(409);
  expect((await write(refund)).status).toBe(201);
  expect(wallet.balance).toBe(9900);
  expect(mockDb.walletEntries.at(-1)?.kind).toBe("refund");
  expect(
    (
      await write({
        ...refund,
        clientId: crypto.randomUUID(),
        lines: [{ ...sale.lines[0], quantity: -2 }],
        total: -200,
      })
    ).status,
  ).toBe(409);
  expect((await write(sale, USER.rvTom)).status).toBe(403);
});
