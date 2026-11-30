import { mockDb, SUPPORT_PLAN, TENANT, USER } from "@nexus/mocks";
import { createNexusQueryClient } from "@nexus/services";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AppProviders } from "../../App";
import { freshDb, persona, signInAs } from "../../test/renderApp";
import { SupportPlanView } from "./SupportPlanView";

function renderView(planId: string, tenant: string, userId?: string) {
  signInAs({ ...persona(tenant, "admin"), ...(userId ? { userId } : {}) });
  const plan = mockDb.supportPlans.find((p) => p.id === planId)!;
  render(
    <AppProviders
      db={freshDb()}
      createClient={() => createNexusQueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <SupportPlanView plan={plan} learnerName="Learner 1" canRecord />
    </AppProviders>,
  );
  return plan;
}

async function openTab(name: string) {
  const tab = await screen.findByRole("tab", { name });
  fireEvent.mouseDown(tab);
  await waitFor(() => expect(tab).toHaveAttribute("aria-selected", "true"));
}

describe("SupportPlanView", () => {
  it("labels AI-drafted goals and asks for a person's approval while a goal is a draft", async () => {
    const goal = mockDb.supportGoals.find((g) => g.source === "ai_draft")!;
    goal.status = "draft";
    goal.approvedByStaffProfileId = null;
    goal.approvedAt = null;
    const plan = renderView(SUPPORT_PLAN.rvReading, TENANT.riverside, USER.rvAmira);
    expect(await screen.findByText(goal.statement)).toBeInTheDocument();
    expect(screen.getByText("AI draft")).toBeInTheDocument();
    expect(screen.getByText("Needs a person's approval")).toBeInTheDocument();
    expect(screen.getAllByText(plan.needsSummary)).toHaveLength(1);
    expect(screen.queryByRole("button", { name: /approve/i })).not.toBeInTheDocument();
  });

  it("shows accommodations with extra time and the plan's sessions", async () => {
    renderView(SUPPORT_PLAN.rvReading, TENANT.riverside, USER.rvAmira);
    await openTab("Accommodations");
    expect(await screen.findByText("Extra time: 25%")).toBeInTheDocument();
    expect(screen.getByText("Applies to: Everywhere")).toBeInTheDocument();
    expect(screen.getByText("In use")).toBeInTheDocument();
    await openTab("Sessions");
    expect(await screen.findByText("20 minutes")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save session" })).toBeInTheDocument();
  });

  it.each([SUPPORT_PLAN.nbAccess, SUPPORT_PLAN.nbClosed])(
    "shows no record forms on a plan that is not active (%s)",
    async (planId) => {
      const plan = renderView(planId, TENANT.northbridge);
      expect(plan.status).not.toBe("active");
      await openTab("Progress");
      expect(await screen.findByRole("tabpanel")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Save progress" })).not.toBeInTheDocument();
      await openTab("Sessions");
      expect(screen.queryByRole("button", { name: "Save session" })).not.toBeInTheDocument();
    },
  );
});
