import type { TripPayment } from "@nexus/contracts";
import { LEARNER, mockDb, resetMockDb, TENANT, USER } from "@nexus/mocks";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, it, vi, type MockInstance } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const T = { timeout: 5000 } as const;
const tenantId = TENANT.riverside;
const OPEN = "Refund wallet payments";
let online: MockInstance<() => boolean>;
let fetchSpy: MockInstance<typeof fetch>;

beforeAll(async () => {
  await MODULES.find((m) => m.moduleId === "M66")?.load();
}, 20_000);
beforeEach(() => {
  online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  fetchSpy = vi.spyOn(globalThis, "fetch");
});
afterEach(() => {
  setOnline(true);
  online.mockRestore();
  fetchSpy.mockRestore();
  resetMockDb();
});

function setOnline(value: boolean) {
  online.mockReturnValue(value);
  act(() => window.dispatchEvent(new Event(value ? "online" : "offline")));
}

/** A cancelled trip with two wallet payments and one online payment, and a second trip. */
function setup() {
  const base = mockDb.trips.find((row) => row.tenantId === tenantId)!;
  const grace = mockDb.users.find((row) => row.id === USER.rvGrace)!.personId;
  const children = mockDb.guardianRelationships
    .filter((row) => row.guardianPersonId === grace)
    .map((row) => row.learnerPersonId);
  const third = mockDb.learners.find(
    (row) =>
      row.tenantId === tenantId &&
      ![LEARNER.rvOliver, LEARNER.rvLeo].includes(row.id as never) &&
      !children.includes(row.personId),
  )!.id;
  const learnerIds = [LEARNER.rvOliver, LEARNER.rvLeo, third];
  const trip = { ...base, id: "trip-off", title: "Harbour visit", status: "cancelled" as const };
  mockDb.trips = [
    { ...trip, learnerIds },
    { ...base, id: "trip-on", status: "confirmed" },
  ];
  mockDb.tripPayments = [];
  const pay = (tripId: string, index: number, changes: Partial<TripPayment>) =>
    mockDb.tripPayments.push({
      id: `${tripId}-pay-${index}`,
      tenantId,
      tripId,
      learnerId: learnerIds[index]!,
      amount: 800,
      currency: "USD",
      method: "wallet",
      walletEntryId: null,
      providerReference: null,
      waivedByStaffProfileId: null,
      at: "2026-12-01T06:00:00Z",
      ...changes,
    });
  const wallet = mockDb.wallets.find((row) => row.tenantId === tenantId)!;
  learnerIds.slice(0, 2).forEach((_, index) => {
    const walletId = `wallet-refund-${index}`;
    const entryId = `ledger-entry-${index}`;
    mockDb.wallets.push({ ...wallet, id: walletId, balance: 100, currency: "USD" });
    mockDb.walletEntries.push({
      ...mockDb.walletEntries[0]!,
      id: entryId,
      tenantId,
      walletId,
      kind: "purchase",
      amount: -800,
      currency: "USD",
      balanceAfter: 100,
    });
    pay("trip-off", index, { walletEntryId: entryId });
  });
  pay("trip-off", 2, { method: "online", providerReference: "provider-ref-77" });
  pay("trip-on", 0, { walletEntryId: "ledger-entry-other" });
}

async function openPayments(role: "admin" | "guardian" = "admin") {
  const as =
    role === "guardian"
      ? { ...persona(tenantId, role), userId: USER.rvGrace }
      : persona(tenantId, role);
  renderApp("/campus/trips", { as, modules: MODULES });
  fireEvent.mouseDown(await screen.findByRole("tab", { name: "Payments" }, T));
  return screen.findByRole("list", { name: "Payments" }, T);
}

const filter = (value: string) =>
  fireEvent.change(screen.getByLabelText("Trip"), { target: { value } });
const refunds = () =>
  fetchSpy.mock.calls.filter(([request]) =>
    (request instanceof Request ? request.url : String(request)).endsWith("/refunds"),
  ).length;
const noButton = () => expect(screen.queryByRole("button", { name: OPEN })).toBeNull();

async function openDialog() {
  fireEvent.click(await screen.findByRole("button", { name: OPEN }, T));
  return screen.findByRole("dialog", { name: OPEN }, T);
}

it("refunds the wallet payments of a cancelled trip once", async () => {
  setup();
  await openPayments();
  await waitFor(() => expect(screen.getAllByRole("option").length).toBeGreaterThan(2), T);
  noButton();
  filter("trip-on");
  await waitFor(
    () =>
      expect(
        within(screen.getByRole("list", { name: "Payments" })).getAllByRole("listitem"),
      ).toHaveLength(1),
    T,
  );
  noButton();
  filter("trip-off");
  let dialog = await openDialog();
  expect(within(dialog).getByText("Harbour visit")).toBeVisible();
  expect(within(dialog).getByText("2 wallet payments will be refunded in full")).toBeVisible();
  expect(within(dialog).getByText(/^Total: .*16\.00/)).toBeVisible();
  expect(
    within(dialog).getByText("1 online payment must be refunded with the payment provider"),
  ).toBeVisible();
  fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  expect(refunds()).toBe(0);

  dialog = await openDialog();
  fireEvent.click(within(dialog).getByRole("button", { name: "Refund" }));
  expect(await screen.findByText("2 payments refunded", {}, T)).toBeVisible();
  await waitFor(() => expect(screen.getAllByText("Refunded")).toHaveLength(2), T);
  await waitFor(noButton, T);
  expect(refunds()).toBe(1);
  expect(mockDb.tripRefunds).toHaveLength(2);
  expect(document.body.innerHTML).not.toMatch(/ledger-entry|provider-ref|wallet-entry/);
});

it("explains a conflict and is disabled offline", async () => {
  setup();
  await openPayments();
  await waitFor(() => expect(screen.getAllByRole("option").length).toBeGreaterThan(2), T);
  filter("trip-off");
  const dialog = await openDialog();
  mockDb.trips.find((row) => row.id === "trip-off")!.status = "confirmed";
  fireEvent.click(within(dialog).getByRole("button", { name: "Refund" }));
  expect(
    await within(dialog).findByText(
      "Only a cancelled trip can be refunded — refresh and try again",
      {},
      T,
    ),
  ).toBeVisible();
  fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  setOnline(false);
  expect(await screen.findByRole("button", { name: OPEN }, T)).toBeDisabled();
  expect(screen.getByText("Needs a connection")).toBeVisible();
});

it("shows a guardian the badge on their own learner's payment and no button", async () => {
  setup();
  mockDb.tripRefunds = [0, 1].map((index) => ({
    id: `trip-refund-${index}`,
    tenantId,
    tripId: "trip-off",
    tripPaymentId: `trip-off-pay-${index}`,
    learnerId: [LEARNER.rvOliver, LEARNER.rvLeo][index]!,
    amount: 800,
    currency: "USD",
    walletEntryId: `ledger-entry-back-${index}`,
    recordedByStaffProfileId: "staff-test",
    at: "2026-12-02T06:00:00Z",
  }));
  await openPayments("guardian");
  await waitFor(() => expect(screen.getAllByRole("option").length).toBeGreaterThan(1), T);
  filter("trip-off");
  expect(await screen.findAllByText("Refunded", {}, T)).toHaveLength(1);
  await waitFor(
    () =>
      expect(
        within(screen.getByRole("list", { name: "Payments" })).getAllByRole("listitem"),
      ).toHaveLength(1),
    T,
  );
  noButton();
  expect(document.body.innerHTML).not.toMatch(/ledger-entry|staff-test/);
});
