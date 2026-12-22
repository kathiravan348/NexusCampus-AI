import { TripRefundRunSchema, type TripPayment } from "@nexus/contracts";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { MOCK_HEADER } from "../context";
import { mockDb, resetMockDb } from "../db";
import { LEARNER, TENANT, USER } from "../fixtures";
import { server } from "../node";

const tenantId = TENANT.riverside;
const manager = USER.rvHelen;

function call(path: string, user: string, body?: unknown) {
  return fetch(`http://localhost/api/v1${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      [MOCK_HEADER.tenant]: tenantId,
      [MOCK_HEADER.user]: user,
      "Content-Type": "application/json",
      "Idempotency-Key": crypto.randomUUID(),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

/** A cancelled trip: Oliver and Leo paid by wallet, a third learner online. */
function setup() {
  const trip = mockDb.trips.find(
    (row) => row.tenantId === tenantId && row.learnerIds.includes(LEARNER.rvOliver),
  )!;
  trip.status = "cancelled";
  const third = mockDb.learners.find(
    (row) => row.tenantId === tenantId && row.id !== LEARNER.rvOliver && row.id !== LEARNER.rvLeo,
  )!.id;
  trip.learnerIds = [LEARNER.rvOliver, LEARNER.rvLeo, third];
  mockDb.tripPayments = mockDb.tripPayments.filter((row) => row.tripId !== trip.id);
  const at = "2026-12-01T06:00:00Z";
  const wallets = [LEARNER.rvOliver, LEARNER.rvLeo].map((learnerId, index) => {
    const wallet = {
      ...mockDb.wallets.find((row) => row.tenantId === tenantId)!,
      id: `test-wallet-${index}`,
      balance: 900,
      currency: "INR",
    };
    mockDb.wallets.push(wallet);
    mockDb.walletEntries.push({
      id: `test-entry-${index}`,
      tenantId,
      walletId: wallet.id,
      kind: "purchase",
      amount: -100,
      currency: "INR",
      balanceAfter: 900,
      sourceModule: "M66",
      sourceRefId: `test-payment-${index}`,
      reversesEntryId: null,
      at,
      recordedByStaffProfileId: null,
      clientId: null,
      deviceId: null,
    });
    pay(index, learnerId, { method: "wallet", walletEntryId: `test-entry-${index}` });
    return wallet;
  });
  pay(2, third, { method: "online", providerReference: "test-reference" });
  function pay(index: number, learnerId: string, changes: Partial<TripPayment>) {
    mockDb.tripPayments.push({
      id: `test-payment-${index}`,
      tenantId,
      tripId: trip.id,
      learnerId,
      amount: 100,
      currency: "INR",
      method: "wallet",
      walletEntryId: null,
      providerReference: null,
      waivedByStaffProfileId: null,
      at,
      ...changes,
    });
  }
  return { trip, wallets, third, path: `/trips/${trip.id}/refunds` };
}

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
});
afterAll(() => server.close());

it("refunds each wallet payment once and counts online payments", async () => {
  const { path, wallets } = setup();
  wallets[0]!.status = "frozen";
  const response = await call(path, manager, {});
  expect(response.status).toBe(200);
  const run = TripRefundRunSchema.parse(await response.json());
  expect(run.refunds.map((row) => row.tripPaymentId)).toEqual(["test-payment-0", "test-payment-1"]);
  expect(run.otherPaymentCount).toBe(1);
  expect(wallets.map((row) => row.balance)).toEqual([1000, 1000]);
  const audits = mockDb.auditEvents.filter((row) => row.targetType === "tripRefund");
  expect(audits.map((row) => row.targetId)).toEqual(run.refunds.map((row) => row.id));

  expect(await (await call(path, manager, {})).json()).toEqual(run);
  expect(wallets.map((row) => row.balance)).toEqual([1000, 1000]);
  expect(mockDb.tripRefunds).toHaveLength(2);
});

it("refuses other statuses, other tenants and users without manage", async () => {
  const { trip, path } = setup();
  expect((await call(path, USER.rvTom, {})).status).toBe(403);
  expect((await call(path, USER.rvGrace, {})).status).toBe(403);
  expect((await call("/trips/missing/refunds", manager, {})).status).toBe(404);
  trip.status = "confirmed";
  expect((await call(path, manager, {})).status).toBe(409);
  expect(mockDb.tripRefunds).toHaveLength(0);
});

it("shows a family only its own learners' refunds", async () => {
  const { trip, path } = setup();
  await call(path, manager, {});
  const learners = async (user: string) => {
    const response = await call(`/trip-refunds?tripId=${trip.id}`, user);
    expect(response.status).toBe(200);
    const page = (await response.json()) as { items: { learnerId: string }[] };
    return page.items.map((row) => row.learnerId);
  };
  expect(await learners(manager)).toEqual([LEARNER.rvOliver, LEARNER.rvLeo]);
  expect(await learners(USER.rvGrace)).toEqual([LEARNER.rvOliver]);
});

it("takes no payment for a cancelled trip", async () => {
  const { trip, third } = setup();
  mockDb.tripPayments = mockDb.tripPayments.filter((row) => row.learnerId !== third);
  const body = { tripId: trip.id, learnerId: third, method: "waived", providerReference: null };
  expect((await call("/trip-payments", manager, body)).status).toBe(409);
});
