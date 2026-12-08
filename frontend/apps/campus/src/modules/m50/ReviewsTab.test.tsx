import { APPRAISAL_IDS, mockDb, TENANT } from "@nexus/mocks";
import { getCached } from "@nexus/offline";
import { PERSIST_CACHE_KEY } from "@nexus/services";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

describe("ReviewsTab (M50)", () => {
  it("hides open review details offline and restores cached cycles with the offline notice", async () => {
    const tenant = TENANT.riverside;
    const ids = APPRAISAL_IDS[tenant];
    const review = mockDb.appraisalReviews.find((row) => row.id === ids.review)!;
    const cycle = mockDb.appraisalCycles.find((row) => row.id === ids.cycle)!;
    const admin = persona(tenant, "admin");
    const db = freshDb();
    const route = "/people/appraisal";
    const initial = renderApp(route, { as: admin, modules: MODULES, db });
    fireEvent.change(await screen.findByRole("combobox", { name: "Staff member" }), {
      target: { value: review.staffEmploymentId },
    });
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "Reviews" }));
    fireEvent.click(await screen.findByRole("button", { name: "View details" }));
    expect(await screen.findByText(review.managerComments!)).toBeInTheDocument();

    await waitFor(
      async () => {
        const cached = await getCached<{ clientState: { queries: { queryKey: unknown[] }[] } }>(
          db,
          { tenantId: admin.tenantId, userId: admin.userId },
          PERSIST_CACHE_KEY,
        );
        expect(
          cached?.data.clientState.queries.some((query) =>
            query.queryKey.includes("appraisal-cycles"),
          ),
        ).toBe(true);
      },
      { timeout: 5000 },
    );

    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    try {
      act(() => {
        window.dispatchEvent(new Event("offline"));
      });
      expect(await screen.findByText("Connect to see this")).toBeInTheDocument();
      expect(screen.queryByText(review.managerComments!)).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Hide details" })).not.toBeInTheDocument();

      initial.unmount();
      renderApp(route, { as: admin, modules: MODULES, db });
      fireEvent.change(await screen.findByRole("combobox", { name: "Staff member" }), {
        target: { value: review.staffEmploymentId },
      });
      fireEvent.mouseDown(await screen.findByRole("tab", { name: "Reviews" }));
      expect(await screen.findByText("Connect to see this")).toBeInTheDocument();
      expect(await screen.findByRole("heading", { name: cycle.name })).toBeInTheDocument();
      expect(screen.queryByRole("list", { name: "Reviews" })).not.toBeInTheDocument();
      expect(
        screen.getByText(
          "You are offline. Previously loaded information is available where saved.",
        ),
      ).toBeInTheDocument();

      fireEvent.mouseDown(screen.getByRole("tab", { name: "Observations" }));
      expect(await screen.findByText("Connect to see this")).toBeInTheDocument();
    } finally {
      online.mockRestore();
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
    }
  });
});
