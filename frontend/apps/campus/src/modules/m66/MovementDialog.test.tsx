import { mockDb, resetMockDb, TENANT } from "@nexus/mocks";
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const route = "/campus/trips";
const T = { timeout: 5000 } as const;

afterEach(resetMockDb);

describe("M66 MovementDialog UI", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M66")?.load();
  }, 20_000);

  it("records a hospital movement with only learner and accompanying staff (no diagnosis field)", async () => {
    const db = freshDb();
    await db.meta.put({ key: "deviceId", value: "dev-rv-admin-01" });
    const museum = mockDb.trips.find((t) => t.title === "Science museum visit");
    if (museum) museum.status = "confirmed";
    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES, db });

    const tripList = await screen.findByRole("list", { name: "Trips" }, T);
    const card = within(tripList).getByText("Science museum visit").closest("li") as HTMLElement;
    fireEvent.click(within(card).getByRole("button", { name: "Show details" }));

    const journeySection = await screen.findByRole(
      "region",
      { name: "Journey attendance checkpoints" },
      T,
    );
    fireEvent.click(within(journeySection).getByRole("button", { name: "Plan checkpoints" }));
    const planDialog = await screen.findByRole("dialog", { name: "Plan journey checkpoints" }, T);
    const names = within(planDialog).getAllByLabelText(/Checkpoint name/);
    const places = within(planDialog).getAllByLabelText(/Place name/);
    fireEvent.change(names[0]!, { target: { value: "Leaving campus" } });
    fireEvent.change(places[0]!, { target: { value: "Main gate" } });
    fireEvent.change(names[1]!, { target: { value: "Return" } });
    fireEvent.change(places[1]!, { target: { value: "Main gate" } });
    fireEvent.click(within(planDialog).getByRole("button", { name: "Save" }));
    await screen.findByText("Journey checkpoints saved.", {}, T);

    const section = await screen.findByRole("region", { name: "Joining, leaving and missing" }, T);
    fireEvent.click(within(section).getByRole("button", { name: "Record movement" }));
    const dialog = await screen.findByRole("dialog", { name: "Record trip movement" }, T);
    fireEvent.change(within(dialog).getByLabelText("Movement type"), {
      target: { value: "hospital" },
    });
    expect(within(dialog).queryByLabelText(/diagnosis/i)).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await screen.findByText("Movement recorded.", {}, T);
  });
});
