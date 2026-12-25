import { mockDb, resetMockDb, TENANT } from "@nexus/mocks";
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const route = "/campus/trips";
const T = { timeout: 5000 } as const;

afterEach(resetMockDb);

describe("M66 TripMovements UI", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M66")?.load();
  }, 20_000);

  it("renders movements section and updates missing-learner timer", async () => {
    const db = freshDb();
    await db.meta.put({ key: "deviceId", value: "dev-rv-admin-01" });
    const museum = mockDb.trips.find((t) => t.title === "Science museum visit");
    if (museum) museum.status = "running";
    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES, db });

    const tripList = await screen.findByRole("list", { name: "Trips" }, T);
    const card = within(tripList).getByText("Science museum visit").closest("li") as HTMLElement;
    fireEvent.click(within(card).getByRole("button", { name: "Show details" }));

    const section = await screen.findByRole("region", { name: "Joining, leaving and missing" }, T);
    const input = within(section).getByLabelText("Escalation timer (minutes)");
    fireEvent.change(input, { target: { value: "25" } });
    fireEvent.click(within(section).getByRole("button", { name: "Save" }));
    const saved = await screen.findByText("Missing-learner timer saved.", {}, T);
    expect(saved).toBeVisible();
  });
});
