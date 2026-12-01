import { getCached } from "@nexus/offline";
import { TENANT } from "@nexus/mocks";
import { PERSIST_CACHE_KEY } from "@nexus/services";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const route = "/teaching/surveys";
const open = async (title: string) => {
  const list = await screen.findByRole("list", { name: "Surveys" });
  const row = within(list).getByText(title).closest("li")!;
  fireEvent.click(within(row).getByRole("button", { name: "Open" }));
};

describe("SurveysPage", () => {
  it("shows a Northbridge admin results, a published AI summary and the instructor survey", async () => {
    renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
    expect(await screen.findByRole("heading", { level: 1, name: "Surveys" })).toBeInTheDocument();
    await open("CS101 Lab Experience Check-in");
    expect(await screen.findByText("Average 4.4 of 5")).toBeInTheDocument();
    expect(screen.getByText("Live walkthrough: 3 answers")).toBeInTheDocument();
    expect(screen.getByText("No results yet.")).toBeInTheDocument();
    expect(
      screen.getByText("Free-text answers are summarised below; they are never listed."),
    ).toBeInTheDocument();
    expect(await screen.findByText("AI summary")).toBeInTheDocument();
    expect(screen.getByText(/^Published on /)).toBeInTheDocument();
    expect(
      screen.getByText("Worked examples and guided checklists (3 mentions)"),
    ).toBeInTheDocument();
    expect(screen.getByText("Anonymous — no names are stored")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Back to surveys" }));
    await open("CS101 Instructor Feedback");
    expect(await screen.findByText("Average 4.6 of 5")).toBeInTheDocument();
    expect(await screen.findByText("Draft — not published")).toBeInTheDocument();
    expect(screen.getByText(/^About: /)).toBeInTheDocument();
  });

  it("hides a Riverside question with too few responses", async () => {
    renderApp(route, { as: persona(TENANT.riverside, "admin"), modules: MODULES });
    await open("Autumn Term Staff Workload Pulse");
    expect(await screen.findByText("Hidden — fewer than 5 responses")).toBeInTheDocument();
    expect(
      screen.getByText("Confidential — only the survey owner sees answers"),
    ).toBeInTheDocument();
    expect(screen.queryByText(/^Average /)).not.toBeInTheDocument();
  });

  it.each(["guardian", "learner"] as const)("gives a Northbridge %s no access", async (role) => {
    renderApp(route, { as: persona(TENANT.northbridge, role), modules: MODULES });
    expect(await screen.findByRole("heading", { name: "No access" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Surveys" })).not.toBeInTheDocument();
  });

  it("keeps cached surveys readable offline (L2)", async () => {
    const who = persona(TENANT.riverside, "teacher");
    const db = freshDb();
    const original = renderApp(route, { as: who, modules: MODULES, db });
    expect(await screen.findByText("Autumn Term Staff Workload Pulse")).toBeInTheDocument();
    await waitFor(
      async () => {
        const cached = await getCached<{ clientState: { queries: { queryKey: unknown[] }[] } }>(
          db,
          { tenantId: who.tenantId, userId: who.userId },
          PERSIST_CACHE_KEY,
        );
        expect(
          cached?.data.clientState.queries.some((q) =>
            JSON.stringify(q.queryKey).includes("surveys"),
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
      expect(await screen.findByText("Autumn Term Staff Workload Pulse")).toBeInTheDocument();
      expect(await screen.findByTestId("last-synced")).toHaveTextContent(/^Last synced /);
    } finally {
      online.mockRestore();
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
    }
  });
});
