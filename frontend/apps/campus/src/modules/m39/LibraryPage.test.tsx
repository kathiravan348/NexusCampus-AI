import { getCached } from "@nexus/offline";
import { mockDb, TENANT } from "@nexus/mocks";
import { PERSIST_CACHE_KEY } from "@nexus/services";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const route = "/teaching/library";

function openTab(name: string) {
  fireEvent.mouseDown(screen.getByRole("tab", { name }));
}

describe("LibraryPage", () => {
  it("lets a Northbridge learner search the catalogue and see only their own borrowing", async () => {
    const reason = mockDb.readingRecommendations.find((r) => r.tenantId === TENANT.northbridge)!;
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((k) =>
      vi.spyOn(console, k),
    );
    try {
      renderApp(route, { as: persona(TENANT.northbridge, "learner"), modules: MODULES });
      expect(await screen.findByRole("heading", { level: 1, name: "Library" })).toBeInTheDocument();
      fireEvent.change(await screen.findByLabelText("Search title, author or subject"), {
        target: { value: "graph" },
      });
      expect(screen.getByText("Graph Problems for the Lab")).toBeInTheDocument();
      expect(screen.queryByText("Algorithms by Hand")).not.toBeInTheDocument();
      fireEvent.change(screen.getByLabelText("Search title, author or subject"), {
        target: { value: "algorithms by" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Open" }));
      expect(await screen.findByText("0 of 2 copies available")).toBeInTheDocument();
      expect(screen.getByText("Lost")).toBeInTheDocument();

      openTab("My library");
      expect(await screen.findByRole("heading", { name: "You" })).toBeInTheDocument();
      expect(await screen.findByText("Returned")).toBeInTheDocument();
      expect(screen.getByText("Paid")).toBeInTheDocument();
      expect(screen.getByText("AI suggestion")).toBeInTheDocument();
      expect(screen.getByText(`Why: ${reason.reason}`)).toBeInTheDocument();
      // Another learner's lost loan and a staff member's overdue loan stay private (G-6).
      expect(screen.queryByText("Overdue")).not.toBeInTheDocument();
      expect(screen.queryByText("Lost")).not.toBeInTheDocument();
      expect(screen.getAllByRole("heading", { level: 2 })).toHaveLength(1);
      for (const spy of spies) expect(JSON.stringify(spy.mock.calls)).not.toContain(reason.reason);
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });

  it("shows a Riverside guardian no reading history, holds or suggestions of their child", async () => {
    const mia = mockDb.readingRecommendations.find((r) => r.tenantId === TENANT.riverside)!;
    renderApp(route, { as: persona(TENANT.riverside, "guardian"), modules: MODULES });
    await screen.findByRole("heading", { level: 1, name: "Library" });
    openTab("My library");
    expect(
      await screen.findByText("Nothing borrowed, reserved or suggested yet."),
    ).toBeInTheDocument();
    expect(screen.queryByText(`Why: ${mia.reason}`)).not.toBeInTheDocument();
  });

  it("gives Riverside circulation staff the desk with borrower names", async () => {
    const loan = mockDb.libraryLoans.find(
      (l) => l.tenantId === TENANT.riverside && l.status === "active",
    )!;
    const learner = mockDb.learners.find((l) => l.roleProfileId === loan.borrowerProfileId)!;
    const person = mockDb.people.find((p) => p.id === learner.personId)!;
    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
    await screen.findByRole("heading", { level: 1, name: "Library" });
    openTab("Circulation");
    const loans = (await screen.findByRole("heading", { name: "Current loans" })).parentElement!;
    expect(await within(loans).findByText("Pond Life Sketchbook")).toBeInTheDocument();
    expect(await within(loans).findByText(person.legalName)).toBeInTheDocument();
    expect(screen.getByText("No open fines.")).toBeInTheDocument();
  });

  it("hides the desk from a Riverside teacher", async () => {
    renderApp(route, { as: persona(TENANT.riverside, "teacher"), modules: MODULES });
    await screen.findByRole("heading", { level: 1, name: "Library" });
    expect(screen.getByRole("tab", { name: "My library" })).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Circulation" })).not.toBeInTheDocument();
  });

  it("shows Little Steps an empty catalogue", async () => {
    renderApp(route, { as: persona(TENANT.littleSteps, "admin"), modules: MODULES });
    expect(await screen.findByText("The catalogue has no titles yet.")).toBeInTheDocument();
  });

  it("keeps the cached catalogue readable offline (L2)", async () => {
    const who = persona(TENANT.riverside, "learner");
    const db = freshDb();
    const original = renderApp(route, { as: who, modules: MODULES, db });
    expect(await screen.findByText("Pond Life Sketchbook")).toBeInTheDocument();
    await waitFor(
      async () => {
        const cached = await getCached<{ clientState: { queries: { queryKey: unknown[] }[] } }>(
          db,
          { tenantId: who.tenantId, userId: who.userId },
          PERSIST_CACHE_KEY,
        );
        expect(
          cached?.data.clientState.queries.some((q) =>
            JSON.stringify(q.queryKey).includes("catalogue-records"),
          ),
        ).toBe(true);
      },
      { timeout: 4000 },
    );
    original.unmount();
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    try {
      act(() => {
        window.dispatchEvent(new Event("offline"));
      });
      renderApp(route, { as: who, modules: MODULES, db });
      expect(await screen.findByText("Pond Life Sketchbook")).toBeInTheDocument();
      expect(await screen.findByTestId("last-synced")).toHaveTextContent(/^Last synced /);
    } finally {
      online.mockRestore();
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
    }
  });
});
