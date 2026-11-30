import { TENANT } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { CatalogueList } from "./CatalogueList";

function renderList() {
  signInAs(persona(TENANT.riverside, "teacher"));
  const onOpen = vi.fn();
  render(
    <AppProviders
      db={freshDb()}
      createClient={() => createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <CatalogueList onOpen={onOpen} />
    </AppProviders>,
  );
  return onOpen;
}

describe("CatalogueList", () => {
  it("marks digital and AI-catalogued records and opens a record", async () => {
    const onOpen = renderList();
    const list = await screen.findByRole("list", { name: "Catalogue records" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    expect(within(list).getByText("Digital")).toBeInTheDocument();
    expect(
      within(list).getByText("Catalogued with AI from a photo and checked by library staff."),
    ).toBeInTheDocument();
    fireEvent.click(within(list).getAllByRole("button", { name: "Open" })[0]!);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("filters by kind and shows a no-match state", async () => {
    renderList();
    await screen.findByRole("list", { name: "Catalogue records" });
    fireEvent.change(screen.getByLabelText("Kind"), { target: { value: "digital_resource" } });
    expect(screen.getByText("River Habitats Field Guide")).toBeInTheDocument();
    expect(screen.queryByText("Pond Life Sketchbook")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Search title, author or subject"), {
      target: { value: "no such title" },
    });
    expect(screen.getByText("No titles match your search.")).toBeInTheDocument();
  });
});
