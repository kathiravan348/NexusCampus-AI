import { mockDb, STORE_ORDER, TENANT } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { OrderList } from "./OrderList";

describe("OrderList", () => {
  it("shows a refunded order's coupon and a failed one without a payment time", async () => {
    signInAs(persona(TENANT.harmony, "teacher"));
    render(
      <AppProviders
        db={freshDb()}
        createClient={() =>
          createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <OrderList />
      </AppProviders>,
    );
    const list = await screen.findByRole("list", { name: "Orders" });
    const refunded = within(list).getByText("Refunded").closest("li")!;
    fireEvent.click(within(refunded).getByRole("button", { name: "Show details" }));
    expect(await within(refunded).findByText("Coupon HARMONY20")).toBeInTheDocument();
    expect(within(refunded).getByText(/^Paid (?!through)/)).toBeInTheDocument();
    expect(within(refunded).getByRole("button", { name: "Hide details" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    const failed = within(list).getByText("Payment failed").closest("li")!;
    fireEvent.click(within(failed).getByRole("button", { name: "Show details" }));
    expect(await within(failed).findByText(/^Paid through /)).toBeInTheDocument();
    expect(within(failed).queryByText(/^Paid (?!through)/)).not.toBeInTheDocument();
    expect(within(failed).getByText(/^Buyer: g•••@family\.test$/)).toBeInTheDocument();
  });
});

function renderAs(tenant: string, role: string) {
  signInAs(persona(tenant, role));
  render(
    <AppProviders
      db={freshDb()}
      createClient={() => createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <OrderList />
    </AppProviders>,
  );
}

const order = (id: string) => mockDb.storeOrders.find((row) => row.id === id)!;

function orderRow(list: HTMLElement, status: string) {
  return within(list).getByText(status).closest("li")!;
}

describe("OrderList writes", () => {
  it("refunds a paid demo order in full after a confirm with the total", async () => {
    renderAs(TENANT.apex, "admin");
    const list = await screen.findByRole("list", { name: "Orders" });
    const paid = orderRow(list, "Paid");
    expect(
      within(orderRow(list, "Waiting for payment")).queryByRole("button", { name: "Refund" }),
    ).toBeNull();
    fireEvent.click(within(paid).getByRole("button", { name: "Refund" }));
    expect(within(paid).getByText(/^Refund .+ in full\?$/)).toBeInTheDocument();
    fireEvent.click(within(paid).getByRole("button", { name: "Yes, refund" }));
    await waitFor(() => expect(order(STORE_ORDER.axPaid).status).toBe("refunded"));
  });

  it("explains that another payment provider cannot refund yet", async () => {
    const index = mockDb.storeOrders.findIndex((row) => row.id === STORE_ORDER.axPaid);
    mockDb.storeOrders[index] = { ...mockDb.storeOrders[index]!, provider: "razorpay" };
    renderAs(TENANT.apex, "admin");
    const list = await screen.findByRole("list", { name: "Orders" });
    const paid = orderRow(list, "Paid");
    fireEvent.click(within(paid).getByRole("button", { name: "Refund" }));
    fireEvent.click(within(paid).getByRole("button", { name: "Yes, refund" }));
    expect(
      await within(paid).findByText("Refunds for this payment provider are not available yet."),
    ).toBeInTheDocument();
    expect(order(STORE_ORDER.axPaid).status).toBe("paid");
  });

  it("disables refunds offline with the reason", async () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    try {
      renderAs(TENANT.apex, "admin");
      const list = await screen.findByRole("list", { name: "Orders" });
      online.mockReturnValue(false);
      act(() => {
        window.dispatchEvent(new Event("offline"));
      });
      const paid = orderRow(list, "Paid");
      expect(within(paid).getByRole("button", { name: "Refund" })).toBeDisabled();
      expect(within(paid).getByText("Connect to save this change.")).toBeInTheDocument();
    } finally {
      online.mockRestore();
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
    }
  });

  it("shows a teacher no refund button", async () => {
    renderAs(TENANT.apex, "teacher");
    const list = await screen.findByRole("list", { name: "Orders" });
    expect(within(list).getByText("Paid")).toBeInTheDocument();
    expect(within(list).queryByRole("button", { name: "Refund" })).not.toBeInTheDocument();
  });
});
