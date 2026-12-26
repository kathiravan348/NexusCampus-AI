import { CAMPUS_EVENT, mockDb, resetMockDb, TENANT } from "@nexus/mocks";
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const T = { timeout: 5000 } as const;

afterEach(resetMockDb);

describe("M66 OccasionPicker & Plan the journey UI (NEX-836)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M66")?.load();
    await MODULES.find((m) => m.moduleId === "M64")?.load();
  }, 20_000);

  it("opens prefilled trip form from URL occasion params, saves without auto-creating, and shows source cancel warning", async () => {
    const db = freshDb();
    renderApp(
      `/campus/trips?occasion=event&sourceId=${encodeURIComponent(CAMPUS_EVENT.rv.alumniConcert)}`,
      { as: persona(TENANT.riverside, "admin"), modules: MODULES, db },
    );

    // Form opens prefilled for review — nothing created yet.
    const dialog = await screen.findByRole("dialog", { name: "Plan trip" }, T);
    await screen.findByDisplayValue("Winter Alumni Concert", {}, T);
    expect(
      within(dialog).getByText(
        "Event registration, a squad place or a hall ticket is not trip consent. Risk assessment, consent and counts still apply.",
      ),
    ).toBeVisible();

    // Save creates the trip only when the manager clicks Save.
    fireEvent.click(within(dialog).getByRole("button", { name: "Save trip" }));
    expect(await screen.findByText("Trip planned", {}, T)).toBeVisible();

    // Cancel source event and open trip details -> warning shown, trip NOT cancelled.
    const ev = mockDb.campusEvents.find((e) => e.id === CAMPUS_EVENT.rv.alumniConcert)!;
    mockDb.campusEvents[mockDb.campusEvents.indexOf(ev)] = { ...ev, status: "cancelled" };

    const tripList = await screen.findByRole("list", { name: "Trips" }, T);
    const card = within(tripList).getByText("Winter Alumni Concert").closest("li") as HTMLElement;
    fireEvent.click(within(card).getByRole("button", { name: "Show details" }));

    const occSection = await screen.findByRole("region", { name: "Linked occasion" }, T);
    expect(
      await within(occSection).findByText(
        "The source record was cancelled. This journey was not cancelled automatically — review and cancel it if needed.",
        {},
        T,
      ),
    ).toBeVisible();
  });

  it("hides Plan the journey on events when M66 is switched off", async () => {
    const ent = mockDb.entitlements.find(
      (e) => e.tenantId === TENANT.riverside && e.moduleId === "M66",
    )!;
    mockDb.entitlements[mockDb.entitlements.indexOf(ent)] = { ...ent, enabled: false };

    const db = freshDb();
    renderApp("/campus/events", { as: persona(TENANT.riverside, "admin"), modules: MODULES, db });
    await screen.findByText("Winter Alumni Concert", {}, T);
    expect(screen.queryByRole("button", { name: "Plan the journey" })).toBeNull();
  });
});
