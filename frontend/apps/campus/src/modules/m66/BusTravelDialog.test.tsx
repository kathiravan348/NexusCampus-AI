import { resetMockDb, TENANT } from "@nexus/mocks";
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const T = { timeout: 5000 } as const;

afterEach(resetMockDb);

describe("M66 BusTravelDialog UI", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M66")?.load();
  }, 20_000);

  it("saves a stop with its count and a driving period for one bus", async () => {
    renderApp("/campus/trips", {
      as: persona(TENANT.riverside, "admin"),
      modules: MODULES,
      db: freshDb(),
    });
    const tripList = await screen.findByRole("list", { name: "Trips" }, T);
    const card = within(tripList).getByText("Outdoor learning camp").closest("li") as HTMLElement;
    fireEvent.click(within(card).getByRole("button", { name: "Show details" }));
    const groups = await screen.findByRole("region", { name: "Buses and groups" }, T);
    fireEvent.click(within(groups).getByRole("button", { name: "Set up buses & groups" }));
    const setup = await screen.findByRole("dialog", { name: "Set up trip buses and groups" }, T);
    fireEvent.change(within(setup).getByLabelText(/Bus label/), { target: { value: "Coach 1" } });
    fireEvent.click(within(setup).getByRole("button", { name: "Save" }));
    await screen.findByText("Trip buses and groups saved.", {}, T);

    const travel = await screen.findByRole("region", { name: "Long journeys and hired buses" }, T);
    expect(
      await within(travel).findByText(
        "Choose a school vehicle or record a hired bus before departure.",
        {},
        T,
      ),
    ).toBeVisible();
    fireEvent.click(within(travel).getByRole("button", { name: "Plan stops and drivers" }));
    const dialog = await screen.findByRole("dialog", { name: "Stops and drivers – Coach 1" }, T);
    fireEvent.click(within(dialog).getByRole("button", { name: "Add stop" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(/Give each stop a place/);

    const set = (label: string, value: string) =>
      fireEvent.change(within(dialog).getByLabelText(label), { target: { value } });
    set("Place", "Highway Plaza");
    set("Planned time", "2026-12-20T09:00");
    fireEvent.click(within(dialog).getByRole("button", { name: "Add driving period" }));
    const driver = within(dialog).getByLabelText("Driver") as HTMLSelectElement;
    fireEvent.change(driver, { target: { value: driver.options[1]!.value } });
    set("Starts driving", "2026-12-20T06:00");
    set("Stops driving", "2026-12-20T08:30");
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));

    expect(await screen.findByText("Stops and drivers saved.", {}, T)).toBeVisible();
    expect(
      await within(travel).findByText(/Rest stop · Highway Plaza .* 30 min/, {}, T),
    ).toBeVisible();
    expect(within(travel).getByText(/^Main driver: /)).toBeVisible();
  });
});
