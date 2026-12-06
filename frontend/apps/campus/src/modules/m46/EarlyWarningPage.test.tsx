import { mockDb, TENANT } from "@nexus/mocks";
import { act, fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MODULES } from "../../app/modules";
import { persona, renderApp } from "../../test/renderApp";

const route = "/teaching/early-warning";

describe("EarlyWarningPage", () => {
  it("lets a Northbridge admin review a score with reasons and run an intervention to completion", async () => {
    const score = mockDb.riskScores
      .filter((s) => s.tenantId === TENANT.northbridge && s.status === "open")
      .sort((a, b) => b.scoreBps - a.scoreBps)[0]!;
    const note = "Matches what the tutor reported this week";
    const plan = "Weekly check-in with the programme lead";
    const outcome = "Submitted all missing work";
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((k) =>
      vi.spyOn(console, k),
    );
    try {
      renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
      expect(
        await screen.findByRole("heading", { level: 1, name: "Early warning" }),
      ).toBeInTheDocument();
      expect(await screen.findAllByText("AI estimate")).not.toHaveLength(0);
      fireEvent.click((await screen.findAllByRole("button", { name: "Open" }))[0]!);
      for (const factor of score.factors)
        expect(await screen.findByText(factor.detail)).toBeInTheDocument();

      fireEvent.click(screen.getByRole("radio", { name: "Dismiss" }));
      fireEvent.click(screen.getByRole("button", { name: "Save review" }));
      expect(await screen.findByText("Add a note to dismiss a score.")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("radio", { name: "Confirm" }));
      fireEvent.change(screen.getByRole("textbox", { name: "Note" }), { target: { value: note } });
      fireEvent.click(screen.getByRole("button", { name: "Save review" }));
      expect(await screen.findByText("Confirmed by staff")).toBeInTheDocument();
      expect(screen.getByText(note)).toBeInTheDocument();

      fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Catch-up plan" } });
      fireEvent.change(screen.getByRole("textbox", { name: "Plan" }), { target: { value: plan } });
      fireEvent.click(screen.getByRole("button", { name: "Save intervention" }));
      expect(await screen.findByText("Intervention saved.")).toBeInTheDocument();
      expect(await screen.findByText("Catch-up plan")).toBeInTheDocument();
      const created = mockDb.interventions.find((i) => i.title === "Catch-up plan")!;
      expect(created).toMatchObject({ riskScoreId: score.id, status: "planned" });

      const item = screen.getByText("Catch-up plan").closest("li")!;
      const status = item.querySelector("select")!;
      fireEvent.change(status, { target: { value: "completed" } });
      fireEvent.click(item.querySelector("button[type=submit]")!);
      expect(
        await screen.findByText("Record the outcome to complete an intervention."),
      ).toBeInTheDocument();
      fireEvent.change(item.querySelector("textarea")!, { target: { value: outcome } });
      fireEvent.click(item.querySelector("button[type=submit]")!);
      expect(await screen.findByText(`Outcome: ${outcome}`)).toBeInTheDocument();
      expect(mockDb.interventions.find((i) => i.id === created.id)?.status).toBe("completed");

      for (const spy of spies) {
        const calls = JSON.stringify(spy.mock.calls);
        for (const secret of [note, plan, outcome]) expect(calls).not.toContain(secret);
      }
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });

  it("gives a teacher without intervention management no create or update controls", async () => {
    renderApp(route, { as: persona(TENANT.apex, "teacher"), modules: MODULES });
    const open = await screen.findAllByRole("button", { name: "Open" });
    fireEvent.click(open[0]!);
    expect(await screen.findByRole("heading", { name: "Interventions" })).toBeInTheDocument();
    const own = mockDb.interventions.filter((i) => i.tenantId === TENANT.apex);
    expect(
      await screen.findByText(own[0] ? own[0].title : "No interventions yet."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Plan an intervention" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Update" })).not.toBeInTheDocument();
  });

  it.each(["guardian", "learner"] as const)("gives a %s no access (A-3)", async (role) => {
    renderApp(route, { as: persona(TENANT.riverside, role), modules: MODULES });
    expect(await screen.findByRole("heading", { name: "No access" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Early warning" })).not.toBeInTheDocument();
  });

  it("needs a connection (L0)", async () => {
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    try {
      act(() => {
        window.dispatchEvent(new Event("offline"));
      });
      renderApp(route, { as: persona(TENANT.northbridge, "admin"), modules: MODULES });
      expect(await screen.findByText("Needs a connection")).toBeInTheDocument();
    } finally {
      online.mockRestore();
      act(() => {
        window.dispatchEvent(new Event("online"));
      });
    }
  });
});
