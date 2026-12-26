import { mockDb, resetMockDb, TENANT, TRIP } from "@nexus/mocks";
import { server } from "@nexus/mocks/node";
import { fireEvent, screen, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const T = { timeout: 5000 } as const;
afterEach(resetMockDb);

describe("Family count messages (NEX-837)", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M66")?.load();
  }, 20_000);

  it("shows a completed count of the own child with its time", async () => {
    const [learnerId] = mockDb.trips.find((t) => t.id === TRIP.rv.camp)!.learnerIds;
    const row = {
      id: "tmg-test",
      learnerId: learnerId!,
      name: "Mia",
      kind: "left",
      countedAt: "2026-12-20T08:05:00Z",
    };
    server.use(
      http.get("*/api/v1/trips/:id/messages", () =>
        HttpResponse.json({ tripId: TRIP.rv.camp, items: [row] }),
      ),
    );
    renderApp("/campus/trips", {
      as: persona(TENANT.riverside, "guardian"),
      modules: MODULES,
      db: freshDb(),
    });
    const list = await screen.findByRole("list", { name: "Trips" }, T);
    const card = within(list).getByText("Outdoor learning camp").closest("li") as HTMLElement;
    fireEvent.click(within(card).getByRole("button", { name: "Show details" }));
    const section = await within(card).findByRole("region", { name: "Counts of your child" }, T);
    expect(await within(section).findByText("Mia left school", {}, T)).toBeVisible();
    expect(within(section).getByText(/^Counted at .*2026/)).toBeVisible();
  });
});
