import { resetMockDb, TENANT } from "@nexus/mocks";
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const route = "/campus/trips";
const T = { timeout: 5000 } as const;

afterEach(resetMockDb);

describe("M66 TripTravel UI", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M66")?.load();
  }, 20_000);

  it("shows unconfigured driving-rule notice without claiming safe", async () => {
    const db = freshDb();
    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES, db });
    const tripList = await screen.findByRole("list", { name: "Trips" }, T);
    const card = within(tripList).getByText("Outdoor learning camp").closest("li") as HTMLElement;
    fireEvent.click(within(card).getByRole("button", { name: "Show details" }));

    const section = await screen.findByRole("region", { name: "Long journeys and hired buses" }, T);
    expect(
      within(section).getByText(
        "No verified driving-hours rule is entered for this institution. Driving periods are not checked against a rule.",
      ),
    ).toBeVisible();
  });
});
