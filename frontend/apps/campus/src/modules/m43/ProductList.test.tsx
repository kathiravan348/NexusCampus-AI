import { TENANT } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { ProductList } from "./ProductList";

describe("ProductList", () => {
  it("shows a bundle's items, earlier price and archived state", async () => {
    signInAs(persona(TENANT.harmony, "admin"));
    render(
      <AppProviders
        db={freshDb()}
        createClient={() =>
          createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <ProductList />
      </AppProviders>,
    );
    const list = await screen.findByRole("list", { name: "Products" });
    const bundle = within(list).getByText("Piano Starter Bundle").closest("li")!;
    expect(within(bundle).getByText("Bundle")).toBeInTheDocument();
    expect(within(bundle).getByText("Includes 2 items")).toBeInTheDocument();
    expect(within(bundle).getByText(/^was /)).toBeInTheDocument();
    const legacy = within(list).getByText("Legacy Annual Pass").closest("li")!;
    expect(within(legacy).getByText("Archived")).toBeInTheDocument();
    expect(within(legacy).getByText("Billed every year · 14 days free trial")).toBeInTheDocument();
    expect(within(list).queryByText("AI-drafted copy")).not.toBeInTheDocument();
  });
});
