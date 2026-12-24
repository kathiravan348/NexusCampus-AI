import type { PreOrder } from "@nexus/contracts";
import { mockDb, resetMockDb, TENANT } from "@nexus/mocks";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, it, vi, type MockInstance } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const T = { timeout: 5000 } as const;
const tenantId = TENANT.northbridge;
const LABEL = "Pre-order to collect";
let online: ReturnType<typeof vi.spyOn>;
let fetchSpy: MockInstance<typeof fetch>;

beforeAll(async () => {
  await MODULES.find((m) => m.moduleId === "M54")?.load();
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

/** One learner card with a placed order, a second learner card without one, and a staff card. */
function setup() {
  const card = mockDb.campusCards.find(
    (row) => row.tenantId === tenantId && row.status === "active" && row.holderKind === "learner",
  )!;
  const learner = mockDb.learners.find((row) => row.roleProfileId === card.holderRefId)!;
  const other = mockDb.learners.find((row) => row.tenantId === tenantId && row.id !== learner.id)!;
  const staff = mockDb.roleProfiles.find(
    (row) => row.tenantId === tenantId && row.kind === "staff" && row.status === "active",
  )!;
  mockDb.campusCards = [
    ...mockDb.campusCards.filter((row) => row.tenantId !== tenantId),
    card,
    { ...card, id: "card-other", holderRefId: other.roleProfileId, cardNumberLast4: "1111" },
    {
      ...card,
      id: "card-staff",
      holderKind: "staff",
      holderRefId: staff.id,
      cardNumberLast4: "2222",
    },
  ];
  const wallet = mockDb.wallets.find((row) => row.holderRefId === card.holderRefId)!;
  Object.assign(wallet, { status: "active", balance: 500000 });
  mockDb.spendingLimits = mockDb.spendingLimits.filter((row) => row.walletId !== wallet.id);
  mockDb.allergies = mockDb.allergies.filter((row) => row.tenantId !== tenantId);
  const campusId = mockDb.campuses.find((row) => row.tenantId === tenantId)!.id;
  const menu = mockDb.dailyMenus.find((row) => row.tenantId === tenantId)!;
  menu.campusId = campusId;
  // Offline, the till sells a learner only items without listed allergens (NEX-788).
  for (const row of mockDb.menuItems) if (row.tenantId === tenantId) row.allergenTags = [];
  const item = mockDb.menuItems.find((row) => row.tenantId === tenantId && row.active)!;
  const order: PreOrder = {
    ...mockDb.preOrders.find((row) => row.tenantId === tenantId)!,
    id: "order-to-collect",
    learnerId: learner.id,
    dailyMenuId: menu.id,
    itemIds: [item.id],
    status: "placed",
  };
  mockDb.preOrders = [order];
  return { card, wallet, item, learner };
}

const order = () => mockDb.preOrders.find((row) => row.id === "order-to-collect")!;

function setOnline(value: boolean) {
  online.mockReturnValue(value);
  act(() => window.dispatchEvent(new Event(value ? "online" : "offline")));
}

function saleBodies() {
  return fetchSpy.mock.calls.flatMap(([request, init]) =>
    (request instanceof Request ? request.url : String(request)).endsWith("/pos-sales") &&
    init?.method === "POST"
      ? [JSON.parse(String(init.body)) as { preOrderId?: string }]
      : [],
  );
}

async function openTill() {
  const db = freshDb();
  await db.meta.put({ key: "deviceId", value: "dev-nb-till-01" });
  renderApp("/campus/canteen", { as: persona(tenantId, "admin"), modules: MODULES, db });
  fireEvent.mouseDown(await screen.findByRole("tab", { name: "Sales" }, T));
  return openDialog();
}

async function openDialog() {
  const open = await screen.findByRole("button", { name: "Record sale" }, T);
  await waitFor(() => expect(open).toBeEnabled(), T);
  fireEvent.click(open);
  const dialog = await screen.findByRole("dialog", { name: "Record till sale" }, T);
  await waitFor(
    () => expect(within(dialog).getByLabelText(/Buyer/).children.length).toBeGreaterThan(3),
    T,
  );
  await waitFor(
    () => expect(within(dialog).getByRole("button", { name: "Save sale" })).toBeEnabled(),
    T,
  );
  return dialog;
}

const change = (dialog: HTMLElement, label: RegExp | string, value: string) =>
  fireEvent.change(within(dialog).getByLabelText(label), { target: { value } });
const save = (dialog: HTMLElement) =>
  fireEvent.click(within(dialog).getByRole("button", { name: /[Ss]ave sale$/ }));

async function choose(dialog: HTMLElement, cardId: string) {
  change(dialog, /Buyer/, cardId);
  const field = await within(dialog).findByLabelText<HTMLSelectElement>(LABEL, {}, T);
  fireEvent.change(field, { target: { value: "order-to-collect" } });
  expect(field.value).toBe("order-to-collect");
  return field;
}

it("offers the order to its learner only, clears it with the buyer and collects it once", async () => {
  const { card, item } = setup();
  const dialog = await openTill();
  expect(within(dialog).queryByLabelText(LABEL)).toBeNull();
  const field = await choose(dialog, card.id);
  expect(field.options[1]!.textContent).toContain(item.name);

  for (const buyer of ["card-other", "card-staff", "guest"]) {
    change(dialog, /Buyer/, buyer);
    await waitFor(() => expect(within(dialog).queryByLabelText(LABEL)).toBeNull(), T);
  }
  change(dialog, /Buyer/, card.id);
  expect(await within(dialog).findByLabelText(LABEL, {}, T)).toHaveValue("");
  save(dialog);
  expect(await screen.findByText("Sale recorded", {}, T)).toBeVisible();
  expect(saleBodies()).toHaveLength(1);
  expect(saleBodies()[0]).not.toHaveProperty("preOrderId");
  expect(order().status).toBe("placed");

  const again = await openDialog();
  await choose(again, card.id);
  save(again);
  await waitFor(() => expect(order().status).toBe("collected"), T);
  expect(saleBodies().map((body) => body.preOrderId)).toEqual([undefined, "order-to-collect"]);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull(), T);
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Pre-orders" }));
  const list = await screen.findByRole("list", { name: "Pre-orders" }, T);
  expect(await within(list).findByText("Collected", {}, T)).toBeVisible();
});

it("hides and clears the choice offline and still queues the sale", async () => {
  const { card } = setup();
  const dialog = await openTill();
  await choose(dialog, card.id);
  setOnline(false);
  await waitFor(() => expect(within(dialog).queryByLabelText(LABEL)).toBeNull(), T);
  setOnline(true);
  expect(await within(dialog).findByLabelText(LABEL, {}, T)).toHaveValue("");
  setOnline(false);
  save(dialog);
  expect(
    await screen.findByText("Saved on this device — sends when back online", {}, T),
  ).toBeVisible();
  expect(order().status).toBe("placed");
});

it("keeps the choice through the allergy prompt", async () => {
  const allergy = mockDb.allergies[0]!;
  const { card, item, learner } = setup();
  item.allergenTags = ["gluten"];
  mockDb.allergies.push({
    ...allergy,
    id: "allergy-test",
    tenantId,
    learnerId: learner.id,
    allergen: "Gluten",
    allergenTags: ["gluten"],
  });
  const dialog = await openTill();
  change(dialog, /^Item/, item.id);
  const field = await choose(dialog, card.id);
  save(dialog);
  const reason = await within(dialog).findByLabelText(/Who agreed, and why/, {}, T);
  expect(field.value).toBe("order-to-collect");
  expect(field.textContent).not.toMatch(/gluten/i);
  fireEvent.change(reason, { target: { value: "Checked with the kitchen" } });
  save(dialog);
  await waitFor(() => expect(order().status).toBe("collected"), T);
});

it("names the limit that stopped a wallet sale, and an order that is gone", async () => {
  const { card, wallet } = setup();
  const limit = {
    id: "limit-test",
    walletId: wallet.id,
    tenantId,
    setByGuardianPersonId: "guardian-test",
    currency: wallet.currency,
    dailyLimit: 0 as number | null,
    weeklyLimit: null as number | null,
    blockedCategories: [] as "canteen"[],
    updatedAt: "2026-12-20T08:00:00Z",
  };
  mockDb.spendingLimits.push(limit);
  const dialog = await openTill();
  await choose(dialog, card.id);
  change(dialog, /Payment/, "wallet");
  save(dialog);
  const text = (value: string) => within(dialog).findByText(value, {}, T);
  expect(await text("This purchase is over today's spending limit")).toBeVisible();
  Object.assign(limit, { dailyLimit: null, weeklyLimit: 0 });
  save(dialog);
  expect(await text("This purchase is over this week's spending limit")).toBeVisible();
  Object.assign(limit, { weeklyLimit: null, blockedCategories: ["canteen"] });
  save(dialog);
  expect(await text("A guardian has blocked canteen purchases on this wallet")).toBeVisible();
  limit.blockedCategories = [];
  order().status = "collected";
  save(dialog);
  expect(
    await text(
      "Not possible — the pre-order was already collected or cancelled, or the wallet balance is too low",
    ),
  ).toBeVisible();
});
