import { mockDb, STORE_PRODUCT, TENANT } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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

function renderAs(tenant: string, role: string) {
  signInAs(persona(tenant, role));
  render(
    <AppProviders
      db={freshDb()}
      createClient={() => createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <ProductList />
    </AppProviders>,
  );
}

const product = (id: string) => mockDb.storeProducts.find((row) => row.id === id)!;

describe("ProductList writes", () => {
  it("publishes an AI-drafted product after a confirm that names the AI copy, then archives one", async () => {
    renderAs(TENANT.apex, "admin");
    const list = await screen.findByRole("list", { name: "Products" });
    const draft = within(list).getByText("Algebra Revision Sprint").closest("li")!;
    fireEvent.click(await within(draft).findByRole("button", { name: "Publish" }));
    expect(
      within(draft).getByText(
        "Its page copy was drafted by AI and will be published as written. Publish now?",
      ),
    ).toBeInTheDocument();
    fireEvent.click(within(draft).getByRole("button", { name: "Yes, continue" }));
    await waitFor(() => expect(product(STORE_PRODUCT.axAiDraft).status).toBe("published"));
    expect(product(STORE_PRODUCT.axAiDraft).publishedByStaffProfileId).not.toBeNull();

    const pass = within(list).getByText("Apex Monthly Pass").closest("li")!;
    fireEvent.click(within(pass).getByRole("button", { name: "Archive" }));
    fireEvent.click(within(pass).getByRole("button", { name: "Yes, continue" }));
    await waitFor(() => expect(product(STORE_PRODUCT.axSubscription).status).toBe("archived"));
    await waitFor(() =>
      expect(within(pass).queryByRole("button", { name: "Archive" })).not.toBeInTheDocument(),
    );
  });

  it("refuses to archive a product inside a published bundle with a fixed text", async () => {
    renderAs(TENANT.harmony, "admin");
    const list = await screen.findByRole("list", { name: "Products" });
    const course = within(list).getByText("Sight-Reading Course").closest("li")!;
    fireEvent.click(await within(course).findByRole("button", { name: "Archive" }));
    fireEvent.click(within(course).getByRole("button", { name: "Yes, continue" }));
    expect(
      await within(course).findByText(
        "This product changed, is part of a published bundle, or its bundle items are not all published. Refresh and try again.",
      ),
    ).toBeInTheDocument();
    expect(product(STORE_PRODUCT.hmCourse).status).toBe("published");
  });

  it("gives a teacher no store writes", async () => {
    renderAs(TENANT.apex, "teacher");
    const list = await screen.findByRole("list", { name: "Products" });
    expect(within(list).getByText("Algebra Revision Sprint")).toBeInTheDocument();
    expect(within(list).queryByRole("button", { name: "Publish" })).not.toBeInTheDocument();
    expect(within(list).queryByRole("button", { name: "Archive" })).not.toBeInTheDocument();
  });
});
