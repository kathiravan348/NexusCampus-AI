import type { PosSale } from "@nexus/contracts";
import { mockDb, resetMockDb, TENANT } from "@nexus/mocks";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, it, vi, type MockInstance } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const T = { timeout: 5000 } as const;
const tenantId = TENANT.northbridge;
let online: MockInstance<() => boolean>;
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

function setOnline(value: boolean) {
  online.mockReturnValue(value);
  act(() => window.dispatchEvent(new Event(value ? "online" : "offline")));
}

/** The only sale of the tenant: two of one item at 3.00 and one of another at 2.00. */
function setup(payment: PosSale["payment"] = "wallet", at = new Date()) {
  const [first, second] = mockDb.menuItems.filter((row) => row.tenantId === tenantId);
  const paid = mockDb.posSales.find((row) => row.tenantId === tenantId && row.walletEntryId)!;
  const sale = {
    ...paid,
    payment,
    walletEntryId: payment === "wallet" ? paid.walletEntryId : null,
    lines: [
      { itemId: first!.id, quantity: 2, unitPrice: 300 },
      { itemId: second!.id, quantity: 1, unitPrice: 200 },
    ],
    total: 800,
    at: at.toISOString(),
  };
  mockDb.posSales = [sale];
  mockDb.posSaleRefunds = [];
  const entry = mockDb.walletEntries.find((row) => row.id === sale.walletEntryId);
  const wallet = mockDb.wallets.find((row) => row.id === entry?.walletId);
  return { sale, wallet, first: first!.name, second: second!.name };
}

async function openSales() {
  renderApp("/campus/canteen", { as: persona(tenantId, "admin"), modules: MODULES });
  fireEvent.mouseDown(await screen.findByRole("tab", { name: "Sales" }, T));
  return screen.findByRole("list", { name: "Sales" }, T);
}

const refundButton = () => screen.findByRole("button", { name: /^Refund or void — .+, .+/ }, T);
async function openDialog() {
  fireEvent.click(await refundButton());
  return screen.findByRole("dialog", { name: "Refund or void" }, T);
}

const change = (dialog: HTMLElement, label: RegExp, value: string) =>
  fireEvent.change(within(dialog).getByLabelText(label), { target: { value } });
const confirm = (dialog: HTMLElement) =>
  fireEvent.click(within(dialog).getByRole("button", { name: "Confirm" }));
const bodies = () =>
  fetchSpy.mock.calls.flatMap(([request, init]) =>
    (request instanceof Request ? request.url : String(request)).endsWith("/refunds")
      ? [JSON.parse(String(init?.body)) as unknown]
      : [],
  );

it("refunds one item to the wallet and then offers only what is left", async () => {
  const { sale, wallet, first, second } = setup();
  const before = wallet!.balance;
  const list = await openSales();
  const dialog = await openDialog();
  await within(dialog).findByLabelText(new RegExp(first), {}, T);
  confirm(dialog);
  expect(await within(dialog).findByText("This field is required")).toBeVisible();
  change(dialog, /Reason/, "wrong_item");
  confirm(dialog);
  expect(await within(dialog).findByText("Check the highlighted fields.")).toBeVisible();
  change(dialog, new RegExp(first), "3");
  confirm(dialog);
  expect(bodies()).toHaveLength(0);
  change(dialog, new RegExp(first), "2");
  expect(within(dialog).getByText(/^To give back: .*6\.00/)).toBeVisible();
  expect(within(dialog).queryByText(/Give the cash back/)).toBeNull();
  confirm(dialog);
  expect(await screen.findByText("Refund recorded", {}, T)).toBeVisible();
  expect(bodies()).toEqual([{ kind: "refund", reason: "wrong_item", lines: [sale.lines[0]] }]);
  expect(await within(list).findByText(/^Refunded .*6\.00/, {}, T)).toBeVisible();
  expect(mockDb.wallets.find((row) => row.id === wallet!.id)!.balance).toBe(before + 600);

  const again = await openDialog();
  expect(await within(again).findByLabelText(new RegExp(second), {}, T)).toBeVisible();
  expect(within(again).queryByLabelText(new RegExp(first))).toBeNull();
  expect(within(again).getByText("1 left to refund")).toBeVisible();
  expect(within(again).queryByRole("radio", { name: "Void the whole sale" })).toBeNull();
});

it("voids a cash sale of today, with a note to give the cash back", async () => {
  setup("cash");
  const list = await openSales();
  const dialog = await openDialog();
  fireEvent.click(within(dialog).getByRole("radio", { name: "Void the whole sale" }));
  expect(within(dialog).getByText("Give the cash back to the buyer yourself")).toBeVisible();
  expect(within(dialog).getByText(/^To give back: .*8\.00/)).toBeVisible();
  change(dialog, /Reason/, "duplicate");
  confirm(dialog);
  expect(await within(list).findByText("Voided", {}, T)).toBeVisible();
  expect(bodies()).toEqual([{ kind: "void", reason: "duplicate" }]);
  await waitFor(
    () => expect(screen.queryByRole("button", { name: /^Refund or void/ })).toBeNull(),
    T,
  );
});

it("offers no void for an older sale, and is disabled offline", async () => {
  setup("cash", new Date(Date.now() - 48 * 3_600_000));
  await openSales();
  const dialog = await openDialog();
  expect(within(dialog).getByRole("radio", { name: "Refund items" })).toBeChecked();
  expect(within(dialog).queryByRole("radio", { name: "Void the whole sale" })).toBeNull();
  fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  expect(bodies()).toHaveLength(0);
  setOnline(false);
  expect(await refundButton()).toBeDisabled();
  expect(screen.getAllByText("Needs a connection").length).toBeGreaterThan(0);
});

it("offers void only for a meal plan sale and explains a conflict", async () => {
  const { sale } = setup("meal_plan");
  await openSales();
  const dialog = await openDialog();
  expect(within(dialog).getAllByRole("radio")).toHaveLength(1);
  expect(within(dialog).queryByText(/^To give back/)).toBeNull();
  mockDb.posSaleRefunds.push({
    id: "refund-elsewhere",
    tenantId,
    saleId: sale.id,
    kind: "void",
    lines: sale.lines,
    total: sale.total,
    currency: sale.currency,
    reason: "other",
    walletEntryId: null,
    recordedByStaffProfileId: sale.recordedByStaffProfileId,
    at: sale.at,
  });
  change(dialog, /Reason/, "other");
  confirm(dialog);
  expect(
    await within(dialog).findByText(
      "Not possible — this sale was already refunded or can no longer be voided",
      {},
      T,
    ),
  ).toBeVisible();
});

it("shows no refund button to a seller who cannot manage the menu", async () => {
  setup();
  mockDb.roles = mockDb.roles.map((role) => ({
    ...role,
    permissions: role.permissions.filter((code) => code !== "m54.menu.manage"),
  }));
  renderApp("/campus/canteen", { as: persona(tenantId, "admin"), modules: MODULES });
  await screen.findByRole("tab", { name: "Pre-orders" }, T);
  expect(screen.queryByRole("tab", { name: "Sales" })).toBeNull();
  expect(screen.queryByRole("button", { name: /Refund or void/ })).toBeNull();
});
