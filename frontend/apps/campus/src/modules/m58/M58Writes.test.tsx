import type { PurchaseRequisition } from "@nexus/contracts";
import { formatMoney } from "@nexus/i18n";
import { mockDb, TENANT } from "@nexus/mocks";
import { listOutbox } from "@nexus/offline";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const tenantId = TENANT.riverside;
const teacher = persona(tenantId, "teacher");
const admin = persona(tenantId, "admin");
const route = "/operations/procurement";

function watchPosts() {
  const posts: string[] = [];
  const originalFetch = globalThis.fetch;
  const spy = vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
    if ((init?.method ?? (input instanceof Request ? input.method : "GET")) === "POST") {
      posts.push(input instanceof Request ? input.url : String(input));
    }
    return originalFetch(input, init);
  });
  return { posts, stop: () => spy.mockRestore() };
}

function change(field: HTMLElement, value: string) {
  fireEvent.change(field, { target: { value } });
}

async function dialog(button: HTMLElement, name: string) {
  fireEvent.click(button);
  return within(await screen.findByRole("dialog", { name }));
}

async function confirm(button: HTMLElement, name: string) {
  const prompt = await dialog(button, name);
  fireEvent.click(prompt.getByRole("button", { name: "Confirm" }));
}

async function requisitionCard(number: string) {
  const list = await screen.findByRole("list", { name: "Purchase requisitions" });
  const card = (await within(list).findByRole("heading", { name: number })).closest("li")!;
  return within(card);
}

async function openRequisition(number: string) {
  const card = await requisitionCard(number);
  fireEvent.click(card.getByRole("button", { name: "View details" }));
  await card.findByRole("list", { name: "Requisition lines" });
  return card;
}

function submittedFor(who: typeof teacher): PurchaseRequisition {
  const user = mockDb.users.find(({ id }) => id === who.userId)!;
  const profile = mockDb.roleProfiles.find(
    (row) => row.tenantId === tenantId && row.personId === user.personId && row.kind === "staff",
  )!;
  const seed = mockDb.purchaseRequisitions.find((row) => row.tenantId === tenantId)!;
  const row: PurchaseRequisition = {
    ...seed,
    id: crypto.randomUUID(),
    number: `PR-TEST-${mockDb.purchaseRequisitions.length}`,
    requestedByStaffProfileId: profile.id,
    status: "submitted",
    submittedAt: seed.updatedAt,
    decidedByStaffProfileId: null,
    decidedAt: null,
    decisionNote: null,
  };
  mockDb.purchaseRequisitions.push(row);
  return row;
}

async function newRequisition(purpose: string, twoLines = false) {
  const form = await dialog(
    await screen.findByRole("button", { name: "New requisition" }),
    "New requisition",
  );
  expect(form.getByRole("textbox", { name: "Currency code" })).toHaveValue("GBP");
  change(form.getByRole("textbox", { name: "Purpose" }), purpose);
  const fillLine = (number: number, description: string, cost: string) => {
    const line = within(form.getByRole("group", { name: `Line ${number}` }));
    change(line.getByRole("textbox", { name: "Description" }), description);
    change(line.getByRole("spinbutton", { name: "Quantity" }), "2");
    change(line.getByRole("textbox", { name: "Estimated unit cost" }), cost);
  };
  fillLine(1, "Sketch pads", "12.35");
  if (twoLines) {
    fireEvent.click(form.getByRole("button", { name: "Add line" }));
    fillLine(2, "Charcoal sets", "5");
  }
  fireEvent.click(form.getByRole("button", { name: "Save" }));
  const heading = await screen.findByText(purpose);
  const card = within(heading.closest("li")!);
  await card.findByRole("list", { name: "Requisition lines" });
  const row = mockDb.purchaseRequisitions.find((item) => item.purpose === purpose)!;
  return { row, card };
}

describe("Procurement requisition writes", () => {
  it("lets a teacher create and submit a two-line draft, then cancel another draft", async () => {
    const { posts, stop } = watchPosts();
    try {
      renderApp(route, { as: teacher, modules: MODULES });
      const { row, card } = await newRequisition("Drawing class supplies", true);
      expect(row.status).toBe("draft");
      expect(row.lines.map(({ estimatedUnitCost }) => estimatedUnitCost)).toEqual([1235, 500]);
      expect(card.getByText("Charcoal sets")).toBeInTheDocument();
      await confirm(card.getByRole("button", { name: "Submit" }), "Submit");
      expect(await card.findByText("Submitted")).toBeInTheDocument();
      for (const action of ["Approve", "Reject", "Record quote", "Choose another quote"]) {
        expect(card.queryByRole("button", { name: action })).not.toBeInTheDocument();
      }
      const another = await newRequisition("Spare supplies");
      await confirm(
        await another.card.findByRole("button", { name: "Cancel requisition" }),
        "Cancel requisition",
      );
      expect(await another.card.findByText("Cancelled")).toBeInTheDocument();
      expect(posts.map((url) => new URL(url).pathname)).toEqual([
        "/api/v1/purchase-requisitions",
        `/api/v1/purchase-requisitions/${row.id}/status`,
        "/api/v1/purchase-requisitions",
        `/api/v1/purchase-requisitions/${another.row.id}/status`,
      ]);
    } finally {
      stop();
    }
  });

  it("gates decisions by requester, requires a rejection reason and records a priced quote", async () => {
    const own = submittedFor(admin);
    const approve = submittedFor(teacher);
    const reject = submittedFor(teacher);
    const { posts, stop } = watchPosts();
    try {
      renderApp(route, { as: admin, modules: MODULES });
      const ownCard = await openRequisition(own.number);
      expect(ownCard.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
      expect(ownCard.queryByRole("button", { name: "Reject" })).not.toBeInTheDocument();
      expect(ownCard.getByRole("button", { name: "Cancel requisition" })).toBeEnabled();

      const rejectCard = await openRequisition(reject.number);
      const rejection = await dialog(rejectCard.getByRole("button", { name: "Reject" }), "Reject");
      fireEvent.click(rejection.getByRole("button", { name: "Confirm" }));
      expect(rejection.getByText("Enter a rejection reason.")).toBeInTheDocument();
      expect(posts).toHaveLength(0);
      change(rejection.getByRole("textbox", { name: "Rejection reason" }), "Already stocked");
      fireEvent.click(rejection.getByRole("button", { name: "Confirm" }));
      expect(await rejectCard.findByText(/Already stocked/)).toBeInTheDocument();

      const approveCard = await openRequisition(approve.number);
      await confirm(approveCard.getByRole("button", { name: "Approve" }), "Approve");
      expect(await approveCard.findByText("Approved")).toBeInTheDocument();
      const quote = await dialog(
        await approveCard.findByRole("button", { name: "Record quote" }),
        "Record quote",
      );
      fireEvent.click(quote.getByRole("button", { name: "Save" }));
      const vendorPicker = quote.getByRole("combobox", { name: "Vendor" });
      expect(vendorPicker).toHaveAccessibleDescription("Enter a valid value for this field.");
      await waitFor(() => expect(vendorPicker).toHaveFocus(), { timeout: 5000 });
      const vendors = mockDb.vendors.filter((row) => row.tenantId === tenantId);
      const active = vendors.find((vendor) => vendor.status === "active")!;
      const blocked = vendors.find((vendor) => vendor.status === "blocked")!;
      expect(quote.queryByRole("option", { name: blocked.name })).not.toBeInTheDocument();
      change(quote.getByRole("combobox", { name: "Vendor" }), active.id);
      change(quote.getByRole("textbox", { name: "Quote reference" }), "QA-QUOTE");
      change(quote.getByLabelText(/^Valid until/), "2099-01-01");
      for (const field of quote.getAllByRole("textbox", {
        name: `Unit price (${approve.currency})`,
      })) {
        change(field, "3.25");
      }
      fireEvent.click(quote.getByRole("button", { name: "Save" }));
      expect(await approveCard.findByText("QA-QUOTE")).toBeInTheDocument();
      const total = approve.lines.reduce((sum, line) => sum + line.quantity * 325, 0);
      expect(
        approveCard.getByText(`Total: ${formatMoney(total, approve.currency, "en")}`),
      ).toBeInTheDocument();
    } finally {
      stop();
    }
  });

  it("opens a saved draft even when refreshing the requisition list fails", async () => {
    const originalFetch = globalThis.fetch;
    const mock = vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
      const request = input instanceof Request ? input : new Request(input, init);
      const isList = new URL(request.url).pathname === "/api/v1/purchase-requisitions";
      return isList && request.method === "GET"
        ? Promise.resolve(new Response(null, { status: 503 }))
        : originalFetch(input, init);
    });
    try {
      renderApp(route, { as: teacher, modules: MODULES });
      const { card } = await newRequisition("Supplies during an interrupted refresh");
      expect(card.getByText("Sketch pads")).toBeInTheDocument();
    } finally {
      mock.mockRestore();
    }
  });

  it("requires an online human confirmation to override an AI comparison", async () => {
    const requisition = mockDb.purchaseRequisitions.find((row) => row.number === "PR-RV-001")!;
    const index = mockDb.procurementQuoteComparisons.findIndex(
      (row) => row.requisitionId === requisition.id,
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
    const orderCount = mockDb.purchaseOrders.length;
    const { posts, stop } = watchPosts();
    const { db } = renderApp(route, { as: admin, modules: MODULES });
    const online = vi.spyOn(navigator, "onLine", "get");
    try {
      const card = await openRequisition(requisition.number);
      const choose = await card.findByRole("button", { name: "Choose another quote" });
      online.mockReturnValue(false);
      act(() => {
        window.dispatchEvent(new Event("offline"));
      });
      expect(await screen.findByText("Connect to save")).toBeInTheDocument();
      for (const button of [
        "New requisition",
        "Record quote",
        "Accept recommendation",
        "Choose another quote",
        "Reject recommendation",
      ]) {
        expect(screen.getByRole("button", { name: button })).toBeDisabled();
      }
      fireEvent.click(choose);
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(posts).toHaveLength(0);
      expect(await listOutbox(db, { tenantId, userId: admin.userId })).toHaveLength(0);

      online.mockReturnValue(true);
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
      const comparisonDialog = await dialog(choose, "Choose another quote");
      const picker = comparisonDialog.getByRole("combobox", { name: "Alternative quote" });
      fireEvent.click(comparisonDialog.getByRole("button", { name: "Confirm" }));
      expect(picker).toHaveAccessibleDescription("Enter a valid value for this field.");
      await waitFor(() => expect(picker).toHaveFocus(), { timeout: 5000 });
      expect(
        within(picker)
          .getAllByRole("option")
          .map((option) => (option as HTMLOptionElement).value),
      ).toEqual(["", alternative]);
      change(picker, alternative);
      expect(posts).toHaveLength(0);
      online.mockReturnValue(false);
      act(() => {
        window.dispatchEvent(new Event("offline"));
      });
      const confirmChoice = comparisonDialog.getByRole("button", { name: "Confirm" });
      expect(confirmChoice).toBeDisabled();
      fireEvent.click(confirmChoice);
      expect(posts).toHaveLength(0);
      online.mockReturnValue(true);
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
      fireEvent.click(comparisonDialog.getByRole("button", { name: "Confirm" }));
      expect(await card.findByText("Overridden")).toBeInTheDocument();
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument(), {
        timeout: 5000,
      });
      expect(mockDb.purchaseOrders).toHaveLength(orderCount);
      expect(posts).toHaveLength(1);
    } finally {
      stop();
      online.mockRestore();
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
    }
  });
});
