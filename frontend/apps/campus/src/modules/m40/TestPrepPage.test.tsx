import { getCached } from "@nexus/offline";
import { mockDb, TENANT } from "@nexus/mocks";
import { PERSIST_CACHE_KEY } from "@nexus/services";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const route = "/teaching/test-prep";

describe("TestPrepPage", () => {
  it("shows an Apex admin signed ranks and a labelled AI answer with its sources", async () => {
    renderApp(route, { as: persona(TENANT.apex, "admin"), modules: MODULES });
    expect(await screen.findByRole("heading", { level: 1, name: "Test prep" })).toBeInTheDocument();
    const series = await screen.findByRole("list", { name: "Test series" });
    const mock = within(series).getByText("September Timed Mock").closest("li")!;
    fireEvent.click(within(mock).getByRole("button", { name: "Open" }));
    const ranks = await screen.findByRole("list", { name: "Ranks" });
    expect(within(ranks).getByText("Rank 2 of 2")).toBeInTheDocument();
    expect(within(ranks).getByText("Score -2 of 12")).toBeInTheDocument();
    expect(within(ranks).getByText("Percentile 50")).toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Doubts" }));
    const doubt = (
      await screen.findByText("Which coefficients belong in the discriminant?")
    ).closest("li")!;
    fireEvent.click(within(doubt).getByRole("button", { name: "Show answers" }));
    expect(await within(doubt).findByText("AI answer")).toBeInTheDocument();
    expect(within(doubt).getByText("Checked by a teacher")).toBeInTheDocument();
    expect(within(doubt).getByText("Batch practice: quadratic discriminants")).toBeInTheDocument();
  });

  it("shows an Apex teacher a learner's AI plan state and parent report, never in the console", async () => {
    const report = mockDb.parentReports.find((r) => r.teacherComment !== null)!;
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((k) =>
      vi.spyOn(console, k),
    );
    try {
      renderApp(route, { as: persona(TENANT.apex, "teacher"), modules: MODULES });
      await screen.findByRole("heading", { level: 1, name: "Test prep" });
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Learners" }));
      expect(await screen.findByText("AI plan")).toBeInTheDocument();
      expect(screen.getByText("Draft — not shared with the learner")).toBeInTheDocument();
      fireEvent.change(screen.getByLabelText("Student"), { target: { value: report.learnerId } });
      expect(await screen.findByText(report.teacherComment!)).toBeInTheDocument();
      expect(screen.getByText(/^Sent on /)).toBeInTheDocument();
      expect(screen.getByText("No weak-topic plans.")).toBeInTheDocument();
      for (const spy of spies)
        expect(JSON.stringify(spy.mock.calls)).not.toContain(report.teacherComment!);
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });

  it.each(["guardian", "learner"] as const)("gives an Apex %s no access", async (role) => {
    renderApp(route, { as: persona(TENANT.apex, role), modules: MODULES });
    expect(await screen.findByRole("heading", { name: "No access" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Test prep" })).not.toBeInTheDocument();
  });

  it("is not offered to an institution without M40", async () => {
    renderApp("/", { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
    expect(await screen.findAllByRole("link")).not.toHaveLength(0);
    expect(screen.queryByRole("link", { name: "Test prep" })).not.toBeInTheDocument();
  });

  it("keeps cached series readable offline (L2)", async () => {
    const who = persona(TENANT.apex, "teacher");
    const db = freshDb();
    const original = renderApp(route, { as: who, modules: MODULES, db });
    expect(await screen.findByText("September Timed Mock")).toBeInTheDocument();
    await waitFor(
      async () => {
        const cached = await getCached<{ clientState: { queries: { queryKey: unknown[] }[] } }>(
          db,
          { tenantId: who.tenantId, userId: who.userId },
          PERSIST_CACHE_KEY,
        );
        expect(
          cached?.data.clientState.queries.some((q) =>
            JSON.stringify(q.queryKey).includes("test-series"),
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
      expect(await screen.findByText("September Timed Mock")).toBeInTheDocument();
      expect(await screen.findByTestId("last-synced")).toHaveTextContent(/^Last synced /);
    } finally {
      online.mockRestore();
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
    }
  });
});
