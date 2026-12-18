import { PosSaleSchema, type PosSaleInput } from "@nexus/contracts";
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
    dailyLimit: null,
    weeklyLimit: null,
    blockedCategories: ["canteen" as const],
  };
  mockDb.spendingLimits.push(limit);
  expect((await post(sale)).status).toBe(409);
  mockDb.spendingLimits.pop();
  mockDb.spendingLimits.push({ ...limit, blockedCategories: [], dailyLimit: 1 });
  expect((await post(sale)).status).toBe(409);
  mockDb.spendingLimits.pop();
  mockDb.spendingLimits.push({ ...limit, blockedCategories: [], weeklyLimit: 1 });
  expect((await post(sale)).status).toBe(409);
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
