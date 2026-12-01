import { TENANT } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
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
