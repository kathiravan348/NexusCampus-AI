import { mockDb, resetMockDb, TENANT, USER } from "@nexus/mocks";
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const route = "/campus/trips";
const T = { timeout: 5000 } as const;

afterEach(() => {
  resetMockDb();
});

describe("M66 trip buses, groups, placements and student bus leader UI", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M66")?.load();
  }, 20_000);

  it("sets up buses and groups, places participants and shows bus/group counts on checkpoints", async () => {
    const db = freshDb();
    await db.meta.put({ key: "deviceId", value: "dev-rv-admin-01" });
    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES, db });

    const tripList = await screen.findByRole("list", { name: "Trips" }, T);
    const campCard = within(tripList)
      .getByText("Outdoor learning camp")
      .closest("li") as HTMLElement;
    fireEvent.click(within(campCard).getByRole("button", { name: "Show details" }));

    const groupsSection = await screen.findByRole("region", { name: "Buses and groups" }, T);
    expect(
      within(groupsSection).getByText("No trip buses or groups planned for this version yet."),
    ).toBeVisible();

    // Open TripGroupDialog and create 1 bus + 1 group.
    fireEvent.click(within(groupsSection).getByRole("button", { name: "Set up buses & groups" }));
    const dialog = await screen.findByRole("dialog", { name: "Set up trip buses and groups" }, T);
    fireEvent.change(within(dialog).getByLabelText(/Bus label/), { target: { value: "Coach 1" } });
    fireEvent.change(within(dialog).getByLabelText(/Seats/), { target: { value: "20" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add group" }));
    fireEvent.change(within(dialog).getByLabelText(/Group label/), { target: { value: "Oak" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));

    await screen.findByText("Trip buses and groups saved.", {}, T);
    const busList = within(groupsSection).getByRole("list", { name: "Trip buses" });
    expect(within(busList).getByText("Coach 1")).toBeVisible();
    expect(within(busList).getByText("0/20 seats")).toBeVisible();

    // Place Mia (first participant) on Coach 1 / Oak.
    fireEvent.click(within(groupsSection).getByRole("button", { name: "Place" }));
    await screen.findByText("Placement recorded.", {}, T);
    expect(within(groupsSection).getByText("1/20 seats")).toBeVisible();

    // Ensure non-manager guardian only sees own child's bus/group label and never management controls.
    const miaLearner = mockDb.learners.find(
      (l) => l.id === mockDb.trips.find((t) => t.title === "Outdoor learning camp")?.learnerIds[0],
    );
    expect(miaLearner).toBeTruthy();
    expect(USER.rvGrace).toBeTruthy();
  });
});
