import { formatMoney } from "@nexus/i18n";
import { mockDb, TENANT } from "@nexus/mocks";
import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const tenant = TENANT.riverside;
const route = "/operations/procurement";

describe("OrdersTab and InvoicesTab (M58)", () => {
  it("shows purchase orders with lines and goods receipts and invoices with 3-way match to a Riverside admin", async () => {
    const order = mockDb.purchaseOrders.find((row) => row.tenantId === tenant)!;
    const vendor = mockDb.vendors.find((row) => row.id === order.vendorId)!;
    const receipt = mockDb.goodsReceipts.find((row) => row.purchaseOrderId === order.id)!;
    const invoice = mockDb.vendorInvoices.find((row) => row.tenantId === tenant)!;
    const match = mockDb.purchaseThreeWayMatches.find((row) => row.vendorInvoiceId === invoice.id)!;

    const { router } = renderApp(route, { as: persona(tenant, "admin"), modules: MODULES });

    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Orders & receipts" }));
    const ordersList = await screen.findByRole("list", { name: "Purchase orders" });
    const orderCard = within(ordersList).getAllByRole("listitem")[0]!;
    expect(within(orderCard).getByText(order.number)).toBeInTheDocument();
    expect(within(orderCard).getByText(`Vendor: ${vendor.name}`)).toBeInTheDocument();
    expect(within(orderCard).getByText("Partially received")).toBeInTheDocument();
    expect(
      within(orderCard).getByText(`Total: ${formatMoney(order.totalAmount, order.currency, "en")}`),
    ).toBeInTheDocument();

    fireEvent.click(within(orderCard).getByRole("button", { name: "View details" }));
    const orderLines = await within(orderCard).findByRole("list", { name: "Order lines" });
    expect(within(orderLines).getByText(order.lines[0]!.description)).toBeInTheDocument();
    expect(
      within(orderLines).getByText(
        `Unit price: ${formatMoney(order.lines[0]!.unitPrice, order.currency, "en")}`,
      ),
    ).toBeInTheDocument();

    const receiptsList = await within(orderCard).findByRole("list", { name: "Goods receipts" });
    const receiptLine = receipt.lines[0]!;
    expect(
      within(receiptsList).getByText(`Received: ${receiptLine.receivedQuantity}`),
    ).toBeInTheDocument();
    expect(
      within(receiptsList).getByText(`Accepted: ${receiptLine.acceptedQuantity}`),
    ).toBeInTheDocument();
    expect(
      within(receiptsList).getByText(`Rejection note: ${receiptLine.rejectionNote}`),
    ).toBeInTheDocument();

    // Switch to Invoices & matching tab and inspect 3-way match and line differences.
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Invoices & matching" }));
    const invoicesList = await screen.findByRole("list", { name: "Vendor invoices" });
    const invoiceCard = within(invoicesList).getAllByRole("listitem")[0]!;
    expect(within(invoiceCard).getByText(invoice.invoiceNumber)).toBeInTheDocument();
    expect(within(invoiceCard).getByText(`Vendor: ${vendor.name}`)).toBeInTheDocument();
    expect(within(invoiceCard).getByText("Mismatch")).toBeInTheDocument();
    expect(
      within(invoiceCard).getByText(
        `Total: ${formatMoney(invoice.totalAmount, invoice.currency, "en")}`,
      ),
    ).toBeInTheDocument();
    expect(within(invoiceCard).getByText("Quantity mismatch")).toBeInTheDocument();
    expect(
      within(invoiceCard).getByText(formatMoney(match.receivedAmount, match.currency, "en")),
    ).toBeInTheDocument();

    const matchLines = within(invoiceCard).getByRole("list", { name: "Match lines" });
    const matchLine = match.lines[0]!;
    expect(
      within(matchLines).getByText(`Ordered: ${matchLine.orderedQuantity}`),
    ).toBeInTheDocument();
    expect(
      within(matchLines).getByText(`Accepted: ${matchLine.acceptedQuantity}`),
    ).toBeInTheDocument();
    expect(
      within(matchLines).getByText(`Invoiced: ${matchLine.invoicedQuantity}`),
    ).toBeInTheDocument();
    expect(
      within(matchLines).getByText(
        `Invoiced vs accepted difference: ${matchLine.invoicedQuantity - matchLine.acceptedQuantity}`,
      ),
    ).toBeInTheDocument();

    expect(router.state.location.pathname).toBe(route);
    expect(router.state.location.search).toBe("");
    expect(document.title).not.toContain(order.number);
    expect(document.title).not.toContain(invoice.invoiceNumber);
    expect(document.title).not.toContain(vendor.name);
  });

  it("shows empty states when purchase orders, receipts, invoices or matches are absent", async () => {
    for (let i = mockDb.goodsReceipts.length - 1; i >= 0; i -= 1) {
      if (mockDb.goodsReceipts[i]!.tenantId === tenant) {
        mockDb.goodsReceipts.splice(i, 1);
      }
    }
    for (let i = mockDb.purchaseThreeWayMatches.length - 1; i >= 0; i -= 1) {
      const invoice = mockDb.vendorInvoices.find(
        (inv) => inv.id === mockDb.purchaseThreeWayMatches[i]!.vendorInvoiceId,
      );
      if (invoice?.tenantId === tenant) {
        mockDb.purchaseThreeWayMatches.splice(i, 1);
      }
    }

    const first = renderApp(route, { as: persona(tenant, "admin"), modules: MODULES });
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Orders & receipts" }));
    fireEvent.click(await screen.findByRole("button", { name: "View details" }));
    expect(
      await screen.findByText("No goods receipts recorded for this order."),
    ).toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Invoices & matching" }));
    expect(
      await screen.findByText("No 3-way match computed for this invoice yet."),
    ).toBeInTheDocument();
    first.unmount();

    for (let i = mockDb.purchaseOrders.length - 1; i >= 0; i -= 1) {
      if (mockDb.purchaseOrders[i]!.tenantId === tenant) {
        mockDb.purchaseOrders.splice(i, 1);
      }
    }
    for (let i = mockDb.vendorInvoices.length - 1; i >= 0; i -= 1) {
      if (mockDb.vendorInvoices[i]!.tenantId === tenant) {
        mockDb.vendorInvoices.splice(i, 1);
      }
    }

    renderApp(route, { as: persona(tenant, "admin"), modules: MODULES });
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Orders & receipts" }));
    expect(await screen.findByText("No purchase orders yet.")).toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Invoices & matching" }));
    expect(await screen.findByText("No vendor invoices yet.")).toBeInTheDocument();
  });
});
