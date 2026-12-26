import { resetMockDb, TENANT } from "@nexus/mocks";
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const route = "/campus/trips";
const T = { timeout: 5000 } as const;

afterEach(resetMockDb);

describe("M66 DrivingRuleDialog UI", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M66")?.load();
  }, 20_000);

  it("saves a verified institution driving rule with its source", async () => {
    const db = freshDb();
    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES, db });
    const tripList = await screen.findByRole("list", { name: "Trips" }, T);
    const card = within(tripList).getByText("Outdoor learning camp").closest("li") as HTMLElement;
    fireEvent.click(within(card).getByRole("button", { name: "Show details" }));

    const section = await screen.findByRole("region", { name: "Long journeys and hired buses" }, T);
    fireEvent.click(within(section).getByRole("button", { name: "Set driving rule" }));
    const dialog = await screen.findByRole("dialog", { name: "Verified driving-hours rule" }, T);
    fireEvent.change(within(dialog).getByLabelText("Longest drive without a break (minutes)"), {
      target: { value: "240" },
    });
    fireEvent.change(within(dialog).getByLabelText("Shortest break (minutes)"), {
      target: { value: "45" },
    });
    fireEvent.change(within(dialog).getByLabelText("Longest drive in a day (minutes)"), {
      target: { value: "540" },
    });
    fireEvent.change(within(dialog).getByLabelText("Rule source"), {
      target: { value: "Transport Act s.14" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Driving rule saved.", {}, T)).toBeVisible();
    expect(within(section).getByText(/Transport Act s\.14/)).toBeVisible();
  });
});
