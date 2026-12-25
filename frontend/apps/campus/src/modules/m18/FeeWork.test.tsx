import { TENANT, mockDb } from "@nexus/mocks";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const mine = <T extends { readonly tenantId: string }>(rows: readonly T[]) =>
  rows.filter((row) => row.tenantId === TENANT.riverside);
const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });
const click = (scope: { getByRole: typeof screen.getByRole }, name: string | RegExp) =>
  fireEvent.click(scope.getByRole("button", { name }));

async function open(tab: string, role: "admin" | "guardian" = "admin") {
  renderApp("/fees", { as: persona(TENANT.riverside, role), modules: MODULES });
  const found = await screen.findByRole("tab", { name: tab });
  fireEvent.mouseDown(found);
  fireEvent.click(found);
}
const dialog = async (name: string | RegExp) => within(await screen.findByRole("dialog", { name }));

describe("fee work (M18, NEX-807)", () => {
  afterEach(() => vi.restoreAllMocks());

  it("shows the amounts first, then makes the invoice, and takes it back", async () => {
    await open("Invoices");
    fireEvent.click(await screen.findByRole("button", { name: "Create invoices" }));
    const run = await dialog("Create invoices");
    const plan = mine(mockDb.feePlans)[0]!;
    await run.findByRole("option", { name: plan.name });
    type(run.getByLabelText(/^Fee plan/), plan.id);
    type(run.getByLabelText(/^Instalment/), "INST1");
    type(run.getByLabelText(/^For/), "learner");
    const given = mine(mockDb.concessions)[0]!.learnerId;
    await waitFor(() =>
      expect(run.getByLabelText(/^Learner/).querySelectorAll("option").length).toBeGreaterThan(1),
    );
    type(run.getByLabelText(/^Learner/), given);
    click(run, "Preview");
    // Half of £2,800 with 10% off.
    expect(await run.findByText(/^1 invoice, £1,260.00 in total/)).toBeInTheDocument();
    const before = mockDb.feeInvoices.length;
    click(run, "Create 1 invoice");
    await waitFor(() => expect(mockDb.feeInvoices).toHaveLength(before + 1));
    fireEvent.click(await screen.findByRole("button", { name: /INV-000001/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Make void" }));
    click(await dialog("Make invoice INV-000001 void?"), "Make void");
    await waitFor(() =>
      expect(mockDb.feeInvoices.find((r) => r.invoiceNumber === "INV-000001")?.status).toBe("void"),
    );
  });

  it("asks for a refund and approves it without showing the reason", async () => {
    await open("Payments");
    const payment = mine(mockDb.feePayments)[1]!;
    const row = (await screen.findByText(payment.receiptNumber)).closest("li")!;
    click(within(row), "Request refund");
    const ask = await dialog(`Refund for receipt ${payment.receiptNumber}`);
    expect(ask.getByRole("button", { name: "Request refund" })).toBeDisabled();
    type(ask.getByRole("textbox", { name: /^Amount/ }), "12.50");
    type(ask.getByRole("textbox", { name: /^Reason/ }), "Moved away words");
    click(ask, "Request refund");
    await waitFor(() => expect(mockDb.feeRefunds.some((r) => r.amount === 1250)).toBe(true));

    const plans = screen.getByRole("tab", { name: "Plans & refunds" });
    fireEvent.mouseDown(plans);
    fireEvent.click(plans);
    const item = (await screen.findByText("£12.50")).closest("li")!;
    expect(screen.queryByText("Moved away words")).not.toBeInTheDocument();
    click(within(item), "Approve");
    click(await dialog("Refund of £12.50"), "Approve");
    await waitFor(() =>
      expect(mockDb.feeRefunds.find((r) => r.amount === 1250)?.status).toBe("approved"),
    );
    expect(await within(item).findByRole("button", { name: "Mark as paid" })).toBeInTheDocument();
  });

  it("prints a receipt and keeps no copy", async () => {
    let printed = "";
    vi.spyOn(window, "print").mockImplementation(() => {
      printed = document.querySelector(".fee-receipt")?.textContent ?? "";
      window.dispatchEvent(new Event("afterprint"));
    });
    await open("Payments");
    const payment = mine(mockDb.feePayments)[0]!;
    fireEvent.click(
      await screen.findByRole("button", { name: `Print receipt ${payment.receiptNumber}` }),
    );
    await waitFor(() => expect(printed).toContain(payment.receiptNumber));
    expect(printed).toContain("£1,400.00");
    await waitFor(() => expect(document.querySelector(".fee-receipt")).toBeNull());
  });

  it("lets a family print its receipts and nothing more", async () => {
    await open("Payments", "guardian");
    expect(
      (await screen.findAllByRole("button", { name: /^Print receipt/ })).length,
    ).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: "Request refund" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Create invoices" })).not.toBeInTheDocument();
  });
});
