import {
  PosSaleRefundSchema,
  type PosSale,
  type PosSaleInput,
  type PosSaleRefundInput,
} from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT, USER } from "../fixtures";
import { server } from "../node";

const tenantId = TENANT.riverside;
const API = "http://localhost/api/v1";
const DAY = 24 * 60 * 60 * 1000;

function call(path: string, body?: unknown, user: string = USER.rvHelen, key?: string) {
  return fetch(API + path, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      [MOCK_HEADER.tenant]: tenantId,
      [MOCK_HEADER.user]: user,
      "Content-Type": "application/json",
      "Idempotency-Key": key ?? crypto.randomUUID(),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
const refund = (sale: PosSale, body: PosSaleRefundInput, key?: string) =>
  call(`/pos-sales/${sale.id}/refunds`, body, USER.rvHelen, key);

function setup() {
  const wallet = mockDb.wallets.find(
    (row) => row.tenantId === tenantId && row.holderKind === "learner" && row.balance > 300,
  )!;
  const item = mockDb.menuItems.find((row) => row.tenantId === tenantId && row.active)!;
  item.allergenTags = [];
  mockDb.spendingLimits = mockDb.spendingLimits.filter((row) => row.walletId !== wallet.id);
  const line = { itemId: item.id, quantity: 1, unitPrice: 100 };
  const sell = async (changes: Partial<PosSaleInput> = {}, status = 201): Promise<PosSale> => {
    const response = await call("/pos-sales", {
      campusId: mockDb.campuses.find((row) => row.tenantId === tenantId)!.id,
      buyerKind: "learner",
      buyerRefId: wallet.holderRefId,
      lines: [{ ...line, quantity: 2 }],
      total: 200,
      currency: wallet.currency,
      payment: "wallet",
      at: new Date().toISOString(),
      clientId: crypto.randomUUID(),
      deviceId: "till-test",
      overrideReason: null,
      ...changes,
    });
    expect(response.status).toBe(status);
    return (await response.json()) as PosSale;
  };
  return { wallet, line, sell };
}
const one = (line: PosSale["lines"][number]): PosSaleRefundInput => ({
  kind: "refund",
  reason: "wrong_item",
  lines: [line],
});
const VOID: PosSaleRefundInput = { kind: "void", reason: "duplicate" };
const CASH = { payment: "cash", buyerKind: "guest", buyerRefId: null } as const;

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

it("refunds some items to the wallet that paid and never more than was sold", async () => {
  const { wallet, line, sell } = setup();
  const sale = await sell();
  const before = wallet.balance;
  const key = crypto.randomUUID();
  const response = await refund(sale, one(line), key);
  expect(response.status).toBe(201);
  const row = PosSaleRefundSchema.parse(await response.json());
  expect(wallet.balance).toBe(before + 100);
  const entries = mockDb.walletEntries.filter((entry) => entry.sourceRefId === row.id);
  expect(entries.map((entry) => [entry.id, entry.kind, entry.amount])).toEqual([
    [row.walletEntryId, "refund", 100],
  ]);
  expect(mockDb.posSales.find((stored) => stored.id === sale.id)).toEqual(sale);
  const audit = mockDb.auditEvents.filter((event) => event.targetId === row.id);
  expect(audit.map((event) => event.targetType)).toEqual(["posSaleRefund"]);

  expect(await (await refund(sale, one(line), key)).json()).toEqual(row);
  expect(mockDb.posSaleRefunds).toHaveLength(1);
  expect((await refund(sale, one({ ...line, quantity: 2 }))).status).toBe(409);
  expect((await refund(sale, one({ ...line, unitPrice: 99 }))).status).toBe(409);
  expect((await refund(sale, VOID)).status).toBe(409);
  expect((await refund(sale, one(line))).status).toBe(201);
  expect(wallet.balance).toBe(before + 200);
});

it("voids a whole sale once, on its own day", async () => {
  const { wallet, line, sell } = setup();
  const sale = await sell();
  wallet.status = "frozen";
  const before = wallet.balance;
  const row = PosSaleRefundSchema.parse(await (await refund(sale, VOID)).json());
  expect(row.lines).toEqual(sale.lines);
  expect(wallet.balance).toBe(before + 200);
  expect((await refund(sale, VOID)).status).toBe(409);
  expect((await refund(sale, one(line))).status).toBe(409);
  wallet.status = "active";
  const old = await sell({ at: new Date(Date.now() - 2 * DAY).toISOString() });
  expect((await refund(old, VOID)).status).toBe(409);
  expect((await refund(old, one(line))).status).toBe(201);
});

it("posts no wallet entry for cash and lets a meal plan sale only be voided", async () => {
  const { wallet, line, sell } = setup();
  const cash = await sell(CASH);
  const entries = mockDb.walletEntries.length;
  const row = PosSaleRefundSchema.parse(await (await refund(cash, one(line))).json());
  expect(row.walletEntryId).toBeNull();
  const plan: PosSale = {
    ...cash,
    id: "test-plan-sale",
    clientId: crypto.randomUUID(),
    buyerKind: "learner",
    buyerRefId: wallet.holderRefId,
    payment: "meal_plan",
  };
  mockDb.posSales.push(plan);
  expect((await refund(plan, one(line))).status).toBe(409);
  expect((await refund(plan, VOID)).status).toBe(201);
  expect(mockDb.walletEntries).toHaveLength(entries);
});

it("gives a same-day refund back to the daily limit", async () => {
  const { wallet, line, sell } = setup();
  mockDb.walletEntries = mockDb.walletEntries.filter((entry) => entry.walletId !== wallet.id);
  mockDb.spendingLimits.push({
    id: "test-limit",
    tenantId,
    walletId: wallet.id,
    currency: wallet.currency,
    setByGuardianPersonId: "guardian",
    updatedAt: new Date().toISOString(),
    dailyLimit: 200,
    weeklyLimit: null,
    blockedCategories: [],
  });
  const sale = await sell();
  await sell({ lines: [line], total: 100 }, 409);
  expect((await refund(sale, one(line))).status).toBe(201);
  await sell({ lines: [line], total: 100 });
});

it("guards, scopes and lists refunds", async () => {
  const { line, sell } = setup();
  const sale = await sell(CASH);
  const path = `/pos-sales/${sale.id}/refunds`;
  expect((await call(path, VOID, USER.rvTom)).status).toBe(403);
  expect((await call("/pos-sales/missing/refunds", VOID)).status).toBe(404);
  const foreign = mockDb.posSales.find((row) => row.tenantId !== tenantId)!;
  expect((await refund(foreign, VOID)).status).toBe(404);
  expect((await call(path, { ...VOID, lines: [line] })).status).toBe(422);
  expect((await call(path, { kind: "refund", reason: "other", lines: [line, line] })).status).toBe(
    422,
  );
  expect((await refund(sale, one(line))).status).toBe(201);
  const total = async (query: string) =>
    ((await (await call(`/pos-sale-refunds${query}`)).json()) as { total: number }).total;
  expect(await total(`?saleId=${sale.id}`)).toBe(1);
  expect(await total("?saleId=other")).toBe(0);
  expect((await call("/pos-sale-refunds", undefined, USER.rvTom)).status).toBe(403);
});
