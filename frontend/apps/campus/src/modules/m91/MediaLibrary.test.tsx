import { MEDIA_ITEM, mockDb, TENANT } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { MediaLibrary } from "./MediaLibrary";

function renderLibrary() {
  signInAs(persona(TENANT.littleSteps, "teacher"));
  render(
    <AppProviders
      db={freshDb()}
      createClient={() => createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MediaLibrary />
    </AppProviders>,
  );
}

describe("MediaLibrary", () => {
  it("shows consent state, visibility and a tagged count, never learner names", async () => {
    const items = mockDb.mediaItems.filter((m) => m.tenantId === TENANT.littleSteps);
    renderLibrary();
    const list = await screen.findByRole("list", { name: "Media items" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(items.length);
    expect(screen.getByText("block-tower.jpg")).toBeInTheDocument();
    expect(screen.getByText("Families of tagged learners")).toBeInTheDocument();
    expect(screen.getByText("Staff only")).toBeInTheDocument();
    expect(screen.getByText("1 learner tagged")).toBeInTheDocument();
    expect(screen.getByText("2 learners tagged")).toBeInTheDocument();
    expect(screen.queryByText(/Ishaan|Kavya/)).not.toBeInTheDocument();
  });

  it("labels AI captions", async () => {
    const item = mockDb.mediaItems.find((m) => m.id === MEDIA_ITEM.lsActivity)!;
    item.aiCaption = { text: "Blocks stacked into a tall tower.", tier: "multimodal" };
    renderLibrary();
    const label = await screen.findByText("AI caption");
    expect(label.closest("p")).toHaveTextContent("Blocks stacked into a tall tower.");
  });

  it("shows the empty state", async () => {
    mockDb.mediaItems = mockDb.mediaItems.filter((m) => m.tenantId !== TENANT.littleSteps);
    renderLibrary();
    expect(await screen.findByText("No photos or videos yet.")).toBeInTheDocument();
  });
});
