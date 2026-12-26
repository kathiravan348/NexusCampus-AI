import { mockDb, resetMockDb, TENANT, TRIP } from "@nexus/mocks";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const route = "/campus/trips";
const T = { timeout: 5000 } as const;

afterEach(() => {
  resetMockDb();
});

describe("M66 journey attendance checkpoints UI", () => {
  beforeAll(async () => {
    await MODULES.find((m) => m.moduleId === "M66")?.load();
  }, 20_000);

  it("plans checkpoints with a helper, marks attendance, opens printable list and clears full count", async () => {
    const db = freshDb();
    await db.meta.put({ key: "deviceId", value: "dev-rv-admin-01" });
    const printSpy = vi.spyOn(window, "print").mockImplementation(() => undefined);
    try {
      renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES, db });
      const tripList = await screen.findByRole("list", { name: "Trips" }, T);
      const campCard = within(tripList)
        .getByText("Outdoor learning camp")
        .closest("li") as HTMLElement;
      fireEvent.click(within(campCard).getByRole("button", { name: "Show details" }));

      const section = await screen.findByRole(
        "region",
        { name: "Journey attendance checkpoints" },
        T,
      );
      expect(
        within(section).getByText("No journey checkpoints planned for this trip version yet."),
      ).toBeVisible();

      fireEvent.click(within(section).getByRole("button", { name: "Plan checkpoints" }));
      const planDialog = await screen.findByRole("dialog", { name: "Plan journey checkpoints" }, T);
      const names = within(planDialog).getAllByLabelText(/Checkpoint name/);
      const places = within(planDialog).getAllByLabelText(/Place name/);
      fireEvent.change(names[0]!, { target: { value: "Leaving campus" } });
      fireEvent.change(places[0]!, { target: { value: "North gate" } });
      fireEvent.change(names[1]!, { target: { value: "Return to campus" } });
      fireEvent.change(places[1]!, { target: { value: "North gate" } });
      fireEvent.click(within(planDialog).getByRole("button", { name: "Add helper" }));
      fireEvent.change(within(planDialog).getByLabelText(/Helper name/), {
        target: { value: "Samira Patel" },
      });
      fireEvent.change(within(planDialog).getByLabelText(/Helper role/), {
        target: { value: "Parent helper" },
      });
      fireEvent.click(within(planDialog).getByRole("button", { name: "Save" }));

      await screen.findByText("Journey checkpoints saved.", {}, T);
      const cpList = within(section).getByRole("list", { name: "Checkpoints" });
      expect(within(cpList).getByText(/1\. Leaving campus/)).toBeVisible();
      expect(within(cpList).getAllByText("Expected: 4 · Confirmed: 0 · Missing: 4")).toHaveLength(
        2,
      );

      // Open printable backup sheet and trigger print.
      fireEvent.click(within(section).getByRole("button", { name: "Printable list" }));
      const printDialog = await screen.findByRole(
        "dialog",
        { name: "Printable journey attendance list" },
        T,
      );
      expect(within(printDialog).getByText(/Trip version 2/)).toBeVisible();
      fireEvent.click(within(printDialog).getByRole("button", { name: "Print list" }));
      expect(printSpy).toHaveBeenCalledTimes(1);
      fireEvent.click(within(printDialog).getByRole("button", { name: "Close" }));

      // Mark all 4 people present at checkpoint 1, then clear departure.
      const firstCheckpoint = within(cpList).getByRole("list", { name: "Leaving campus" });
      const presentButtons = within(firstCheckpoint).getAllByRole("button", {
        name: "Mark present",
      });
      expect(presentButtons).toHaveLength(4);
      for (const btn of presentButtons) {
        fireEvent.click(btn);
      }
      await within(cpList).findByText("Expected: 4 · Confirmed: 4 · Missing: 0", {}, T);

      const clearButtons = within(cpList).getAllByRole("button", { name: "Clear departure" });
      fireEvent.click(clearButtons[0]!);
      const clearDialog = await screen.findByRole(
        "dialog",
        { name: "Clear checkpoint for departure" },
        T,
      );
      fireEvent.click(
        within(clearDialog).getByRole("button", { name: "Confirm full count and clear" }),
      );
      await screen.findByText("Checkpoint cleared for departure.", {}, T);
    } finally {
      printSpy.mockRestore();
    }
  });

  it("explains a refused start, then counts and clears offline from the waiting marks", async () => {
    const db = freshDb();
    // A day trip, so only the count is left to do; the nights are covered in TripReadiness.test.tsx.
    mockDb.tripVersions.find((v) => v.tripId === TRIP.rv.camp && v.version === 2)!.overnight =
      false;
    await db.meta.put({ key: "deviceId", value: "dev-rv-admin-01" });
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    try {
      renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES, db });
      const tripList = await screen.findByRole("list", { name: "Trips" }, T);
      const campCard = within(tripList)
        .getByText("Outdoor learning camp")
        .closest("li") as HTMLElement;
      fireEvent.click(within(campCard).getByRole("button", { name: "Show details" }));
      fireEvent.click(await within(campCard).findByRole("button", { name: "Start trip" }, T));
      await within(campCard).findByText(/Plan a departure checkpoint/, {}, T);

      const section = await screen.findByRole(
        "region",
        { name: "Journey attendance checkpoints" },
        T,
      );
      fireEvent.click(within(section).getByRole("button", { name: "Plan checkpoints" }));
      const plan = await screen.findByRole("dialog", { name: "Plan journey checkpoints" }, T);
      for (const field of [/Checkpoint name/, /Place name/])
        within(plan)
          .getAllByLabelText(field)
          .forEach((el, i) => fireEvent.change(el, { target: { value: `Gate ${i + 1}` } }));
      fireEvent.click(within(plan).getByRole("button", { name: "Save" }));
      await screen.findByText("Journey checkpoints saved.", {}, T);

      online.mockReturnValue(false);
      const first = await within(section).findByRole("list", { name: "Gate 1" }, T);
      const buttons = within(first).getAllByRole("button", { name: "Mark present" });
      for (const [index, button] of buttons.entries()) {
        await waitFor(() => expect(button).toBeEnabled(), T);
        fireEvent.click(button);
        await within(section).findByText(new RegExp(`Confirmed: ${index + 1} `), {}, T);
      }
      await within(section).findByText("Expected: 3 · Confirmed: 3 · Missing: 0", {}, T);
      expect(within(first).getAllByText("Pending")).toHaveLength(3);

      fireEvent.click(within(section).getAllByRole("button", { name: "Clear departure" })[0]!);
      const clear = await screen.findByRole(
        "dialog",
        { name: "Clear checkpoint for departure" },
        T,
      );
      fireEvent.click(within(clear).getByRole("button", { name: "Confirm full count and clear" }));
      await within(section).findByText("Cleared to depart", {}, T);
    } finally {
      online.mockRestore();
    }
  });
});
