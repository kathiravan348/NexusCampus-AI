import { FEE_INVOICE, mockDb, resetMockDb, TENANT } from "@nexus/mocks";
import { server } from "@nexus/mocks/node";
import { createNexusQueryClient, type PendingFeePayment } from "@nexus/services";
import { fireEvent, render, screen } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import { afterEach, describe, expect, it } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { PaymentsTab } from "./PaymentsTab";

function renderPayments(pendingPayments: readonly PendingFeePayment[] = []) {
  signInAs(persona(TENANT.riverside, "admin"));
  return render(
    <AppProviders
      db={freshDb()}
      createClient={() => createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <PaymentsTab pendingPayments={pendingPayments} />
    </AppProviders>,
  );
}

describe("PaymentsTab (M18)", () => {
  afterEach(() => resetMockDb());

  it("lists receipts with amounts, methods, status badges and queued items", async () => {
    const pending: PendingFeePayment = {
      entryId: "outbox-1",
      status: "pending",
      deviceId: "device-front-desk",
      input: {
        invoiceIds: [FEE_INVOICE.rv[1]],
        currency: "GBP",
        amount: 20_000,
        method: "cash",
        receivedAt: "2026-11-24T10:15:00Z",
        deviceId: "device-front-desk",
      },
    };
    renderPayments([pending]);

    expect(await screen.findByText("RV-RCP-2026-0001")).toBeInTheDocument();
    expect(screen.getByText("RV-RCP-2026-0002")).toBeInTheDocument();
    expect(screen.getByText("Bank transfer")).toBeInTheDocument();
    expect(screen.getByText("Card")).toBeInTheDocument();
    expect(screen.getAllByText("Succeeded")).toHaveLength(2);
    expect(screen.getByText("£1,400.00")).toBeInTheDocument();
    expect(screen.getByText("£1,200.00")).toBeInTheDocument();

    expect(screen.getByText("Pending offline receipt")).toBeInTheDocument();
    expect(screen.getByText("Waiting to sync")).toBeInTheDocument();
    expect(screen.getByText("Cash")).toBeInTheDocument();
    expect(screen.getByText("£200.00")).toBeInTheDocument();
  });

  it("shows the newest payments, 25 at a time", async () => {
    const base = mockDb.feePayments.find((row) => row.tenantId === TENANT.riverside)!;
    for (let n = 1; n <= 30; n += 1)
      mockDb.feePayments.push({
        ...base,
        id: `pay-many-${n}`,
        receiptNumber: `MANY-${n}`,
        receivedAt: new Date(Date.UTC(2099, 0, n)).toISOString(),
      });
    renderPayments();

    expect(await screen.findByText("MANY-30")).toBeInTheDocument();
    expect(screen.getByText("MANY-6")).toBeInTheDocument();
    expect(screen.queryByText("MANY-5")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(await screen.findByText("MANY-5")).toBeInTheDocument();
    expect(screen.queryByText("MANY-30")).not.toBeInTheDocument();
  });

  it("shows the empty state when no receipts exist", async () => {
    server.use(
      http.get("*/api/v1/fee-payments", () =>
        HttpResponse.json({ items: [], total: 0, page: 1, pageSize: 200 }),
      ),
    );
    renderPayments();

    expect(await screen.findByText("No payments recorded yet")).toBeInTheDocument();
  });
});
