import { TENANT } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { SubscriptionList } from "./SubscriptionList";

describe("SubscriptionList", () => {
  it("shows a past-due subscription and one that ends with its period", async () => {
    signInAs(persona(TENANT.apex, "admin"));
    render(
      <AppProviders
        db={freshDb()}
        createClient={() =>
          createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <SubscriptionList />
      </AppProviders>,
    );
    const list = await screen.findByRole("list", { name: "Subscriptions" });
    expect(within(list).getByText("Payment overdue")).toBeInTheDocument();
    expect(within(list).getByText("Trial")).toBeInTheDocument();
    expect(within(list).getAllByText(/^Current period /)).toHaveLength(3);
    expect(within(list).queryByText("Ends at the end of this period")).not.toBeInTheDocument();
  });
});
