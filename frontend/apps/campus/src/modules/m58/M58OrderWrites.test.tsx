import type { PurchaseOrder } from "@nexus/contracts";
import { formatMoney } from "@nexus/i18n";
import { mockDb, TENANT } from "@nexus/mocks";
import { listOutbox } from "@nexus/offline";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const tenantId = TENANT.riverside;
const admin = persona(tenantId, "admin");
const route = "/operations/procurement";
const seedOrder = () => mockDb.purchaseOrders.find(({ number }) => number === "PO-RV-001")!;
function open(as = admin) {
  return renderApp(route, { as, modules: MODULES });
}

function rememberRequests() {
  const requests: { method: string; path: string }[] = [];
  const real = globalThis.fetch;
  const spy = vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
    const request = input instanceof Request ? input : new Request(input, init);
    requests.push({ method: request.method, path: new URL(request.url).pathname });
    return real(input, init);
  });
  return { requests, posts: () => requests.filter(({ method }) => method === "POST"), spy };
}

const change = (field: HTMLElement, value: string) =>
  fireEvent.change(field, { target: { value } });
async function tab(name: string) {
  fireEvent.mouseDown(await screen.findByRole("tab", { name }));
}
async function card(number: string) {
  return within((await screen.findByRole("heading", { name: number })).closest("li")!);
}

async function showDetails(number: string) {
  const row = await card(number);
  fireEvent.click(row.getByRole("button", { name: "View details" }));
  return row;
}

async function dialog(name: string, from = within(document.body)) {
  fireEvent.click(await from.findByRole("button", { name }));
  return within(await screen.findByRole("dialog", { name }));
}

async function receipt(quantity: number, row: ReturnType<typeof within>) {
  const form = await dialog("Record receipt", row);
  const store = mockDb.inventoryStores.find((item) => item.tenantId === tenantId && item.active)!;
  await form.findByRole("option", { name: store.name });
  change(form.getByRole("combobox", { name: "Store" }), store.id);
  change(form.getByLabelText(/Received date and time/), "2026-10-07T11:00");
  change(form.getByRole("spinbutton", { name: "Received quantity" }), String(quantity));
  change(form.getByRole("spinbutton", { name: "Accepted quantity" }), String(quantity));
  return form;
}

async function invoice(order: PurchaseOrder, number: string, extraMinor = 0) {
  const form = await dialog("Record invoice");
  const picker = form.getByRole("combobox", { name: "Purchase order" });
  await within(picker).findByRole("option", { name: order.number });
  change(picker, order.id);
  change(form.getByRole("textbox", { name: "Invoice number" }), number);
  change(form.getByLabelText(/Invoice date/), "2026-10-07");
  change(form.getByLabelText(/Due date/), "2026-10-31");
  change(form.getByRole("textbox", { name: "Tax (GBP)" }), "1.10");
  order.lines.forEach(({ description, quantity, unitPrice }) => {
    const line = within(form.getByRole("group", { name: description }));
    change(line.getByRole("spinbutton", { name: "Invoiced quantity" }), String(quantity));
    change(
      line.getByRole("textbox", { name: "Unit price (GBP)" }),
      ((unitPrice + extraMinor) / 100).toFixed(2),
    );
  });
  fireEvent.click(form.getByRole("button", { name: "Save" }));
  return card(number);
}

function setOnline(online: boolean) {
  act(() => window.dispatchEvent(new Event(online ? "online" : "offline")));
}

describe("M58 order and invoice writes", () => {
  it("opens a draft from the confirmed human choice, receives stock and approves a match", async () => {
    const old = seedOrder();
    mockDb.purchaseOrders[mockDb.purchaseOrders.indexOf(old)] = {
      ...old,
      status: "cancelled",
      cancelReason: "Replaced",
    };
    const index = mockDb.procurementQuoteComparisons.findIndex(
      ({ requisitionId }) => requisitionId === old.requisitionId,
    );
    const comparison = mockDb.procurementQuoteComparisons[index]!;
    const alternative = comparison.rankedQuoteIds.find(
      (id) => id !== comparison.recommendedQuoteId,
    )!;
    mockDb.procurementQuoteComparisons[index] = {
      ...comparison,
      decision: "pending",
      chosenQuoteId: null,
      decidedAt: null,
      decidedByStaffProfileId: null,
    };
    const quotes = mockDb.vendorQuotes;
    quotes.forEach((quote, i) => {
      if (quote.requisitionId === old.requisitionId)
        quotes[i] = { ...quote, validUntil: "2099-12-31" };
    });
    const { posts, spy } = rememberRequests();
    const { router } = open();
    try {
      const req = mockDb.purchaseRequisitions.find(({ id }) => id === old.requisitionId)!;
      const reqRow = await showDetails(req.number);
      expect(await reqRow.findByText("Decide the AI comparison first")).toBeInTheDocument();
      expect(reqRow.queryByRole("button", { name: "Raise order" })).not.toBeInTheDocument();
      const compare = await dialog("Choose another quote", reqRow);
      change(compare.getByRole("combobox", { name: "Alternative quote" }), alternative);
      fireEvent.click(compare.getByRole("button", { name: "Confirm" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument(), {
        timeout: 5000,
      });
      const raise = await dialog("Raise order", reqRow);
      expect(raise.getByText(/Q-RV-002/)).toBeInTheDocument();
      expect(raise.queryByText(/Q-RV-001/)).not.toBeInTheDocument();
      expect(posts()).toHaveLength(1);
      fireEvent.click(raise.getByRole("button", { name: "Confirm" }));
      expect(
        await screen.findByRole("tab", { name: "Orders & receipts", selected: true }),
      ).toBeInTheDocument();
      const order = mockDb.purchaseOrders.find(
        ({ id, requisitionId }) => id !== old.id && requisitionId === old.requisitionId,
      )!;
      const row = await card(order.number);
      expect(order.vendorQuoteId).toBe(alternative);
      expect(row.getByText("Draft")).toBeInTheDocument();
      expect(row.getByRole("heading", { name: order.number })).toHaveFocus();
      expect(router.state.location.search).toBe("");
      const issue = await dialog("Issue order", row);
      expect(posts()).toHaveLength(2);
      fireEvent.click(issue.getByRole("button", { name: "Confirm" }));
      expect(await row.findByText("Issued")).toBeInTheDocument();
      const quantity = order.lines[0]!.quantity;
      const partial = await receipt(quantity + 1, row);
      fireEvent.click(partial.getByRole("button", { name: "Save" }));
      expect(
        partial.getByRole("spinbutton", { name: "Received quantity" }),
      ).toHaveAccessibleDescription("Enter a valid value for this field.");
      expect(posts()).toHaveLength(3);
      change(partial.getByRole("spinbutton", { name: "Received quantity" }), String(quantity));
      change(partial.getByRole("spinbutton", { name: "Accepted quantity" }), String(quantity - 1));
      fireEvent.click(partial.getByRole("button", { name: "Save" }));
      expect(partial.getByRole("textbox", { name: /Rejection note/ })).toHaveAccessibleDescription(
        "Enter a valid value for this field.",
      );
      expect(posts()).toHaveLength(3);
      change(partial.getByRole("textbox", { name: /Rejection note/ }), "One unit damaged");
      fireEvent.click(partial.getByRole("button", { name: "Save" }));
      expect(await row.findByText("Partially received")).toBeInTheDocument();
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument(), {
        timeout: 5000,
      });
      expect(row.queryByRole("button", { name: "Cancel order" })).not.toBeInTheDocument();
      const final = await receipt(1, row);
      expect(final.getByText("Outstanding: 1")).toBeInTheDocument();
      fireEvent.click(final.getByRole("button", { name: "Save" }));
      expect(await row.findByText("Received")).toBeInTheDocument();
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument(), {
        timeout: 5000,
      });

      await tab("Invoices & matching");
      const matched = await invoice(order, "INV-NEX-463-MATCH");
      expect(await matched.findByRole("button", { name: "Approve invoice" })).toBeEnabled();
      expect(
        matched.getByText(`Subtotal: ${formatMoney(order.totalAmount, order.currency, "en")}`),
      ).toBeInTheDocument();
      expect(
        matched.getByText(`Total: ${formatMoney(order.totalAmount + 110, order.currency, "en")}`),
      ).toBeInTheDocument();
      const approve = await dialog("Approve invoice", matched);
      expect(matched.getAllByText("Matched")).toHaveLength(2);
      fireEvent.click(approve.getByRole("button", { name: "Confirm" }));
      expect(await matched.findByText("Approved")).toBeInTheDocument();
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument(), {
        timeout: 5000,
      });

      const mismatch = await invoice(order, "INV-NEX-463-PRICE", 1);
      expect(await mismatch.findByText("Price mismatch")).toBeInTheDocument();
      expect(mismatch.queryByRole("button", { name: "Approve invoice" })).not.toBeInTheDocument();
      const reject = await dialog("Reject invoice", mismatch);
      fireEvent.click(reject.getByRole("button", { name: "Confirm" }));
      const note = reject.getByRole("textbox", { name: "Rejection note" });
      expect(note).toHaveAccessibleDescription("Enter a valid value for this field.");
      expect(posts()).toHaveLength(8);
      change(note, "Price differs from the order");
      fireEvent.click(reject.getByRole("button", { name: "Confirm" }));
      expect(await mismatch.findByText("Rejected")).toBeInTheDocument();
    } finally {
      spy.mockRestore();
    }
  });

  it("requires a cancellation reason and disables actions when the connection drops", async () => {
    const old = seedOrder();
    const draft: PurchaseOrder = {
      ...old,
      id: crypto.randomUUID(),
      number: "PO-NEX-463-DRAFT",
      status: "draft",
      issuedAt: null,
      issuedByStaffProfileId: null,
    };
    mockDb.purchaseOrders.push(draft);
    const online = vi.spyOn(navigator, "onLine", "get");
    const { posts, spy } = rememberRequests();
    const { db } = open();
    try {
      await tab("Orders & receipts");
      const row = await showDetails(draft.number);
      const cancel = await dialog("Cancel order", row);
      const confirm = cancel.getByRole("button", { name: "Confirm" });
      fireEvent.click(confirm);
      const reason = cancel.getByRole("textbox", { name: "Cancellation reason" });
      expect(reason).toHaveAccessibleDescription("Enter a valid value for this field.");
      change(reason, "Duplicate request");
      online.mockReturnValue(false);
      setOnline(false);
      expect(cancel.getByText("Connect to save")).toBeInTheDocument();
      expect(confirm).toBeDisabled();
      fireEvent.click(confirm);
      expect(posts()).toHaveLength(0);
      expect(await listOutbox(db, { tenantId, userId: admin.userId })).toHaveLength(0);
      online.mockReturnValue(true);
      setOnline(true);
      fireEvent.click(confirm);
      expect(await row.findByText("Cancelled")).toBeInTheDocument();
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument(), {
        timeout: 5000,
      });
      const received = await showDetails(old.number);
      await received.findByRole("button", { name: "Record receipt" });
      await tab("Invoices & matching");
      await screen.findByRole("button", { name: "Reject invoice" });
      online.mockReturnValue(false);
      setOnline(false);
      expect(screen.getByRole("button", { name: "Record invoice" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Reject invoice" })).toBeDisabled();
      expect(posts()).toHaveLength(1);
    } finally {
      spy.mockRestore();
      online.mockRestore();
      setOnline(true);
    }
  });

  it("limits a matcher to invoice decisions and a teacher to requisitions", async () => {
    const teacher = persona(tenantId, "teacher");
    const { requests, posts, spy } = rememberRequests();
    try {
      const first = open(teacher);
      await screen.findByRole("list", { name: "Purchase requisitions" });
      for (const label of [
        "Raise order",
        "Issue order",
        "Record receipt",
        "Record invoice",
        "Reject invoice",
      ]) {
        expect(screen.queryByRole("button", { name: label })).not.toBeInTheDocument();
      }
      expect(posts()).toHaveLength(0);
      first.unmount();
      mockDb.roles.forEach((role, index) => {
        if (role.tenantId === tenantId && !role.permissions.includes("m58.procurement.manage")) {
          mockDb.roles[index] = {
            ...role,
            permissions: [...new Set([...role.permissions, "m58.invoice.match"])],
          };
        }
      });
      open(teacher);
      await tab("Invoices & matching");
      expect(screen.queryByRole("button", { name: "Record invoice" })).not.toBeInTheDocument();
      const reject = await dialog("Reject invoice");
      change(reject.getByRole("textbox", { name: "Rejection note" }), "Quantity differs");
      fireEvent.click(reject.getByRole("button", { name: "Confirm" }));
      expect(await screen.findByText("Rejected")).toBeInTheDocument();
      expect(posts()).toEqual([
        { method: "POST", path: expect.stringMatching(/\/vendor-invoices\/[^/]+\/decision$/) },
      ]);
      expect(requests.some(({ path }) => /purchase-orders|goods-receipts/.test(path))).toBe(false);
    } finally {
      spy.mockRestore();
    }
  });
});
