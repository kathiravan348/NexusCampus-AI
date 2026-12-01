import { getCached } from "@nexus/offline";
import { mockDb, TENANT } from "@nexus/mocks";
import { PERSIST_CACHE_KEY } from "@nexus/services";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { freshDb, persona, renderApp } from "../../test/renderApp";

const route = "/teaching/academics";
const picker = () => screen.findByLabelText(/^(Learner|Student)$/);

describe("AcademicsPage", () => {
  it("shows a Northbridge admin credit rules, an open window's requests and draft AI advice", async () => {
    const draft = mockDb.pathAdvice.find((row) => row.status === "draft")!;
    renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
    expect(await screen.findByRole("heading", { level: 1, name: "Academics" })).toBeInTheDocument();
    const rules = await screen.findByRole("list", { name: "Credit rules" });
    expect(within(rules).getByText("6–12 semester hours")).toBeInTheDocument();
    expect(within(rules).getByText("At least 6 ECTS credits")).toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Registration" }));
    const windows = await screen.findByRole("list", { name: "Registration windows" });
    const open = within(windows).getByText("Open").closest("li")!;
    fireEvent.click(within(open).getByRole("button", { name: "View requests" }));
    const requests = await screen.findByRole("list", { name: "Elective requests" });
    expect(within(requests).getByText("Waitlisted")).toBeInTheDocument();
    expect(within(requests).getByText("Submitted")).toBeInTheDocument();
    expect(within(requests).getAllByText(/^CS\d{3} — /).length).toBeGreaterThan(0);

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Learners" }));
    fireEvent.change(await picker(), { target: { value: draft.learnerId } });
    expect(await screen.findByText("Draft — not reviewed")).toBeInTheDocument();
    expect(screen.getByText("AI advice")).toBeInTheDocument();
    expect(screen.getByText(draft.suggestions[0]!.reason)).toBeInTheDocument();
  });

  it("shows a Northbridge teacher an eligible audit and thesis but no draft advice, never in the console", async () => {
    const draft = mockDb.pathAdvice.find((row) => row.status === "draft")!;
    const eligible = mockDb.degreeAudits.find((row) => row.eligibleToGraduate)!;
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((k) =>
      vi.spyOn(console, k),
    );
    try {
      renderApp(route, { as: persona(TENANT.northbridge, "teacher"), modules: MODULES });
      await screen.findByRole("heading", { level: 1, name: "Academics" });
      fireEvent.mouseDown(screen.getByRole("tab", { name: "Learners" }));
      const select = await picker();
      fireEvent.change(select, { target: { value: eligible.learnerId } });
      expect(
        await screen.findByText("Eligible to graduate — a person confirms graduation"),
      ).toBeInTheDocument();
      expect(screen.getByText("Accepted")).toBeInTheDocument();
      expect(screen.getByText("External examiner: Prof. Hannah Cho")).toBeInTheDocument();
      fireEvent.change(select, { target: { value: draft.learnerId } });
      expect(await screen.findByText("No path advice you can see.")).toBeInTheDocument();
      expect(screen.queryByText(draft.suggestions[0]!.reason)).not.toBeInTheDocument();
      for (const spy of spies)
        expect(JSON.stringify(spy.mock.calls)).not.toContain(draft.suggestions[0]!.reason);
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });

  it.each(["guardian", "learner"] as const)("gives a Northbridge %s no access", async (role) => {
    renderApp(route, { as: persona(TENANT.northbridge, role), modules: MODULES });
    expect(await screen.findByRole("heading", { name: "No access" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Academics" })).not.toBeInTheDocument();
  });

  it("is not offered to an institution without M42", async () => {
    renderApp("/", { as: persona(TENANT.harmony, "admin"), modules: MODULES });
    expect(await screen.findAllByRole("link")).not.toHaveLength(0);
    expect(screen.queryByRole("link", { name: "Academics" })).not.toBeInTheDocument();
  });

  it("keeps cached credit rules readable offline (L2)", async () => {
    const who = persona(TENANT.northbridge, "teacher");
    const db = freshDb();
    const original = renderApp(route, { as: who, modules: MODULES, db });
    expect(await screen.findByText("Computing Core")).toBeInTheDocument();
    await waitFor(
      async () => {
        const cached = await getCached<{ clientState: { queries: { queryKey: unknown[] }[] } }>(
          db,
          { tenantId: who.tenantId, userId: who.userId },
          PERSIST_CACHE_KEY,
        );
        expect(
          cached?.data.clientState.queries.some((q) =>
            JSON.stringify(q.queryKey).includes("program-requirements"),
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
      expect(await screen.findByText("Computing Core")).toBeInTheDocument();
      expect(await screen.findByTestId("last-synced")).toHaveTextContent(/^Last synced /);
    } finally {
      online.mockRestore();
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
    }
  });
});
