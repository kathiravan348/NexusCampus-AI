import { getCached } from "@nexus/offline";
import { mockDb, TENANT } from "@nexus/mocks";
import { PERSIST_CACHE_KEY } from "@nexus/services";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const route = "/teaching/sessions";
const learnerName = (learnerId: string) => {
  const learner = mockDb.learners.find((row) => row.id === learnerId)!;
  return mockDb.people.find((row) => row.id === learner.personId)!.legalName;
};

describe("SessionCoursesPage", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows a Harmony admin courses with packs and sessions with a make-up booking", async () => {
    vi.setSystemTime(new Date("2026-12-01T02:00:00Z"));
    renderApp(route, { as: persona(TENANT.harmony, "admin"), modules: MODULES });
    expect(
      await screen.findByRole("heading", { level: 1, name: "Courses & sessions" }),
    ).toBeInTheDocument();
    const courses = await screen.findByRole("list", { name: "Courses" });
    const piano = within(courses).getByText("Piano Studio").closest("li")!;
    const trial = within(piano).getByText("Introductory trial session").closest("li")!;
    expect(within(trial).getByText("Trial")).toBeInTheDocument();
    expect(within(piano).getByText(/^4 sessions · valid 30 days · /)).toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Sessions" }));
    const upcoming = await screen.findByRole("list", { name: "Class sessions" });
    expect(within(upcoming).getAllByRole("listitem")).toHaveLength(4);
    expect(within(upcoming).getAllByText("Scheduled")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Past" }));
    const makeUp = (await screen.findByText("Make-up")).closest("li")!;
    fireEvent.click(within(makeUp).getByRole("button", { name: "Open" }));
    const bookings = await screen.findByRole("list", { name: "Bookings" });
    expect(within(bookings).getByText("Make-up for an earlier booking")).toBeInTheDocument();
    expect(within(bookings).getByText("No session used")).toBeInTheDocument();
    expect(screen.getByText("1 of 1 place booked")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Back to sessions" }));
    expect(await screen.findByRole("button", { name: "Past" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("shows a Harmony teacher a learner's packs, exams and labelled AI feedback, never in the console", async () => {
    const draft = mockDb.practiceFeedback.find((row) => row.status === "draft")!;
    const shared = mockDb.practiceFeedback.find((row) => row.status === "shared")!;
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((k) =>
      vi.spyOn(console, k),
    );
    try {
      renderApp(route, { as: persona(TENANT.harmony, "teacher"), modules: MODULES });
      await screen.findByRole("heading", { level: 1, name: "Courses & sessions" });
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Learners" }));
      const picker = await screen.findByLabelText("Learner");
      fireEvent.change(picker, { target: { value: draft.learnerId } });
      expect(await screen.findByText(draft.feedback)).toBeInTheDocument();
      expect(screen.getByText("AI feedback")).toBeInTheDocument();
      expect(screen.getByText("Draft — not shared with the learner")).toBeInTheDocument();
      expect(screen.getAllByText("Piano Studio — level 2")).toHaveLength(2);
      expect(screen.getByText("Not passed")).toBeInTheDocument();
      expect(screen.getByText("Merit")).toBeInTheDocument();
      expect(screen.getByText("Expired")).toBeInTheDocument();
      expect(
        await screen.findByRole("option", { name: learnerName(draft.learnerId) }),
      ).toBeInTheDocument();

      fireEvent.change(picker, { target: { value: shared.learnerId } });
      expect(await screen.findByText(/^Shared with the learner on /)).toBeInTheDocument();
      expect(screen.getByText("All sessions used")).toBeInTheDocument();
      for (const spy of spies) {
        expect(JSON.stringify(spy.mock.calls)).not.toContain(draft.feedback);
        expect(JSON.stringify(spy.mock.calls)).not.toContain(shared.feedback);
      }
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });

  it.each(["guardian", "learner"] as const)("gives a Harmony %s no access", async (role) => {
    renderApp(route, { as: persona(TENANT.harmony, role), modules: MODULES });
    expect(await screen.findByRole("heading", { name: "No access" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Courses & sessions" })).not.toBeInTheDocument();
  });

  it("is not offered to an institution without M41", async () => {
    renderApp("/", { as: persona(TENANT.apex, "admin"), modules: MODULES });
    expect(await screen.findAllByRole("link")).not.toHaveLength(0);
    expect(screen.queryByRole("link", { name: "Courses & sessions" })).not.toBeInTheDocument();
  });

  it("keeps cached courses readable offline (L2)", async () => {
    const who = persona(TENANT.harmony, "teacher");
    const db = freshDb();
    const original = renderApp(route, { as: who, modules: MODULES, db });
    expect(await screen.findByText("Piano Studio")).toBeInTheDocument();
    await waitFor(
      async () => {
        const cached = await getCached<{ clientState: { queries: { queryKey: unknown[] }[] } }>(
          db,
          { tenantId: who.tenantId, userId: who.userId },
          PERSIST_CACHE_KEY,
        );
        expect(
          cached?.data.clientState.queries.some((q) =>
            JSON.stringify(q.queryKey).includes("catalogue-courses"),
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
      expect(await screen.findByText("Piano Studio")).toBeInTheDocument();
      expect(await screen.findByTestId("last-synced")).toHaveTextContent(/^Last synced /);
    } finally {
      online.mockRestore();
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
    }
  });
});
