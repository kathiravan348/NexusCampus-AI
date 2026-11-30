import { mockDb, TENANT } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { CatalogueRecordView } from "./CatalogueRecordView";

function renderView(title: string) {
  const record = mockDb.catalogueRecords.find((r) => r.title === title)!;
  signInAs(persona(TENANT.riverside, "learner"));
  render(
    <AppProviders
      db={freshDb()}
      createClient={() => createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <CatalogueRecordView recordId={record.id} />
    </AppProviders>,
  );
  return record;
}

describe("CatalogueRecordView", () => {
  it("lists every copy with its status and the available count", async () => {
    const record = renderView("Pond Life Sketchbook");
    expect(await screen.findByRole("heading", { name: record.title })).toBeInTheDocument();
    expect(await screen.findByText("1 of 4 copies available")).toBeInTheDocument();
    const copies = screen.getByRole("list", { name: "Copies" });
    for (const status of ["Available", "On loan", "On hold", "In repair"])
      expect(within(copies).getByText(status)).toBeInTheDocument();
  });

  it("explains a digital record has no copies to borrow", async () => {
    renderView("River Habitats Field Guide");
    expect(
      await screen.findByText(
        "Read online through the library's digital provider; there are no copies to borrow.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText("No copies on the shelves yet.")).not.toBeInTheDocument();
  });
});
