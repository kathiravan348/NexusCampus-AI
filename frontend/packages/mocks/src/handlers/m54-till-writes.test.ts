import { PosSaleSchema, type PosSaleInput, type PreOrder } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { TENANT, USER } from "../fixtures";
import { server } from "../node";

const tenantId = TENANT.riverside;
function setup() {
  const wallet = mockDb.wallets.find(
    (row) => row.tenantId === tenantId && row.holderKind === "learner" && row.balance > 100,
  )!;
  const campus = mockDb.campuses.find((row) => row.tenantId === tenantId)!;
  const item = mockDb.menuItems.find((row) => row.tenantId === tenantId && row.active)!;
  item.allergenTags = [];
  const sale: PosSaleInput = {
    campusId: campus.id,
    buyerKind: "learner",
    buyerRefId: wallet.holderRefId,
    lines: [{ itemId: item.id, quantity: 1, unitPrice: 100 }],
    total: 100,
    currency: wallet.currency,
    payment: "wallet",
    at: new Date().toISOString(),
    clientId: crypto.randomUUID(),
    deviceId: "till-test",
    overrideReason: null,
  };
  mockDb.spendingLimits = mockDb.spendingLimits.filter((row) => row.walletId !== wallet.id);
  return { wallet, sale, item };
}
function post(sale: PosSaleInput) {
  return fetch("http://localhost/api/v1/pos-sales", {
    method: "POST",
    headers: {
      [MOCK_HEADER.tenant]: tenantId,
      [MOCK_HEADER.user]: USER.rvHelen,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(sale),
  });
}

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

it("debits once and replays only on the same device", async () => {
  const { wallet, sale } = setup();
  const before = wallet.balance;
  const response = await post(sale);
  expect(response.status).toBe(201);
  const row = PosSaleSchema.parse(await response.json());
  expect(wallet.balance).toBe(before - sale.total);
  expect((await post(sale)).status).toBe(200);
  expect((await post({ ...sale, deviceId: "other-till" })).status).toBe(409);
  expect(mockDb.walletEntries.filter((entry) => entry.sourceRefId === row.id)).toEqual([
    expect.objectContaining({ kind: "purchase", amount: -sale.total, clientId: sale.clientId }),
  ]);
  expect(wallet.balance).toBe(before - sale.total);
});

it("rejects blocked categories and daily or weekly limits", async () => {
  const { wallet, sale } = setup();
  const limit = {
    id: "test-limit",
    tenantId,
    walletId: wallet.id,
    currency: wallet.currency,
    setByGuardianPersonId: "guardian",
    updatedAt: sale.at,
    dailyLimit: null as number | null,
    weeklyLimit: null as number | null,
    blockedCategories: [] as "canteen"[],
  };
  const refused = async (reason: string, rule: Partial<typeof limit>) => {
    mockDb.spendingLimits.push({ ...limit, blockedCategories: [], ...rule });
    const response = await post(sale);
    expect(response.status).toBe(409);
    expect((await response.json()).error.details).toEqual([
      { path: "spending_limit", message: reason },
    ]);
    mockDb.spendingLimits.pop();
  };
  const entries = mockDb.walletEntries.length;
  await refused("blocked", { blockedCategories: ["canteen"] });
  await refused("daily", { dailyLimit: 1 });
  await refused("weekly", { weeklyLimit: 1 });
  expect(mockDb.walletEntries).toHaveLength(entries);
});

function learnerOf(sale: PosSaleInput) {
  const profile = mockDb.roleProfiles.find((row) => row.id === sale.buyerRefId)!;
  return mockDb.learners.find(
    (row) => row.tenantId === tenantId && row.personId === profile.personId,
  )!;
}

it.each(["severe", "anaphylaxis"] as const)("lets nobody confirm a %s match", async (severity) => {
  const { sale, item, wallet } = setup();
  const before = { sales: mockDb.posSales.length, balance: wallet.balance };
  mockDb.allergies.push(
    ...[
      { id: "test-mild", severity: "mild" as const },
      { id: "test-serious", severity },
    ].map((row) => ({
      ...mockDb.allergies[0]!,
      ...row,
      tenantId,
      learnerId: learnerOf(sale).id,
      allergenTags: ["eggs" as const],
    })),
  );
  item.allergenTags = ["eggs"];
  const refused = await post({ ...sale, overrideReason: "Nurse agreed" });
  expect(refused.status).toBe(409);
  const body = await refused.text();
  expect(JSON.parse(body)).toMatchObject({ error: { details: [{ path: "allergy_block" }] } });
  expect(body).not.toMatch(/egg|severe|anaphylaxis/i);
  expect({ sales: mockDb.posSales.length, balance: wallet.balance }).toEqual(before);
});

it("requires an audited allergy override", async () => {
  const { wallet, sale, item } = setup();
  const profile = mockDb.roleProfiles.find((row) => row.id === wallet.holderRefId)!;
  const learner = mockDb.learners.find(
    (row) => row.tenantId === tenantId && row.personId === profile.personId,
  )!;
  const allergy = mockDb.allergies.find(
    (row) =>
      row.tenantId === tenantId && row.learnerId === learner.id && row.allergenTags.length > 0,
  );
  const tag = allergy?.allergenTags[0] ?? "peanuts";
  if (!allergy)
    mockDb.allergies.push({
      ...mockDb.allergies[0]!,
      id: "test-allergy",
      tenantId,
      learnerId: learner.id,
      allergenTags: [tag],
    });
  item.allergenTags = [tag];
  const refused = await post(sale);
  expect(refused.status).toBe(409);
  expect(await refused.text()).not.toContain(tag);
  const reason = "Checked with staff";
  const accepted = await post({ ...sale, overrideReason: reason });
  expect(accepted.status).toBe(201);
  const row = PosSaleSchema.parse(await accepted.json());
  const audits = mockDb.auditEvents.filter((event) => event.targetId === row.id);
  expect(audits).toHaveLength(2);
  expect(audits.find((event) => event.action === "m54.allergy.override")?.changes).toEqual([
    { field: "allergyOverride", sensitive: false },
  ]);
  expect(JSON.stringify(audits)).not.toContain(reason);
});

function placeOrder(sale: PosSaleInput) {
  const profile = mockDb.roleProfiles.find((row) => row.id === sale.buyerRefId)!;
  const learner = mockDb.learners.find(
    (row) => row.tenantId === tenantId && row.personId === profile.personId,
  )!;
  mockDb.allergies = mockDb.allergies.filter((row) => row.learnerId !== learner.id);
  const menu = mockDb.dailyMenus.find((row) => row.tenantId === tenantId)!;
  menu.campusId = sale.campusId;
  const order: PreOrder = {
    id: "test-pre-order",
    tenantId,
    learnerId: learner.id,
    dailyMenuId: menu.id,
    itemIds: [sale.lines[0]!.itemId],
    status: "placed",
    placedByPersonId: profile.personId,
    createdAt: "2026-01-05T08:00:00Z",
    updatedAt: "2026-01-05T08:00:00Z",
  };
  mockDb.preOrders.push(order);
  return { order, learner, menu, collect: { ...sale, preOrderId: order.id } };
}
const statusOf = (id: string) => mockDb.preOrders.find((row) => row.id === id)?.status;

it("collects the buyer's pre-order once and audits both rows", async () => {
  const { order, collect } = placeOrder(setup().sale);
  const response = await post(collect);
  expect(response.status).toBe(201);
  const row = PosSaleSchema.parse(await response.json());
  expect(statusOf(order.id)).toBe("collected");
  const audits = mockDb.auditEvents.filter(
    (event) => event.targetId === row.id || event.targetId === order.id,
  );
  expect(audits.map(({ targetType, action }) => [targetType, action]).sort()).toEqual([
    ["posSale", "m54.pos.sell"],
    ["preOrder", "m54.pos.sell"],
  ]);
  expect((await post(collect)).status).toBe(200);
  const sales = mockDb.posSales.length;
  expect((await post({ ...collect, clientId: crypto.randomUUID() })).status).toBe(409);
  expect(mockDb.posSales).toHaveLength(sales);
});

it("leaves the pre-order placed when the sale is refused", async () => {
  const { sale, item, wallet } = setup();
  const { order, learner, menu, collect } = placeOrder(sale);
  const sales = mockDb.posSales.length;
  const refused = async (status: number) => {
    expect((await post(collect)).status).toBe(status);
    expect(mockDb.posSales).toHaveLength(sales);
  };
  const { campusId } = menu;
  menu.campusId = "other-campus";
  await refused(409);
  menu.campusId = campusId;
  order.status = "cancelled";
  await refused(409);
  order.status = "placed";
  order.learnerId = mockDb.learners.find(
    (row) => row.tenantId === tenantId && row.id !== learner.id,
  )!.id;
  await refused(404);
  order.learnerId = learner.id;
  order.tenantId = TENANT.northbridge;
  await refused(404);
  order.tenantId = tenantId;
  mockDb.spendingLimits.push({
    id: "test-limit",
    tenantId,
    walletId: wallet.id,
    currency: wallet.currency,
    setByGuardianPersonId: "guardian",
    updatedAt: sale.at,
    dailyLimit: 1,
    weeklyLimit: null,
    blockedCategories: [],
  });
  await refused(409);
  mockDb.spendingLimits.pop();
  item.allergenTags = ["peanuts"];
  mockDb.allergies.push({
    ...mockDb.allergies[0]!,
    id: "test-allergy",
    tenantId,
    learnerId: learner.id,
    allergenTags: ["peanuts"],
  });
  await refused(409);
  expect(statusOf(order.id)).toBe("placed");
});
