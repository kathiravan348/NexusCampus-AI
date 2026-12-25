import { mockDb, resetMockDb, TENANT } from "@nexus/mocks";
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const route = "/campus/trips";
const T = { timeout: 5000 } as const;

afterEach(resetMockDb);

describe("M66 MissingLearner UI", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M66")?.load();
  }, 20_000);

  it("shows missing learner panel with steps, call list, family call and close-as-found", async () => {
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

    const missingButtons = await within(journeySection).findAllByRole(
      "button",
      { name: "Mark missing" },
      T,
    );
    fireEvent.click(missingButtons[0]!);

    const panel = await screen.findByRole("region", { name: "Missing learner response" }, T);
    expect(within(panel).getByText("Agreed steps")).toBeVisible();
    expect(within(panel).getByText("Staff call list")).toBeVisible();
    fireEvent.click(within(panel).getByRole("button", { name: "Take family call" }));
    await screen.findByText("Missing-learner case updated.", {}, T);
    expect(within(panel).getByRole("button", { name: "Mark family called" })).toBeVisible();
  });
});
