import { mockDb, resetMockDb, TENANT, TRIP } from "@nexus/mocks";
import { server } from "@nexus/mocks/node";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const T = { timeout: 5000 } as const;
afterEach(resetMockDb);

describe("Consent changes (NEX-837)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M66")?.load();
  }, 20_000);

  it("shows the family the old and the new plan side by side before it decides", async () => {
    const now = mockDb.tripVersions.find((v) => v.tripId === TRIP.rv.camp && v.version === 2)!;
    now.destination = "Forest centre";
    now.costPerLearner = 5200;
    renderApp("/campus/trips", {
      as: persona(TENANT.riverside, "guardian"),
      modules: MODULES,
      db: freshDb(),
    });
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Consents" }, T));
    fireEvent.click(await screen.findByRole("button", { name: "Give consent" }, T));
    const dialog = await screen.findByRole("dialog", { name: "Give trip consent" }, T);
    fireEvent.change(within(dialog).getByLabelText(/^Trip/), { target: { value: TRIP.rv.camp } });
    const table = await within(dialog).findByRole(
      "table",
      { name: "What changed in this trip" },
      T,
    );
    const place = within(table).getByRole("row", { name: /Destination/ });
    expect(within(place).getByText("Outdoor learning centre")).toBeVisible();
    expect(within(place).getByText("Forest centre")).toBeVisible();
    expect(within(place).getByText("Changed")).toBeVisible();
    const cost = within(table).getByRole("row", { name: /Cost/ });
    expect(cost).toHaveTextContent(/45\.00.*52\.00/);
    const leaves = within(table).getByRole("row", { name: /Leaves/ });
    expect(within(leaves).queryByText("Changed")).toBeNull();
  });

  it("lists missing consents by version for a manager", async () => {
    const v2 = mockDb.tripConsents.findIndex(
      (c) => c.tripId === TRIP.rv.camp && c.tripVersion === 2,
    );
    mockDb.tripConsents.splice(v2, 1);
    renderApp("/campus/trips", {
      as: persona(TENANT.riverside, "admin"),
      modules: MODULES,
      db: freshDb(),
    });
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Consents" }, T));
    const pick = await screen.findByLabelText("Trip", {}, T);
    await screen.findByRole("option", { name: "Outdoor learning camp" }, T);
    fireEvent.change(pick, { target: { value: TRIP.rv.camp } });
    const section = await screen.findByRole("region", { name: "Consent by plan version" }, T);
    expect(within(section).getByText("No answer yet")).toBeVisible();
    expect(within(section).getByText("1 learner agreed")).toBeVisible();
  });

  it("hides the list from staff who may not open the readiness of the trip", async () => {
    server.use(
      http.get("*/api/v1/trips/:id/readiness", () =>
        HttpResponse.json(
          {
            error: { code: "not_found", message: "Not found", details: null, correlationId: "c-1" },
          },
          { status: 404 },
        ),
      ),
    );
    renderApp("/campus/trips", {
      as: persona(TENANT.riverside, "admin"),
      modules: MODULES,
      db: freshDb(),
    });
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Consents" }, T));
    const pick = await screen.findByLabelText("Trip", {}, T);
    await screen.findByRole("option", { name: "Outdoor learning camp" }, T);
    fireEvent.change(pick, { target: { value: TRIP.rv.camp } });
    await waitFor(() => expect(screen.queryByRole("status", { name: /Loading/ })).toBeNull(), T);
    await waitFor(
      () => expect(screen.queryByRole("region", { name: "Consent by plan version" })).toBeNull(),
      T,
    );
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });
});
